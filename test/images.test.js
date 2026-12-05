import test from 'node:test'
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import {
  createImageToolDefinition, createEditImageToolDefinition, executeImageGeneration, executeImageEdit,
  IMAGE_DEFAULTS, IMAGE_PARAMETERS, EDIT_IMAGE_PARAMETERS, MULTIPART_EDIT_IMAGE_PARAMETERS,
  JSON_EDIT_IMAGE_PARAMETERS, normalizeImageArguments, normalizeEditImageArguments, renderImageResult,
} from '../images.js'

const contract = JSON.parse(await readFile(new URL('./fixtures/openai-images-contract.json', import.meta.url), 'utf8'))
const provider = { id: 'openai', baseURL: 'https://api.openai.test/v1', headers: { 'x-provider': 'private' } }
const config = { imagePath: '/v1/images/generations', imageEditPath: '/v1/images/edits', imageTimeoutMs: 300000 }
const png = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/r6sAAAAASUVORK5CYII=', 'base64'))
const jpeg = Uint8Array.from([255, 216, 255, 224, 0, 2, 255, 217])
const gif = new Uint8Array(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'))
const b64 = data => Buffer.from(data).toString('base64')
const args = { model: 'gpt-image-2.6-flare', prompt: 'draw' }
const response = (count = 1, extra = {}) => ({ created: 42, data: Array.from({ length: count }, () => ({ b64_json: b64(png) })), ...extra })

function fixtureNode(node) {
  return node.$ref ? { ...contract.schemas[node.$ref.split('/').at(-1)], ...Object.fromEntries(Object.entries(node).filter(([key]) => key !== '$ref')) } : node
}
function acceptsNull(node) {
  node = fixtureNode(node)
  return node.type === 'null' || Array.isArray(node.type) && node.type.includes('null') || (node.anyOf ?? node.oneOf ?? []).some(acceptsNull)
}
function values(node) {
  node = fixtureNode(node)
  return [...new Set([...(node.enum ?? []).filter(value => value !== null), ...(node.anyOf ?? node.oneOf ?? []).flatMap(values)])].sort()
}
const sortedKeys = object => Object.keys(object).sort()

function storage() {
  const saved = { images: [], files: [] }
  return {
    saved,
    async saveImages(inputs) {
      return inputs.map(input => {
        saved.images.push(input)
        return { attachmentId: `image-${saved.images.length}`, mediaType: input.mediaType, bytes: input.data.byteLength, width: 1, height: 1, name: input.name }
      })
    },
    async saveFile(input) {
      saved.files.push(input)
      return { attachmentId: `file-${saved.files.length}`, bytes: input.data.byteLength, name: input.name }
    },
  }
}
function setup(payload = response()) {
  const attachments = storage()
  const calls = []
  return {
    provider, config, credential: { value: 'secret-key' }, attachments, calls,
    fetchImpl: async (url, init) => { calls.push({ url, init }); return Response.json(payload) },
  }
}

for (const [name, parameters] of [
  ['CreateImageRequest', IMAGE_PARAMETERS],
  ['CreateImageEditRequest', MULTIPART_EDIT_IMAGE_PARAMETERS],
  ['EditImageBodyJsonParam', JSON_EDIT_IMAGE_PARAMETERS],
]) {
  test(`${name} exposes every field and nullable value from the independent official OpenAPI snapshot`, () => {
    const official = contract.schemas[name]
    assert.deepEqual(sortedKeys(parameters.properties), sortedKeys(official.properties))
    assert.deepEqual([...parameters.required].sort(), [...official.required].sort())
    for (const [key, schema] of Object.entries(official.properties)) {
      assert.equal(acceptsNull(parameters.properties[key]), acceptsNull(schema), `${key} nullability`)
    }
    for (const key of ['quality', 'background', 'complexity', 'output_format', 'response_format', 'style', 'moderation', 'input_fidelity']) {
      if (official.properties[key]) assert.deepEqual(values(parameters.properties[key]), values(official.properties[key]), `${key} enum`)
    }
  })
}

test('the edit tool exposes the union of both official edit contracts without adding provider fields', () => {
  const expected = [...new Set([...Object.keys(contract.schemas.CreateImageEditRequest.properties), ...Object.keys(contract.schemas.EditImageBodyJsonParam.properties)])].sort()
  assert.deepEqual(sortedKeys(EDIT_IMAGE_PARAMETERS.properties), expected)
  assert.equal(Object.keys(IMAGE_PARAMETERS.properties).length, 19)
  assert.equal(expected.length, 23)
  assert.equal(createImageToolDefinition(async () => {}).parameters, IMAGE_PARAMETERS)
  assert.equal(createEditImageToolDefinition(async () => {}).parameters, EDIT_IMAGE_PARAMETERS)
})

test('omitted optional arguments preserve server defaults and prompt text', () => {
  const original = Object.freeze({ model: args.model, prompt: ' A molecule ' })
  assert.deepEqual(normalizeImageArguments(original), original)
  assert.deepEqual(IMAGE_DEFAULTS, {})
  assert.throws(() => normalizeImageArguments({ prompt: 'draw' }), /model is required/u)
  assert.throws(() => normalizeImageArguments({ ...args, model: null }), /model/u)
  assert.throws(() => normalizeImageArguments({ ...args, user: null }), /user/u)
})

test('all nullable generation fields survive JSON serialization without injected defaults', async () => {
  const input = { ...args, user: 'legacy-user' }
  for (const [key, field] of Object.entries(contract.schemas.CreateImageRequest.properties)) if (acceptsNull(field)) input[key] = null
  const options = setup()
  await executeImageGeneration(input, options)
  assert.deepEqual(JSON.parse(options.calls[0].init.body), input)
  assert.equal(options.calls[0].url, 'https://api.openai.test/v1/images/generations')
  assert.equal(options.calls[0].init.headers.get('authorization'), 'Bearer secret-key')
})

test('standard generation parameters are forwarded without provider-specific remapping', async () => {
  const input = { ...args, n: 2, size: '1536x864', background: 'transparent', quality: 'max', output_format: 'webp', output_compression: 76, response_format: null, complexity: 'high', moderation: 'low', safety_identifier: 'user-123', user: 'legacy', style: null, partial_images: null, stream: false, frame_count: null, frame_duration_ms: null, svg: null }
  const options = setup(response(2))
  const result = await executeImageGeneration(input, options)
  assert.deepEqual(JSON.parse(options.calls[0].init.body), input)
  assert.equal(result.images.length, 2)
  assert.equal(result.model, input.model)
  assert.equal(result.images[0].mediaType, 'image/png', 'actual bytes determine attachment type')
  assert.equal(options.attachments.saved.images[0].name.endsWith('.png'), true)
})

test('runtime validates standard numerical and Unicode limits', () => {
  for (const [field, invalid] of [['n', 0], ['n', 11], ['n', 1.5], ['output_compression', -1], ['output_compression', 101], ['partial_images', 4], ['frame_count', 1], ['frame_count', 17], ['frame_duration_ms', 19]]) {
    assert.throws(() => normalizeImageArguments({ ...args, [field]: invalid }), undefined, `${field}=${invalid}`)
  }
  assert.equal(normalizeImageArguments({ ...args, frame_duration_ms: 700000 }).frame_duration_ms, 700000, 'OpenAI caps encoding; the request has no maximum')
  assert.equal(normalizeImageArguments({ ...args, prompt: '😀'.repeat(32000), safety_identifier: '😀'.repeat(128) }).safety_identifier.length, 256)
  assert.throws(() => normalizeImageArguments({ ...args, prompt: '😀'.repeat(32001) }), /32000/u)
  assert.throws(() => normalizeImageArguments({ ...args, safety_identifier: 'x'.repeat(129) }), /128/u)
  assert.throws(() => normalizeImageArguments({ ...args, seed: 42 }), /Unsupported image parameter: seed/u)
})

test('SVG schemas retain the official generation/edit reasoning differences', () => {
  assert.throws(() => normalizeImageArguments({ ...args, svg: {} }), /svg/u)
  assert.throws(() => normalizeImageArguments({ ...args, svg: { model: '' } }), /svg.model/u)
  assert.doesNotThrow(() => normalizeImageArguments({ ...args, svg: { model: 'author-model', reasoning: { effort: null } } }))
  assert.doesNotThrow(() => normalizeEditImageArguments({ ...args, image: 'input.png', svg: {} }))
  assert.throws(() => normalizeEditImageArguments({ ...args, image: 'input.png', svg: { reasoning: { effort: null } } }), /svg/u)
  assert.throws(() => normalizeImageArguments({ ...args, stream: true, output_format: 'svg' }), /do not support/u)
  assert.throws(() => normalizeImageArguments({ ...args, stream: true, output_format: 'gif' }), /do not support/u)
})

test('multipart editing sends repeated image[] parts, mask, scalar fields and bracketed SVG', async () => {
  const options = setup(response(2))
  options.provider = { ...provider, headers: { ...provider.headers, 'content-type': 'application/json' } }
  options.loadEditImages = async image => { assert.deepEqual(image, ['first.png', 'second.jpg']); return [{ data: png, mediaType: 'image/png' }, { data: jpeg, mediaType: 'image/jpeg' }] }
  options.loadEditMask = async address => { assert.equal(address, 'mask.png'); return { data: png, mediaType: 'image/png' } }
  const result = await executeImageEdit({ ...args, image: ['first.png', 'second.jpg'], mask: 'mask.png', n: 2, quality: 'high', stream: false, background: null, svg: { model: 'author-model', reasoning: { effort: 'high' } } }, options)
  const { url, init } = options.calls[0]
  assert.equal(url, 'https://api.openai.test/v1/images/edits')
  assert.equal(init.headers.has('content-type'), false)
  assert.ok(init.body instanceof FormData)
  assert.equal(init.body.getAll('image[]').length, 2)
  assert.equal(init.body.has('image'), false)
  assert.deepEqual(new Uint8Array(await init.body.getAll('image[]')[0].arrayBuffer()), png)
  assert.deepEqual(new Uint8Array(await init.body.get('mask').arrayBuffer()), png)
  assert.equal(init.body.get('n'), '2')
  assert.equal(init.body.get('stream'), 'false')
  assert.equal(init.body.has('background'), false, 'nullable multipart values are omitted like the Python SDK')
  assert.equal(init.body.get('svg[model]'), 'author-model')
  assert.equal(init.body.get('svg[reasoning][effort]'), 'high')
  assert.equal(init.body.has('svg'), false)
  assert.equal(result.images.length, 2)
  assert.equal(result.action, 'edit')
})

test('single-image editing uses image and uploads raw transparent markup bytes', async () => {
  const options = setup()
  options.loadEditImages = async () => [{ data: png, mediaType: 'image/png', name: 'original.png' }]
  options.loadEditMarkup = async address => { assert.equal(address, 'markup.png'); return { data: png, mediaType: 'image/png' } }
  await executeImageEdit({ ...args, image: 'original.png', markup: 'markup.png', input_fidelity: 'high', output_compression: null, svg: { reasoning: null } }, options)
  const form = options.calls[0].init.body
  assert.equal(form.get('image').name, 'original.png')
  assert.equal(form.has('image[]'), false)
  assert.deepEqual(new Uint8Array(await form.get('markup').arrayBuffer()), png)
  assert.equal(form.get('input_fidelity'), 'high')
  assert.equal(form.has('output_compression'), false)
  assert.equal([...form.keys()].some(key => key.startsWith('svg')), false)
})

test('JSON editing sends official URL/data/file references and moderation directly to OpenAI', async () => {
  const input = { prompt: 'Unify colors', images: [{ image_url: 'https://example.test/a.png' }, { image_url: `data:image/png;base64,${b64(png)}` }, { file_id: 'file-source' }], mask: { file_id: 'file-mask' }, n: 3, moderation: 'low', model: null, quality: 'max', svg: null }
  const options = setup(response(3))
  options.loadEditImages = async () => { throw new Error('JSON references must not be downloaded or uploaded locally') }
  const result = await executeImageEdit(input, options)
  assert.equal(options.calls.length, 1)
  assert.equal(options.calls[0].init.headers.get('content-type'), 'application/json')
  assert.deepEqual(JSON.parse(options.calls[0].init.body), input)
  assert.equal(result.images.length, 3)
  assert.equal(Object.hasOwn(result, 'model'), false)
})

test('JSON markup references work without requiring a model or injecting the API default', async () => {
  const input = { images: [{ file_id: 'file-source' }], prompt: 'Use the marked region', markup: { image_url: 'https://example.test/markup.png' } }
  const options = setup()
  await executeImageEdit(input, options)
  assert.deepEqual(JSON.parse(options.calls[0].init.body), input)
})

test('edit contracts reject conflicting modes, fields, null uploads and malformed references', () => {
  for (const invalid of [
    { ...args, image: 'x', images: [{ file_id: 'file-source' }] },
    { ...args, image: 'x', moderation: 'low' },
    { ...args, images: [{ file_id: 'file-source' }], response_format: 'b64_json' },
    { ...args, images: [{ file_id: 'file-source' }], quality: 'standard' },
    { ...args, image: 'x', mask: 'x', markup: 'x' },
    { ...args, images: [{ file_id: 'file-source' }], mask: { file_id: 'file-mask' }, markup: { file_id: 'file-markup' } },
    { ...args, image: null }, { ...args, image: [] }, { ...args, image: Array(17).fill('x') },
    { ...args, image: 'x', mask: null }, { prompt: 'x', image: 'x' },
    { ...args, images: [] }, { ...args, images: [{ image_url: 'relative.png' }] },
    { ...args, images: [{ image_url: 'https://example.test/a.png', file_id: 'file-source' }] },
    { ...args, images: [{}] }, { ...args, images: [{ file_id: 'file-source', extra: true }] },
    { ...args, images: [{ file_id: '' }] },
  ]) assert.throws(() => normalizeEditImageArguments(invalid))
})

test('response metadata and revised prompt survive while image Base64 stays out of the canonical result', async () => {
  const usage = { input_tokens: 10, input_tokens_details: { image_tokens: 4, text_tokens: 6 }, output_tokens: 20, total_tokens: 30 }
  const options = setup(response(1, { background: 'transparent', output_format: 'png', quality: 'max', size: '1536x864', safety_identifier: 'user-123', usage, data: [{ b64_json: b64(png), revised_prompt: 'draw precisely' }] }))
  const result = await executeImageGeneration(args, options)
  assert.deepEqual(result.usage, usage)
  assert.equal(result.safety_identifier, 'user-123')
  assert.equal(result.size, '1536x864')
  assert.equal(result.images[0].revised_prompt, 'draw precisely')
  assert.equal(result.images[0].revisedPrompt, 'draw precisely')
  assert.equal(JSON.stringify(result).includes(b64(png)), false)
  const blocks = renderImageResult(result)
  assert.ok(blocks.some(block => block.type === 'image'))
  assert.ok(blocks.some(block => block.type === 'text' && block.text.includes('Usage:')))
  assert.equal(JSON.stringify(blocks).includes(b64(png)), false)
})

test('URL responses retain the URL and download without credential headers', async () => {
  const options = setup({ created: 42, data: [{ url: 'https://images.test/result.png?sig=signed', revised_prompt: 'updated' }] })
  let download
  options.fetchImageImpl = async (url, init) => { download = { url, init }; return new Response(png) }
  const result = await executeImageGeneration({ ...args, response_format: 'url' }, options)
  assert.equal(result.images[0].url, 'https://images.test/result.png?sig=signed')
  assert.ok(result.images[0].attachment)
  assert.equal(download.init.headers.authorization, undefined)
  assert.equal(download.init.headers['x-provider'], undefined)
  assert.equal(download.init.credentials, 'omit')
  assert.equal(options.calls.length, 1)
})

test('a failed URL download keeps the successful generation URL and never repeats a paid request', async () => {
  const options = setup({ created: 42, data: [{ url: 'https://images.test/result.png' }] })
  options.fetchImageImpl = async () => new Response('expired', { status: 403 })
  const result = await executeImageGeneration({ ...args, response_format: 'url' }, options)
  assert.equal(result.images[0].url, 'https://images.test/result.png')
  assert.match(result.images[0].download_error, /403/u)
  assert.equal(options.calls.length, 1)
})

test('GIF preserves the original animated file alongside its optional raster preview', async () => {
  const options = setup({ created: 42, output_format: 'gif', data: [{ b64_json: b64(gif) }] })
  const result = await executeImageGeneration({ ...args, output_format: 'gif', frame_count: 9, frame_duration_ms: 200 }, options)
  assert.deepEqual(options.attachments.saved.files[0].data, gif)
  assert.equal(result.images[0].file.name.endsWith('.gif'), true)
  assert.ok(result.images[0].attachment)
  assert.ok(renderImageResult(result).some(block => block.type === 'file'))
})

test('SVG is saved byte-for-byte as a file without raster normalization and retains svg_usage', async () => {
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0L1 1"/></svg>')
  const svg_usage = { model: 'svg-author', input_tokens: 2, output_tokens: 3, total_tokens: 5, reasoning_tokens: 1 }
  const options = setup({ created: 42, output_format: 'svg', svg_usage, data: [{ b64_json: b64(svg) }] })
  const result = await executeImageGeneration({ ...args, output_format: 'svg', svg: { model: 'svg-author', reasoning: { effort: 'high' } } }, options)
  assert.equal(options.attachments.saved.images.length, 0)
  assert.deepEqual(options.attachments.saved.files[0].data, svg)
  assert.equal(result.images[0].file.name.endsWith('.svg'), true)
  assert.deepEqual(result.svg_usage, svg_usage)
  assert.ok(renderImageResult(result).some(block => block.type === 'file'))
})

test('DSH preview admission limits do not discard a successful API image when raw-file storage is available', async () => {
  const options = setup()
  options.attachments.saveImages = async () => { throw new Error('preview too large') }
  const result = await executeImageGeneration(args, options)
  assert.deepEqual(options.attachments.saved.files[0].data, png)
  assert.equal(result.images[0].preview_unavailable, true)
  assert.ok(result.images[0].file)
})

for (const action of ['generate', 'edit']) {
  test(`${action} consumes partial and completed SSE events and persists all images and usage`, async () => {
    const prefix = action === 'generate' ? 'image_generation' : 'image_edit'
    const usage = { input_tokens: 2, input_tokens_details: { image_tokens: 1, text_tokens: 1 }, output_tokens: 3, total_tokens: 5 }
    const common = { b64_json: b64(png), created_at: 44, background: 'opaque', output_format: 'png', quality: 'high', size: '1536x864' }
    const events = [{ ...common, type: `${prefix}.partial_image`, partial_image_index: 0 }, { ...common, type: `${prefix}.completed`, usage, safety_identifier: 'user-123' }]
    const options = setup()
    options.fetchImpl = async (url, init) => {
      options.calls.push({ url, init })
      return new Response(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } })
    }
    const input = { ...args, stream: true, partial_images: 1, ...(action === 'edit' ? { images: [{ file_id: 'file-source' }] } : {}) }
    const result = await (action === 'generate' ? executeImageGeneration : executeImageEdit)(input, options)
    assert.equal(result.streamed, true)
    assert.equal(result.created, 44)
    assert.equal(result.partial_images.length, 1)
    assert.equal(result.partial_images[0].partial_image_index, 0)
    assert.equal(result.images.length, 1)
    assert.equal(options.attachments.saved.images.length, 2)
    assert.deepEqual(result.usage, usage)
    assert.equal(result.images[0].safety_identifier, 'user-123')
    assert.equal(JSON.stringify(result).includes(b64(png)), false)
    assert.equal(options.calls[0].init.headers.get('accept'), 'text/event-stream')
  })
}

test('multipart editing streams over a real file FormData request', async () => {
  const options = setup()
  options.loadEditImages = async () => [{ data: png, mediaType: 'image/png' }]
  options.fetchImpl = async (url, init) => {
    options.calls.push({ url, init })
    return new Response(`data: ${JSON.stringify({ type: 'image_edit.completed', b64_json: b64(png), created_at: 44, output_format: 'png' })}\n\n`, { headers: { 'content-type': 'text/event-stream' } })
  }
  const result = await executeImageEdit({ ...args, image: 'input.png', stream: true }, options)
  assert.equal(options.calls[0].init.body.get('stream'), 'true')
  assert.equal(result.streamed, true)
})

test('cancellation during a progressive-image callback stops the request without retrying', async () => {
  const controller = new AbortController()
  const reason = new Error('stop generation')
  const options = setup()
  options.signal = controller.signal
  options.onImageEvent = () => controller.abort(reason)
  options.fetchImpl = async (url, init) => {
    options.calls.push({ url, init })
    return new Response(`data: ${JSON.stringify({ type: 'image_generation.partial_image', b64_json: b64(png), created_at: 44, partial_image_index: 0 })}\n\n`)
  }
  await assert.rejects(() => executeImageGeneration({ ...args, stream: true }, options), error => error === reason)
  assert.equal(options.calls.length, 1)
})

test('malformed image responses fail without exposing Base64', async () => {
  for (const payload of [response(0), { created: 1, data: [{}] }, { created: 1, data: [{ b64_json: 'not base64!' }] }, { created: 1, data: [{ b64_json: 'AAEC' }] }]) {
    await assert.rejects(() => executeImageGeneration(args, setup(payload)))
  }
})

test('GIF and SVG storage capability is checked before a paid request', async () => {
  for (const output_format of ['gif', 'svg']) {
    const options = setup()
    delete options.attachments.saveFile
    await assert.rejects(() => executeImageGeneration({ ...args, output_format }, options), /original-file attachment storage/u)
    assert.equal(options.calls.length, 0)
  }
})

test('URL results remain usable without attachment storage or after storage fails', async () => {
  const url = 'https://images.test/result.png'
  for (const noStorage of [true, false]) {
    const options = setup({ created: 42, data: [{ url }] })
    let downloads = 0
    options.fetchImageImpl = async () => { downloads++; return new Response(png) }
    if (noStorage) delete options.attachments
    else {
      options.attachments.saveImages = async () => { throw new Error('preview storage failed') }
      options.attachments.saveFile = async () => { throw new Error('file storage failed') }
    }
    const result = await executeImageGeneration({ ...args, response_format: 'url' }, options)
    assert.equal(result.images[0].url, url)
    assert.equal(downloads, noStorage ? 0 : 1)
    assert.equal(options.calls.length, 1)
    if (!noStorage) assert.match(result.images[0].download_error, /original URL/u)
  }
})

for (const stream of [false, true]) {
  for (const stage of ['original', 'preview']) {
    test(`saved original survives an internal deadline during ${stage} storage, stream=${stream}`, async () => {
      const options = setup()
      options.config = { ...config, imageTimeoutMs: 20 }
      const saveOriginal = options.attachments.saveFile
      const savePreview = options.attachments.saveImages
      options.attachments.saveFile = async input => {
        if (stage === 'original') await new Promise(resolve => setTimeout(resolve, 35))
        return saveOriginal(input)
      }
      options.attachments.saveImages = async input => {
        if (stage === 'preview') await new Promise(resolve => setTimeout(resolve, 35))
        return savePreview(input)
      }
      if (stream) options.fetchImpl = async () => new Response(`data: ${JSON.stringify({ type: 'image_generation.completed', b64_json: b64(png), created_at: 44 })}\n\n`, { headers: { 'content-type': 'text/event-stream' } })
      const result = await executeImageGeneration({ ...args, stream }, options)
      assert.equal(result.images.length, 1)
      assert.ok(result.images[0].file)
      assert.deepEqual(options.attachments.saved.files[0].data, png)
      assert.equal(result.images[0].preview_unavailable, true)
      assert.ok(result.warnings.some(warning => warning.includes('original file is saved')))
    })
  }
}

test('ordinary raster output retains the original bytes independently of a transformed preview', async () => {
  const options = setup()
  options.attachments.saveImages = async inputs => [{ attachmentId: 'normalized-preview', mediaType: 'image/jpeg', bytes: 12, width: 256, height: 144, name: inputs[0].name }]
  const result = await executeImageGeneration({ ...args, size: '3840x2160', output_format: 'png' }, options)
  assert.deepEqual(options.attachments.saved.files[0].data, png)
  assert.ok(result.images[0].file.name.endsWith('.png'))
  assert.equal(result.images[0].attachment.mediaType, 'image/jpeg')
  assert.equal(result.images[0].mediaType, 'image/png')
  assert.ok(renderImageResult(result).some(block => block.type === 'file' && block.attachment.attachmentId === result.images[0].file.attachmentId))
})

for (const ending of ['reset', 'deadline']) {
  test(`a completed SSE image is saved before a trailing ${ending} and remains available`, async () => {
    const options = setup()
    options.config = { ...config, imageTimeoutMs: ending === 'deadline' ? 30 : 1000 }
    const event = { type: 'image_generation.completed', b64_json: b64(png), created_at: 44, output_format: 'png', usage: { total_tokens: 9 } }
    let pulls = 0
    let readOriginal = false
    const underlyingSave = options.attachments.saveFile
    options.attachments.saveFile = async input => { readOriginal = true; return underlyingSave(input) }
    const stream = new ReadableStream({
      pull(controller) {
        if (pulls++ === 0) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`))
        else {
          assert.equal(readOriginal, true, 'persist the completed image before another network read')
          if (ending === 'reset') controller.error(new Error('connection reset after completed'))
        }
      },
    }, { highWaterMark: 0 })
    options.fetchImpl = async (url, init) => { options.calls.push({ url, init }); return new Response(stream, { headers: { 'content-type': 'text/event-stream' } }) }
    const result = await executeImageGeneration({ ...args, stream: true }, options)
    assert.equal(result.images.length, 1)
    assert.ok(result.images[0].file)
    assert.equal(result.created, 44)
    assert.deepEqual(result.usage, { total_tokens: 9 })
    assert.ok(result.warnings.length > 0)
    assert.equal(stream.locked, false)
    assert.equal(options.calls.length, 1)
  })
}

test('later-image storage failures preserve previously saved images and API metadata', async () => {
  const options = setup(response(2, { usage: { total_tokens: 9 } }))
  const save = options.attachments.saveFile
  let saves = 0
  options.attachments.saveFile = async input => { if (++saves === 2) throw new Error('disk full'); return save(input) }
  const result = await executeImageGeneration({ ...args, n: 2 }, options)
  assert.equal(result.images.length, 1)
  assert.ok(result.images[0].file)
  assert.ok(result.warnings.some(message => /Output image 2/u.test(message)))
  assert.equal(result.created, 42)
  assert.deepEqual(result.usage, { total_tokens: 9 })
  assert.equal(options.calls.length, 1)
})

test('a failed progressive image does not prevent receiving and saving the final image', async () => {
  const options = setup()
  const save = options.attachments.saveFile
  let saves = 0
  options.attachments.saveFile = async input => { if (++saves === 1) throw new Error('temporary storage fault'); return save(input) }
  options.fetchImpl = async (url, init) => {
    options.calls.push({ url, init })
    return new Response([
      { type: 'image_generation.partial_image', b64_json: b64(png), partial_image_index: 0 },
      { type: 'image_generation.completed', b64_json: b64(png), created_at: 44 },
    ].map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } })
  }
  const result = await executeImageGeneration({ ...args, stream: true, partial_images: 1 }, options)
  assert.equal(result.images.length, 1)
  assert.equal(result.partial_images.length, 0)
  assert.ok(result.images[0].file)
  assert.ok(result.warnings.some(message => /Progressive image/u.test(message)))
  assert.equal(options.calls.length, 1)
})

test('explicit caller cancellation still rejects after a completed image has been saved', async () => {
  const controller = new AbortController()
  const reason = new Error('user stopped generation')
  const options = setup()
  options.signal = controller.signal
  options.onImageEvent = event => { if (event.type === 'image_generation.completed') controller.abort(reason) }
  options.fetchImpl = async () => new Response(`data: ${JSON.stringify({ type: 'image_generation.completed', b64_json: b64(png), created_at: 44 })}\n\n`, { headers: { 'content-type': 'text/event-stream' } })
  await assert.rejects(() => executeImageGeneration({ ...args, stream: true }, options), error => error === reason)
  assert.equal(options.attachments.saved.files.length, 1)
})

test('progressive image references are rendered into session history for later editing', async () => {
  const options = setup()
  options.fetchImpl = async () => new Response([
    { type: 'image_generation.partial_image', b64_json: b64(png), partial_image_index: 0 },
    { type: 'image_generation.completed', b64_json: b64(png), created_at: 42 },
  ].map(event => `data: ${JSON.stringify(event)}\n\n`).join(''))
  const result = await executeImageGeneration({ ...args, stream: true, partial_images: 1 }, options)
  assert.equal(Object.values(result.partial_images[0]).includes(undefined), false)
  const blocks = renderImageResult(result)
  const partial = result.partial_images[0].attachment
  assert.ok(blocks.some(block => block.type === 'image' && block.attachment.attachmentId === partial.attachmentId))
})
