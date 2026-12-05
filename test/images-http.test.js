import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { Readable } from 'node:stream'
import { executeImageGeneration, executeImageEdit } from '../images.js'

const png = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/r6sAAAAASUVORK5CYII=', 'base64'))
const b64_json = Buffer.from(png).toString('base64')

test('native fetch encodes OpenAI JSON, binary multipart boundaries and SSE correctly over HTTP', async () => {
  const received = []
  const serverErrors = []
  const server = createServer(async (incoming, outgoing) => {
    try {
      assert.equal(incoming.headers.authorization, 'Bearer test-key')
      const request = new Request(`http://127.0.0.1${incoming.url}`, {
        method: incoming.method, headers: incoming.headers, body: Readable.toWeb(incoming), duplex: 'half',
      })
      if (incoming.headers['content-type'].startsWith('multipart/form-data; boundary=')) {
        const body = await request.formData()
        received.push({ path: incoming.url, body })
        assert.equal(body.getAll('image[]').length, 2)
        assert.deepEqual(new Uint8Array(await body.getAll('image[]')[0].arrayBuffer()), png)
        assert.deepEqual(new Uint8Array(await body.get('markup').arrayBuffer()), png)
        assert.equal(body.get('svg[reasoning][effort]'), 'high')
      } else {
        assert.equal(incoming.headers['content-type'], 'application/json')
        const body = await request.json()
        received.push({ path: incoming.url, body })
        if (body.stream) {
          outgoing.writeHead(200, { 'content-type': 'text/event-stream' })
          const partial = { type: 'image_edit.partial_image', b64_json, created_at: 44, output_format: 'png', partial_image_index: 0 }
          const completed = { type: 'image_edit.completed', b64_json, created_at: 44, output_format: 'png', usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3, input_tokens_details: { image_tokens: 1, text_tokens: 0 } } }
          outgoing.write(`event: ${partial.type}\r\ndata: ${JSON.stringify(partial)}\r\n\r\n`)
          outgoing.end(`event: ${completed.type}\ndata: ${JSON.stringify(completed)}\n\n`)
          return
        }
      }
      outgoing.writeHead(200, { 'content-type': 'application/json' })
      outgoing.end(JSON.stringify({ created: 42, data: [{ b64_json }] }))
    } catch (error) {
      serverErrors.push(error)
      outgoing.writeHead(500, { 'content-type': 'application/json' })
      outgoing.end(JSON.stringify({ error: { message: 'test server assertion failed' } }))
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    let count = 0
    const options = {
      provider: { id: 'openai-test', baseURL: `http://127.0.0.1:${server.address().port}/v1`, headers: { 'content-type': 'application/json' } },
      credential: { value: 'test-key' },
      config: { imagePath: '/v1/images/generations', imageEditPath: '/v1/images/edits', imageTimeoutMs: 5000 },
      attachments: {
        saveImages: async inputs => inputs.map(input => ({ attachmentId: `image-${++count}`, mediaType: input.mediaType, bytes: input.data.length, width: 1, height: 1, name: input.name })),
      },
      loadEditImages: async () => [{ data: png, mediaType: 'image/png' }, { data: png, mediaType: 'image/png' }],
      loadEditMarkup: async () => ({ data: png, mediaType: 'image/png' }),
    }
    await executeImageGeneration({ model: 'gpt-image-2.6-flare', prompt: '保持色彩', quality: 'high' }, options)
    await executeImageEdit({ model: 'gpt-image-2.6-flare', prompt: 'use the markup', image: ['first.png', 'second.png'], markup: 'markup.png', svg: { reasoning: { effort: 'high' } } }, options)
    const streamed = await executeImageEdit({ prompt: 'keep the subject', images: [{ file_id: 'file-source' }], moderation: 'low', stream: true, partial_images: 1 }, options)
    assert.equal(received.length, 3)
    assert.equal(received[0].path, '/v1/images/generations')
    assert.deepEqual(received[0].body, { model: 'gpt-image-2.6-flare', prompt: '保持色彩', quality: 'high' })
    assert.equal(received[1].path, '/v1/images/edits')
    assert.deepEqual(received[2].body.images, [{ file_id: 'file-source' }])
    assert.equal(streamed.partial_images.length, 1)
    assert.equal(streamed.images.length, 1)
    assert.equal(streamed.streamed, true)
    assert.deepEqual(serverErrors, [])
  } finally {
    server.closeAllConnections()
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  }
})
