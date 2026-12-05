const assert = require('node:assert/strict')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { createRequire } = require('node:module')
const { pathToFileURL } = require('node:url')

// Run with the installed DSH Electron runtime and ELECTRON_RUN_AS_NODE=1.
// All image preparation and provider responses stay in memory; no API calls or attachment writes.
;(async () => {
  assert.ok(process.env.DSH_INSTALL_DIR, 'DSH_INSTALL_DIR must point to the running DSH installation')
  const anchored = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'))
  const toolsDir = path.dirname(anchored.resolve('@deepseek-ai/dsh-tools/package.json'))
  const schema = await import(pathToFileURL(path.join(toolsDir, 'lib/types/json-schema.js')).href)
  const images = await import(pathToFileURL(path.resolve(__dirname, '../images.js')).href)
  const inputs = await import(pathToFileURL(path.resolve(__dirname, '../image-inputs.js')).href)
  for (const name of ['IMAGE_PARAMETERS', 'MULTIPART_EDIT_IMAGE_PARAMETERS', 'JSON_EDIT_IMAGE_PARAMETERS', 'EDIT_IMAGE_PARAMETERS', 'IMAGE_OUTPUT_SCHEMA']) schema.assertSupportedJsonSchema(images[name])

  const png = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/r6sAAAAASUVORK5CYII=', 'base64'))
  let count = 0
  const base = {
    provider: { id: 'verification', baseURL: 'http://provider.test' },
    config: { imagePath: '/v1/images/generations', imageEditPath: '/v1/images/edits', imageTimeoutMs: 5000 },
    attachments: {
      saveFile: async input => ({ attachmentId: `file-${++count}`, bytes: input.data.length, name: input.name }),
      saveImages: async uploads => uploads.map(input => ({ attachmentId: `image-${++count}`, mediaType: input.mediaType, bytes: input.data.length, width: 1, height: 1, name: input.name })),
    },
    loadEditImages: async () => [{ data: png, mediaType: 'image/png' }],
    fetchImpl: async () => Response.json({ created: 42, output_format: 'png', data: [{ b64_json: Buffer.from(png).toString('base64') }] }),
  }
  const cases = [
    [images.createImageToolDefinition, images.executeImageGeneration, { model: 'gpt-image-2.6-flare', prompt: 'draw' }],
    [images.createEditImageToolDefinition, images.executeImageEdit, { model: 'gpt-image-2.6-flare', prompt: 'edit', image: 'input.png' }],
    [images.createEditImageToolDefinition, images.executeImageEdit, { prompt: 'edit', images: [{ file_id: 'file-source' }], model: null, moderation: 'low' }],
  ]
  for (const [factory, execute, args] of cases) {
    const definition = factory(async () => {})
    assert.deepEqual(schema.validateJsonSchemaValue(definition.parameters, args), [])
    const value = await execute(args, base)
    assert.deepEqual(schema.validateJsonSchemaValue(definition.output.schema, value), [])
    definition.output.render(args, value)
  }
  const streamed = await images.executeImageGeneration({ model: 'gpt-image-2.6-flare', prompt: 'draw', stream: true }, {
    ...base,
    fetchImpl: async () => new Response([
      { type: 'image_generation.partial_image', b64_json: Buffer.from(png).toString('base64'), partial_image_index: 0 },
      { type: 'image_generation.completed', b64_json: Buffer.from(png).toString('base64'), created_at: 42 },
    ].map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } }),
  })
  assert.deepEqual(schema.validateJsonSchemaValue(images.IMAGE_OUTPUT_SCHEMA, streamed), [])
  for (const output_format of ['gif', 'svg']) {
    const data = Buffer.from(output_format === 'svg' ? '<svg xmlns="http://www.w3.org/2000/svg"/>' : 'GIF89a')
    const value = await images.executeImageGeneration({ model: 'gpt-image-2.6-flare', prompt: 'draw', output_format }, {
      ...base, fetchImpl: async () => Response.json({ created: 42, output_format, data: [{ b64_json: data.toString('base64') }] }),
    })
    assert.deepEqual(schema.validateJsonSchemaValue(images.IMAGE_OUTPUT_SCHEMA, value), [])
  }

  const attachmentDir = path.dirname(anchored.resolve('@deepseek-ai/dsh-attachment-local/package.json'))
  const attachmentApiDir = path.dirname(anchored.resolve('@deepseek-ai/dsh-attachment/package.json'))
  const { AttachmentStore } = await import(pathToFileURL(path.join(attachmentApiDir, 'lib/index.js')).href)
  const imageOnly = Object.create(AttachmentStore.prototype)
  imageOnly.saveImages = base.attachments.saveImages
  const fileStorageAvailable = typeof imageOnly.saveFile === 'function' && imageOnly.saveFile !== AttachmentStore.prototype.saveFile
  assert.equal(fileStorageAvailable, false, 'the inherited rejection method is not a file-storage capability')
  const previewOnly = await images.executeImageGeneration({ model: 'gpt-image-2.6-flare', prompt: 'draw' }, { ...base, attachments: imageOnly, fileStorageAvailable })
  assert.equal(previewOnly.images[0].original_unavailable, true)
  assert.deepEqual(schema.validateJsonSchemaValue(images.IMAGE_OUTPUT_SCHEMA, previewOnly), [])
  await assert.rejects(() => images.executeImageGeneration({ model: 'gpt-image-2.6-flare', prompt: 'draw', output_format: 'svg' }, { ...base, attachments: imageOnly, fileStorageAvailable, fetchImpl: async () => { throw new Error('must not dispatch an unsupported format') } }), /original-file attachment storage/)
  const sharp = createRequire(path.join(attachmentDir, 'package.json'))('sharp')
  const { prepareImageFile } = await import(pathToFileURL(path.join(attachmentDir, 'lib/index.js')).href)
  const original = await sharp({ create: { width: 3840, height: 2160, channels: 3, background: { r: 30, g: 60, b: 90 } } }).png().toBuffer()
  const hash = value => createHash('sha256').update(value).digest('hex')
  let preserved
  let preview
  let originalRef
  const value = await images.executeImageGeneration({ model: 'gpt-image-2.6-flare', prompt: 'draw', size: '3840x2160', output_format: 'png' }, {
    ...base,
    attachments: {
      async saveFile(input) {
        preserved = Buffer.from(input.data)
        originalRef = { attachmentId: `sha256:${hash(preserved)}`, bytes: preserved.length, name: input.name }
        return originalRef
      },
      async saveImages(uploads) {
        preview = await prepareImageFile(uploads[0], {
          maxImageBytes: 50 * 1024 * 1024, maxImagePixels: 64_000_000, maxImageDimension: 65535,
          mediaTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
        }, { maxPixels: 2048 * 2048, maxDimension: 8192, maxBytes: 4 * 1024 * 1024 })
        return [preview.ref]
      },
    },
    fetchImpl: async () => Response.json({ created: 42, output_format: 'png', size: '3840x2160', data: [{ b64_json: original.toString('base64') }] }),
  })
  assert.deepEqual(preserved, original)
  assert.equal(hash(preserved), hash(original))
  assert.equal(value.images[0].file.attachmentId, originalRef.attachmentId)
  assert.ok(preview.ref.width * preview.ref.height <= 2048 * 2048)
  assert.notEqual(hash(preview.data), hash(original), 'exercise real normalization, not an identity mock')
  const raw = await sharp(preserved).metadata()
  assert.equal(raw.width, 3840)
  assert.equal(raw.height, 2160)
  assert.equal(raw.format, 'png')
  assert.deepEqual(schema.validateJsonSchemaValue(images.IMAGE_OUTPUT_SCHEMA, value), [])
  const rendered = images.renderImageResult(value)
  const reloaded = await inputs.loadImageInput(`attachment:${originalRef.attachmentId}`, {
    agent: { session: { deriveMessages: () => [{ content: rendered }] } },
    attachments: { readFileStream: async function* (ref) { assert.equal(ref.attachmentId, originalRef.attachmentId); yield preserved } },
  })
  assert.equal(hash(reloaded.data), hash(original))
  console.log(JSON.stringify({ schemas: 5, validatedExecutions: 8, imageOnlyBackendCapabilityChecked: true, original: { format: raw.format, width: raw.width, height: raw.height, sha256: hash(original), retainedSha256: hash(preserved) }, preview: { format: preview.ref.mediaType, width: preview.ref.width, height: preview.ref.height }, originalAttachmentReusedForEditing: true, status: 'passed' }, null, 2))
})().catch(error => { console.error(error); process.exitCode = 1 })
