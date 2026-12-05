import test from 'node:test'
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { deflateSync } from 'node:zlib'
import * as inputs from '../image-inputs.js'

function pngChunk(type, data) {
  const tagged = Buffer.concat([Buffer.from(type), data])
  let crc = 0xffffffff
  for (const byte of tagged) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  const chunk = Buffer.alloc(data.length + 12)
  chunk.writeUInt32BE(data.length, 0)
  tagged.copy(chunk, 4)
  chunk.writeUInt32BE((crc ^ 0xffffffff) >>> 0, chunk.length - 4)
  return chunk
}

function makePng(alpha = 0) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(1, 0)
  header.writeUInt32BE(1, 4)
  header[8] = 8
  header[9] = 6
  return new Uint8Array(Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(Buffer.from([0, 30, 60, 90, alpha]))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]))
}

const png = makePng()
const jpeg = Uint8Array.from([255, 216, 255, 224, 0, 2, 255, 217])
const webp = Uint8Array.from([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80])
const gif = new Uint8Array(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'))
const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')
const dataUrl = (data = png, type = 'image/png') => `data:${type};base64,${Buffer.from(data).toString('base64')}`
const ownedRef = { attachmentId: 'owned', mediaType: 'image/png', bytes: png.length, width: 1, height: 1, name: 'reference.png' }

test('the same attachment repeated in session history is a single owned image', async () => {
  const options = attachmentOptions([ownedRef, { ...ownedRef }])
  const values = await inputs.loadEditImages('attachment:owned', options)
  assert.equal(values.length, 1)
  assert.deepEqual(values[0].data, png)
})

function attachmentOptions(refs = [ownedRef]) {
  return {
    agent: { session: { deriveMessages: () => [{ content: refs.map(attachment => ({ type: 'image', attachment })) }] } },
    access: ref => ({ readonlyPath: `/readonly/${ref.attachmentId}.png` }),
    attachments: {
      readImage: async ref => { assert.equal(ref, ownedRef); return { ref, data: png } },
    },
  }
}

function localOptions(data = png, info = { type: 'file', size: data.length, version: 7 }) {
  const target = { path: '/workspace/input.png' }
  const calls = { reads: 0, resolves: 0, observations: [] }
  const options = {
    agent: { id: 'test-agent' },
    workingDirectory: { ensure: async (agent, signal) => { assert.equal(agent, options.agent); assert.equal(signal, options.signal); return '/workspace' } },
    fs: {
      resolve: async (address, { cwd, signal }) => {
        calls.resolves++
        assert.equal(cwd, '/workspace')
        assert.equal(signal, options.signal)
        calls.address = address
        return target
      },
      stat: async (value, signal) => { assert.equal(value, target); assert.equal(signal, options.signal); return info },
      readBytes: async (value, signal, maxBytes) => {
        calls.reads++
        assert.equal(value, target)
        assert.equal(signal, options.signal)
        calls.maxBytes = maxBytes
        return data
      },
    },
    observe: (value, details) => calls.observations.push({ target: value, info: details }),
  }
  return { options, calls, target, info }
}

function binaryResponse(chunks, { status = 200, headers = {}, close = true, onPull, onCancel } = {}) {
  let index = 0
  const state = { pulls: 0, cancelled: false, reason: undefined }
  const body = new ReadableStream({
    pull(controller) {
      state.pulls++
      onPull?.(index, controller)
      if (index < chunks.length) controller.enqueue(chunks[index++])
      else if (close) controller.close()
    },
    cancel(reason) {
      state.cancelled = true
      state.reason = reason
      return onCancel?.(reason)
    },
  }, { highWaterMark: 0 })
  return { response: new Response(body, { status, headers }), body, state }
}

const remoteUrl = 'https://images.example.test/reference.png'

test('official edit limits use decimal bytes and allow 1 through 16 input images', async () => {
  assert.equal(inputs.MAX_EDIT_IMAGES, 16)
  assert.equal(inputs.MAX_EDIT_IMAGE_BYTES, 50_000_000)
  const result = await inputs.loadEditImages(Array(16).fill(dataUrl()), {})
  assert.equal(result.length, 16)
  await assert.rejects(() => inputs.loadEditImages([], {}), /between 1 and 16/u)
  await assert.rejects(() => inputs.loadEditImages(Array(17).fill(dataUrl()), {}), /between 1 and 16/u)
  await assert.rejects(() => inputs.loadEditImages([dataUrl(), dataUrl()], {}, { maxImages: 1 }), /between 1 and 1/u)
})

test('local inputs require only the composed filesystem and preserve original PNG bytes', async () => {
  const { options, calls, target, info } = localOptions()
  const [image] = await inputs.loadEditImages('input.png', options)
  assert.equal(image.data, png)
  assert.equal(image.mediaType, 'image/png')
  assert.equal(image.name, 'input.png')
  assert.equal(calls.maxBytes, 50_000_000)
  assert.deepEqual(calls.observations, [{ target, info }])
})

test('local input immediately below 50,000,000 bytes ignores DSH attachment limits', async () => {
  const data = new Uint8Array(49_999_999)
  data.set(png)
  const { options, calls } = localOptions(data)
  options.attachments = {
    imageLimits: { maxImageBytes: 1, maxMessageImageBytes: 1, mediaTypes: [] },
    validateImage: async () => { assert.fail('must not resize or reencode an edit upload') },
    readImage: async () => { assert.fail('must not need attachment storage for a local upload') },
  }
  const [image] = await inputs.loadEditImages('large.png', options)
  assert.equal(image.data, data)
  assert.equal(image.data.byteLength, 49_999_999)
  assert.equal(calls.reads, 1)
})

test('local files at and above the official ceiling fail before reading', async () => {
  for (const size of [50_000_000, 50_000_001]) {
    const { options, calls } = localOptions(png, { type: 'file', size })
    await assert.rejects(() => inputs.loadEditImages('large.png', options), /smaller than 50000000 bytes/u)
    assert.equal(calls.reads, 0)
    assert.equal(calls.observations.length, 0)
  }
})

test('local reads recheck actual byte counts when filesystem stat is stale', async () => {
  const { options, calls } = localOptions(png, { type: 'file', size: 1 })
  await assert.rejects(() => inputs.loadImageInput('changed.png', options, { maxBytes: png.length }), /smaller than/u)
  assert.equal(calls.reads, 1)
  assert.equal(calls.observations.length, 0)
})

test('local inputs preserve filesystem access errors and reject non-files', async () => {
  const denied = new Error('filesystem denied this path')
  const { options } = localOptions()
  options.fs.resolve = async () => { throw denied }
  await assert.rejects(() => inputs.loadImageInput('private.png', options), error => error === denied)
  for (const info of [undefined, { type: 'directory', size: 0 }]) {
    const local = localOptions(png, info)
    if (info === undefined) local.options.fs.stat = async () => undefined
    await assert.rejects(() => inputs.loadImageInput('missing.png', local.options), /not found|not a regular file/u)
    assert.equal(local.calls.reads, 0)
  }
})

test('input media types come from bytes, including misleading file names', async () => {
  for (const [data, mediaType] of [[png, 'image/png'], [jpeg, 'image/jpeg'], [webp, 'image/webp']]) {
    const { options } = localOptions(data)
    const image = await inputs.loadImageInput('misleading.svg', options)
    assert.equal(image.mediaType, mediaType)
    assert.equal(image.data, data)
  }
  for (const data of [gif, svg, new Uint8Array()]) {
    const { options } = localOptions(data)
    await assert.rejects(() => inputs.loadEditImages('looks-like.png', options), /non-empty|image\/png, image\/jpeg, image\/webp/u)
  }
  assert.equal(inputs.imageMediaType(gif), 'image/gif', 'GIF recognition remains available for outputs')
})

test('session attachment IDs and readonly aliases retain the original transparent PNG', async () => {
  const options = attachmentOptions()
  options.attachments.validateImage = async () => { assert.fail('must not normalize mask/alpha bytes') }
  const images = await inputs.loadEditImages(['attachment:owned', '/readonly/owned.png'], options)
  assert.equal(images.length, 2)
  for (const image of images) {
    assert.equal(image.data, png)
    assert.equal(image.name, 'reference.png')
    assert.equal(image.mediaType, 'image/png')
  }
})

test('foreign attachment IDs never fall back to local files or attachment service reads', async () => {
  const options = attachmentOptions()
  options.attachments.readImage = async () => { assert.fail('foreign attachment must not be read') }
  options.fs = { resolve: async () => { assert.fail('foreign attachment must not become a local path') } }
  await assert.rejects(() => inputs.loadImageInput('attachment:foreign', options), /not available in the current conversation/u)
  options.agent = { session: { deriveMessages: () => [{ content: [{ type: 'text', attachment: ownedRef }] }] } }
  await assert.rejects(() => inputs.loadImageInput('attachment:owned', options), /not available in the current conversation/u)
})

test('attachment input trusts bytes instead of the attachment media-type label', async () => {
  const ref = { ...ownedRef, mediaType: 'image/jpeg' }
  const options = attachmentOptions([ref])
  options.attachments.readImage = async value => { assert.equal(value, ref); return { data: png } }
  assert.equal((await inputs.loadImageInput('attachment:owned', options)).mediaType, 'image/png')
})

test('ambiguous readonly aliases require an explicit attachment ID', async () => {
  const second = { ...ownedRef, attachmentId: 'second' }
  const options = attachmentOptions([ownedRef, second])
  options.access = () => ({ readonlyPath: '/readonly/shared.png' })
  await assert.rejects(() => inputs.loadImageInput('/readonly/shared.png', options), /matches multiple session attachments/u)
  assert.equal((await inputs.loadImageInput('attachment:owned', options)).data, png)
})

test('owned attachments need the read service but local and data inputs do not', async () => {
  const options = attachmentOptions()
  delete options.attachments
  await assert.rejects(() => inputs.loadImageInput('attachment:owned', options), /attachments are unavailable/u)
  assert.deepEqual((await inputs.loadImageInput(dataUrl(), {})).data, png)
})

test('data URL inputs retain canonical bytes and support all allowed edit formats', async () => {
  for (const [data, mediaType] of [[png, 'image/png'], [jpeg, 'image/jpeg'], [webp, 'image/webp']]) {
    const image = await inputs.loadImageInput(dataUrl(data, mediaType), {})
    assert.deepEqual(image.data, data)
    assert.equal(image.mediaType, mediaType)
  }
})

test('data URLs reject MIME mismatches, GIF/SVG, invalid and noncanonical Base64', async () => {
  await assert.rejects(() => inputs.loadImageInput(dataUrl(png, 'image/jpeg'), {}), /type does not match/u)
  for (const address of [dataUrl(gif, 'image/gif'), dataUrl(svg, 'image/svg+xml'), 'data:image/png,raw', 'data:image/png;base64,not-base64!', 'data:image/png;base64,AB==']) {
    await assert.rejects(() => inputs.loadImageInput(address, {}), /Base64|canonical/u)
  }
})

test('data URLs enforce the actual decoded byte limit', async () => {
  const url = dataUrl()
  await assert.rejects(() => inputs.loadImageInput(url, {}, { maxBytes: png.length }), /smaller than/u)
  assert.deepEqual((await inputs.loadImageInput(url, {}, { maxBytes: png.length + 1 })).data, png)
})

test('remote image fetches never forward provider credentials or private headers', async () => {
  let request
  const wire = binaryResponse([png], { headers: { 'content-type': 'image/jpeg' } })
  const image = await inputs.loadImageInput(remoteUrl, {
    provider: { headers: { authorization: 'Bearer provider-secret', cookie: 'session=private', 'x-api-key': 'private-key' } },
    credential: { value: 'credential-secret' },
    attribution: { authorization: 'Bearer attribution-secret', 'x-private': 'private-attribution' },
    fetchImpl: async () => { assert.fail('must prefer the dedicated image download fetch') },
    fetchImageImpl: async (url, init) => { request = { url, init }; return wire.response },
  })
  const headers = new Headers(request.init.headers)
  assert.equal(request.url, remoteUrl)
  assert.equal(request.init.method, 'GET')
  assert.equal(request.init.redirect, 'error')
  assert.equal(request.init.credentials, 'omit')
  assert.equal(request.init.signal instanceof AbortSignal, true)
  assert.deepEqual([...headers.keys()], ['accept'])
  assert.equal(headers.get('accept'), 'image/png,image/jpeg,image/webp')
  assert.equal(JSON.stringify(request).includes('secret'), false)
  assert.equal(image.mediaType, 'image/png', 'sniff the downloaded bytes instead of trusting Content-Type')
  assert.deepEqual(image.data, png)
  assert.equal(wire.body.locked, false)
})

test('remote inputs allow HTTP and HTTPS while rejecting URL credentials', async () => {
  for (const address of ['http://images.example.test/input.png', remoteUrl]) {
    assert.equal((await inputs.fetchImageInput(address, { fetchImageImpl: async () => new Response(png) })).mediaType, 'image/png')
  }
  for (const address of ['https://user:password@images.example.test/image.png', 'http://user@images.example.test/image.png', 'ftp://images.example.test/image.png', 'not a URL']) {
    await assert.rejects(() => inputs.fetchImageInput(address, {
      fetchImageImpl: async () => { assert.fail('must reject before fetching') },
    }), /invalid|HTTP or HTTPS without user information/u)
  }
})

test('remote HTTP failures and redirects cancel bodies without quoting their content', async () => {
  for (const status of [302, 404, 500]) {
    const wire = binaryResponse([new TextEncoder().encode('private-provider-secret')], { status })
    await assert.rejects(() => inputs.fetchImageInput(remoteUrl, { fetchImageImpl: async () => wire.response }), error => {
      assert.match(error.message, new RegExp(`HTTP ${status}`, 'u'))
      assert.equal(error.message.includes('private-provider-secret'), false)
      return true
    })
    assert.equal(wire.state.cancelled, true)
    assert.equal(wire.state.pulls, 0)
    assert.equal(wire.body.locked, false)
  }
})

test('remote declared size at the official ceiling fails without reading', async () => {
  const wire = binaryResponse([png], { headers: { 'content-length': '50000000' } })
  await assert.rejects(() => inputs.fetchImageInput(remoteUrl, { fetchImageImpl: async () => wire.response }), /smaller than 50000000 bytes/u)
  assert.equal(wire.state.cancelled, true)
  assert.equal(wire.state.pulls, 0)
  assert.equal(wire.body.locked, false)
})

test('remote byte counts enforce strict limits when Content-Length is absent', async () => {
  const wire = binaryResponse([png.subarray(0, 8), png.subarray(8)], { close: false })
  await assert.rejects(() => inputs.fetchImageInput(remoteUrl, { fetchImageImpl: async () => wire.response }, { maxBytes: png.length }), /smaller than/u)
  assert.equal(wire.state.cancelled, true)
  assert.equal(wire.body.locked, false)
  const valid = binaryResponse([png])
  assert.deepEqual((await inputs.fetchImageInput(remoteUrl, { fetchImageImpl: async () => valid.response }, { maxBytes: png.length + 1 })).data, png)
})

test('remote GIF, SVG and empty responses cannot become edit inputs', async () => {
  for (const data of [gif, svg, new Uint8Array()]) {
    await assert.rejects(() => inputs.fetchImageInput(remoteUrl, { fetchImageImpl: async () => new Response(data) }), /non-empty|image\/png, image\/jpeg, image\/webp/u)
  }
})

test('remote cancellation preserves the AbortSignal reason and releases the reader', async () => {
  const controller = new AbortController()
  const reason = new Error('stop image download')
  const wire = binaryResponse([], { close: false, onPull: () => queueMicrotask(() => controller.abort(reason)) })
  await assert.rejects(() => inputs.fetchImageInput(remoteUrl, {
    signal: controller.signal, fetchImageImpl: async () => wire.response,
  }), error => error === reason)
  assert.equal(wire.state.cancelled, true)
  assert.equal(wire.body.locked, false)
})

test('remote image deadline includes pending response-body reads', async () => {
  const controller = new AbortController()
  const guard = setTimeout(() => controller.abort(new Error('test deadline guard')), 250)
  const wire = binaryResponse([], { close: false })
  try {
    await assert.rejects(() => inputs.fetchImageInput(remoteUrl, {
      signal: controller.signal, config: { imageTimeoutMs: 15 }, fetchImageImpl: async () => wire.response,
    }), error => error.name === 'TimeoutError')
    assert.equal(wire.state.cancelled, true)
    assert.equal(wire.body.locked, false)
  } finally { clearTimeout(guard) }
})

test('remote size failures release readers before an uncooperative cancel promise resolves', async () => {
  let releaseCancel
  let startedCancel
  const cancelling = new Promise(resolve => { startedCancel = resolve })
  const cancelGate = new Promise(resolve => { releaseCancel = resolve })
  const wire = binaryResponse([png], {
    close: false,
    onCancel: () => { startedCancel(); return cancelGate },
  })
  let outcome
  const request = inputs.fetchImageInput(remoteUrl, { fetchImageImpl: async () => wire.response }, { maxBytes: png.length })
    .then(value => { outcome = value }, error => { outcome = error })
  await cancelling
  await new Promise(resolve => setImmediate(resolve))
  try {
    assert.equal(wire.body.locked, false, 'do not hold a reader lock while awaiting underlying cancel')
    assert.match(outcome?.message ?? '', /smaller than/u)
  } finally {
    releaseCancel()
    await request
  }
})

test('remote fetch errors never expose echoed credentials or retry image downloads', async () => {
  let requests = 0
  await assert.rejects(() => inputs.fetchImageInput(remoteUrl, {
    credential: { value: 'private-provider-key' },
    fetchImageImpl: async () => { requests++; throw new Error('network private-provider-key') },
  }), error => {
    assert.equal(error.message.includes('private-provider-key'), false)
    assert.equal(requests, 1)
    return true
  })
})

test('already cancelled image inputs do not touch filesystem, attachments or network', async () => {
  const controller = new AbortController()
  const reason = new Error('already cancelled')
  controller.abort(reason)
  const options = {
    ...localOptions().options, ...attachmentOptions(), signal: controller.signal,
    fetchImageImpl: async () => { assert.fail('must not fetch after cancellation') },
  }
  options.attachments.readImage = async () => { assert.fail('must not read after cancellation') }
  options.fs.resolve = async () => { assert.fail('must not resolve after cancellation') }
  for (const address of ['input.png', 'attachment:owned', remoteUrl, dataUrl()]) {
    await assert.rejects(() => inputs.loadImageInput(address, options), error => error === reason)
  }
})

test('current-session original file attachments can be reused as edit images without normalization', async () => {
  const ref = { attachmentId: 'original-file', bytes: png.length, name: 'original.png' }
  const options = {
    agent: { session: { deriveMessages: () => [{ content: [{ type: 'file', attachment: ref }, { type: 'file', attachment: { ...ref } }] }] } },
    attachments: { readFileStream: async function* (value) { assert.equal(value.attachmentId, ref.attachmentId); yield png.subarray(0, 8); yield png.subarray(8) } },
  }
  const image = await inputs.loadImageInput('attachment:original-file', options)
  assert.deepEqual(image.data, png)
  assert.equal(image.mediaType, 'image/png')
  assert.equal(image.name, 'original.png')
  await assert.rejects(() => inputs.loadImageInput('attachment:another-session-file', options), /not available in the current conversation/u)
})

test('file attachment reads enforce actual size, allowed image formats and integrity failures', async () => {
  const ref = { attachmentId: 'original-file', bytes: 1, name: 'original.png' }
  const options = {
    agent: { session: { deriveMessages: () => [{ content: [{ type: 'file', attachment: ref }] }] } },
    attachments: { readFileStream: async function* () { yield png } },
  }
  await assert.rejects(() => inputs.loadImageInput('attachment:original-file', options, { maxBytes: png.length }), /smaller than/u)
  const integrityError = new Error('attachment digest mismatch')
  options.attachments.readFileStream = async function* () { yield png; throw integrityError }
  await assert.rejects(() => inputs.loadImageInput('attachment:original-file', options), error => error === integrityError)
  for (const data of [gif, svg]) {
    options.attachments.readFileStream = async function* () { yield data }
    await assert.rejects(() => inputs.loadImageInput('attachment:original-file', options), /must use/u)
  }
})

test('mask inputs require PNG and preserve alpha bytes without DSH transformation', async () => {
  const { options } = localOptions()
  const mask = await inputs.loadEditMask('mask.png', options)
  assert.equal(mask.data, png)
  assert.equal(mask.mediaType, 'image/png')
  for (const [data, type] of [[jpeg, 'image/jpeg'], [webp, 'image/webp']]) {
    await assert.rejects(() => inputs.loadEditMask(dataUrl(data, type), {}), /mask must use image\/png/u)
  }
})

test('mask size limit is strictly below 4,000,000 decimal bytes', async () => {
  for (const size of [4_000_000, 4_000_001]) {
    const { options, calls } = localOptions(png, { type: 'file', size })
    await assert.rejects(() => inputs.loadEditMask('mask.png', options), /smaller than 4000000 bytes/u)
    assert.equal(calls.reads, 0)
  }
  const data = new Uint8Array(3_999_999)
  data.set(png)
  const { options, calls } = localOptions(data)
  assert.equal((await inputs.loadEditMask('mask.png', options)).data, data)
  assert.equal(calls.maxBytes, 4_000_000)
})

test('markup accepts a transparent PNG without changing the uploaded bytes', async () => {
  assert.equal(typeof inputs.loadEditMarkup, 'function')
  const { options } = localOptions()
  const markup = await inputs.loadEditMarkup('markup.png', options)
  assert.equal(markup.data, png)
  assert.equal(markup.mediaType, 'image/png')
  for (const [data, type] of [[jpeg, 'image/jpeg'], [webp, 'image/webp']]) {
    await assert.rejects(() => inputs.loadEditMarkup(dataUrl(data, type), {}), /markup must use image\/png/u)
  }
})
