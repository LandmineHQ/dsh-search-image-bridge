import test from 'node:test'
import assert from 'node:assert/strict'
import { requestProviderJson } from '../http.js'
import { executeImageGeneration } from '../images.js'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/r6sAAAAASUVORK5CYII=', 'base64')
const unsupported = () => Object.assign(new Error('File attachments are unsupported'), { code: 'ATTACHMENT_FILES_UNSUPPORTED' })

function imageOnlyOptions() {
  const calls = { post: 0, file: 0, preview: 0 }
  return {
    calls,
    provider: { id: 'test', baseURL: 'http://provider.test' },
    config: { imagePath: '/v1/images/generations', imageTimeoutMs: 1000 },
    attachments: {
      saveFile: async () => { calls.file++; throw unsupported() },
      saveImages: async () => { calls.preview++; return [{ attachmentId: 'preview', mediaType: 'image/png', bytes: png.length, width: 1, height: 1 }] },
    },
    fetchImpl: async () => { calls.post++; return Response.json({ created: 42, data: [{ b64_json: png.toString('base64') }] }) },
  }
}

test('a backend inheriting unsupported file storage still returns an ordinary raster preview', async () => {
  const options = imageOnlyOptions()
  const value = await executeImageGeneration({ model: 'gpt-image-2.6-flare', prompt: 'draw' }, options)
  assert.equal(options.calls.preview, 1)
  assert.equal(value.images[0].attachment.attachmentId, 'preview')
  assert.equal(value.images[0].original_unavailable, true)
  assert.ok(value.warnings.some(warning => /Only the image preview/u.test(warning)))
})

test('known image-only capability skips original writes and rejects GIF/SVG before POST', async () => {
  const options = imageOnlyOptions()
  options.fileStorageAvailable = false
  await executeImageGeneration({ model: 'gpt-image-2.6-flare', prompt: 'draw' }, options)
  assert.equal(options.calls.file, 0)
  assert.equal(options.calls.preview, 1)
  for (const output_format of ['gif', 'svg']) {
    const guarded = imageOnlyOptions()
    guarded.fileStorageAvailable = false
    await assert.rejects(() => executeImageGeneration({ model: 'gpt-image-2.6-flare', prompt: 'draw', output_format }, guarded), /original-file attachment storage/u)
    assert.equal(guarded.calls.post, 0)
  }
})

test('search/fetch HTTP and network errors also redact all provider header values before truncation', async () => {
  const common = {
    provider: { baseURL: 'http://provider.test', headers: { 'x-api-key': 'header-secret', authorization: 'Bearer header-secret-long' } },
    credential: { value: 'secret' }, path: '/v1/tools/search', body: { query: 'x' }, timeoutMs: 1000, maxResponseBytes: 4096,
  }
  for (const mode of ['http', 'network', 'read']) {
    await assert.rejects(() => requestProviderJson({
      ...common,
      fetchImpl: async () => {
        const message = 'echo header-secret-long header-secret secret'
        if (mode === 'network') throw new Error(message)
        if (mode === 'read') return new Response(new ReadableStream({ pull(controller) { controller.error(new Error(message)) } }))
        return Response.json({ error: { message, code: 'header-secret' } }, { status: 401, headers: { 'retry-after': 'header-secret-long' } })
      },
    }), error => {
      const result = JSON.stringify({ message: error.message, code: error.code, retryAfter: error.retryAfter })
      assert.equal(result.includes('secret'), false)
      assert.equal(result.includes('header-'), false)
      assert.equal(result.includes('[redacted]'), true)
      return true
    })
  }
})
