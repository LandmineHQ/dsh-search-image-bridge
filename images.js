import { requestProviderImage } from './http.js'
import { decodeImageBase64, fetchImageInput, imageMediaType, loadEditImages, loadEditMask, loadEditMarkup } from './image-inputs.js'

// OpenAI OpenAPI 898a052a76ee1bc8f1b9c1b9b48e30f4ef143eeb (2026-12-05).
// Multipart serialization follows OpenAI Python SDK 3098933be4ed4bd7fb4f7261679a8fc5c4fe8f26.
// Optional parameters are deliberately omitted instead of overriding OpenAI defaults.
export const IMAGE_DEFAULTS = Object.freeze({})
const nullable = (schema, description) => ({ oneOf: [schema, { type: 'null' }], description })
const string = description => nullable({ type: 'string' }, description)
const enumeration = (values, description) => nullable({ type: 'string', enum: values }, description)
const integer = description => nullable({ type: 'integer' }, description)
const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
const FORMATS = ['png', 'webp', 'jpeg', 'gif', 'svg']
const QUALITIES = ['low', 'medium', 'high', 'xhigh', 'max', 'auto', 'standard', 'hd']
const MAX_RESPONSE_BYTES = 1024 * 1024 * 1024
const MAX_OUTPUT_IMAGE_BYTES = 256 * 1024 * 1024

function svgParameters(edit) {
  const effort = { type: 'string', enum: EFFORTS }
  return nullable({
    type: 'object', additionalProperties: false,
    properties: {
      model: { type: 'string', description: 'Model used for SVG generation.' },
      reasoning: nullable({
        type: 'object', additionalProperties: false,
        properties: { effort: edit ? effort : nullable(effort, 'Reasoning effort for the SVG model.') },
      }, 'SVG reasoning settings.'),
    },
    ...edit ? {} : { required: ['model'] },
  }, 'SVG author settings for output_format=svg. Requires n=1; streaming, partial images, and output compression are unsupported.')
}

const COMMON_PARAMETERS = {
  prompt: { type: 'string', description: 'Image description or editing instructions; at most 32,000 Unicode characters.' },
  model: { type: 'string', description: 'Required OpenAI image model ID. No provider-specific model is supplied by this tool.' },
  background: enumeration(['transparent', 'opaque', 'auto'], 'Background mode; OpenAI defaults to auto. Transparency requires PNG or WebP.'),
  complexity: enumeration(['low', 'medium', 'high'], 'Image complexity; availability depends on the selected model.'),
  frame_count: integer('GIF frame count, from 2 to 16; OpenAI defaults to 9. Requires output_format=gif; GIF does not support streaming, partial images, masks, or custom compression.'),
  frame_duration_ms: integer('GIF frame duration, at least 20 ms; OpenAI defaults to 200, rounds to 10 ms, and caps the encoded delay at 655350 ms.'),
  n: integer('Number of output images, from 1 to 10; OpenAI defaults to 1. Model-specific restrictions are enforced by OpenAI.'),
  output_compression: integer('JPEG/WebP compression, from 0 to 100; OpenAI defaults to 100.'),
  output_format: enumeration(FORMATS, 'Output format. GIF and SVG require non-streaming requests; model support varies.'),
  partial_images: integer('Number of progressive images when streaming, from 0 to 3; OpenAI defaults to 0, requesting only the final image.'),
  quality: enumeration(QUALITIES, 'Image quality; OpenAI defaults to auto. Supported levels depend on the model.'),
  response_format: enumeration(['url', 'b64_json'], 'Deprecated response format for retired models. GPT image models always return Base64; omit this field for GPT image models. Not available for JSON edits.'),
  safety_identifier: string('Stable end-user safety identifier, at most 128 Unicode characters.'),
  size: string('OpenAI image size, such as auto, 1024x1024, or WIDTHxHEIGHT. Model-specific dimensions, aspect ratio, and pixel limits apply.'),
  stream: nullable({ type: 'boolean' }, 'Use the OpenAI SSE image stream. Partial and final images are saved as attachments; the tool returns when the stream completes.'),
  user: { type: 'string', description: 'Deprecated end-user identifier. Prefer safety_identifier.' },
}

export const IMAGE_PARAMETERS = {
  type: 'object', additionalProperties: false,
  properties: {
    ...COMMON_PARAMETERS,
    moderation: enumeration(['low', 'auto'], 'Content moderation level for generation; OpenAI defaults to auto.'),
    style: enumeration(['vivid', 'natural'], 'Deprecated style parameter for retired models. Describe the style in prompt for GPT image models.'),
    svg: svgParameters(false),
  },
  required: ['model', 'prompt'],
}

export const MULTIPART_EDIT_IMAGE_PARAMETERS = {
  type: 'object', additionalProperties: false,
  properties: {
    ...COMMON_PARAMETERS,
    image: {
      oneOf: [
        { type: 'string' },
        { type: 'array', items: { type: 'string' } },
      ],
      description: 'Multipart input: one image address or an array of 1 to 16. Use local paths, current-session attachment:<id>, HTTP(S) URLs, or Base64 data URLs. PNG/JPEG/WebP, each smaller than 50 MB. Uploads the original bytes as image/image[] files; model is required.',
    },
    input_fidelity: enumeration(['high', 'low'], 'Preservation of input details; model-specific. Omit for models that do not support this parameter.'),
    mask: { type: 'string', description: 'PNG mask address, smaller than 4 MB and matching the first image dimensions. Fully transparent pixels are edited. Cannot be combined with markup.' },
    markup: { type: 'string', description: 'Transparent PNG markup address for supported models. Must match the first image dimensions after orientation correction. Cannot be combined with mask.' },
    quality: enumeration(QUALITIES.filter(value => value !== 'hd'), 'Image quality; OpenAI defaults to auto. Supported levels depend on the model.'),
    svg: svgParameters(true),
  },
  required: ['model', 'prompt', 'image'],
}

export const IMAGE_REFERENCE_PARAMETERS = {
  oneOf: [
    { type: 'object', additionalProperties: false, properties: { image_url: { type: 'string', description: 'Fully qualified image URL or Base64 data URL, at most 20971520 characters.' } }, required: ['image_url'] },
    { type: 'object', additionalProperties: false, properties: { file_id: { type: 'string', description: 'OpenAI Files API image ID.' } }, required: ['file_id'] },
  ],
}

const { response_format: _responseFormat, ...JSON_COMMON_PARAMETERS } = COMMON_PARAMETERS
export const JSON_EDIT_IMAGE_PARAMETERS = {
  type: 'object', additionalProperties: false,
  properties: {
    ...JSON_COMMON_PARAMETERS,
    model: string('Optional JSON-edit model. When omitted, OpenAI selects its default model; this tool does not inject one.'),
    images: { type: 'array', items: IMAGE_REFERENCE_PARAMETERS, description: 'JSON input: 1 to 16 image references, each with exactly one image_url or file_id. Sent directly to OpenAI; cannot be combined with multipart image.' },
    mask: { ...IMAGE_REFERENCE_PARAMETERS, description: 'JSON reference for the PNG mask, with exactly one image_url or file_id. Cannot be combined with markup.' },
    markup: { ...IMAGE_REFERENCE_PARAMETERS, description: 'JSON reference for transparent PNG markup, with exactly one image_url or file_id. Cannot be combined with mask.' },
    input_fidelity: MULTIPART_EDIT_IMAGE_PARAMETERS.properties.input_fidelity,
    quality: enumeration(QUALITIES.filter(value => !['standard', 'hd'].includes(value)), 'GPT image quality for JSON edits; OpenAI defaults to auto.'),
    moderation: IMAGE_PARAMETERS.properties.moderation,
    svg: svgParameters(true),
  },
  required: ['images', 'prompt'],
}

// The tool exposes the union; the supplied image/images selects the exact API contract.
export const EDIT_IMAGE_PARAMETERS = {
  type: 'object', additionalProperties: false,
  properties: {
    ...MULTIPART_EDIT_IMAGE_PARAMETERS.properties,
    ...JSON_EDIT_IMAGE_PARAMETERS.properties,
    mask: { oneOf: [{ type: 'string' }, ...IMAGE_REFERENCE_PARAMETERS.oneOf], description: 'Multipart image mode: PNG mask address. JSON images mode: exactly one image_url or file_id. Cannot be combined with markup.' },
    markup: { oneOf: [{ type: 'string' }, ...IMAGE_REFERENCE_PARAMETERS.oneOf], description: 'Multipart image mode: transparent PNG markup address. JSON images mode: exactly one image_url or file_id. Cannot be combined with mask.' },
    model: string('Required and non-null with multipart image; optional or null with JSON images, where OpenAI supplies its default.'),
    moderation: enumeration(['low', 'auto'], 'JSON images mode only; content moderation level, default auto. Not accepted with multipart image.'),
    quality: enumeration(QUALITIES.filter(value => value !== 'hd'), 'Image quality, default auto. JSON images accepts low/medium/high/xhigh/max/auto; legacy standard is only accepted with multipart image.'),
  },
  required: ['prompt'],
}

const arbitraryObject = { type: 'object', additionalProperties: true }
const imageRef = {
  type: 'object', additionalProperties: true,
  properties: {
    attachmentId: { type: 'string' }, mediaType: { type: 'string' }, bytes: { type: 'integer' },
    width: { type: 'integer' }, height: { type: 'integer' }, name: { type: 'string' },
  },
  required: ['attachmentId', 'mediaType', 'bytes', 'width', 'height'],
}
const fileRef = {
  type: 'object', additionalProperties: true,
  properties: { attachmentId: { type: 'string' }, bytes: { type: 'integer' }, name: { type: 'string' } },
  required: ['attachmentId', 'bytes', 'name'],
}
const metadataProperties = {
  background: { type: 'string' }, output_format: { type: 'string' }, quality: { type: 'string' }, size: { type: 'string' },
  safety_identifier: string('Safety identifier returned by OpenAI.'), usage: arbitraryObject, svg_usage: arbitraryObject,
}
const resultImage = {
  type: 'object', additionalProperties: false,
  properties: {
    attachment: imageRef, file: fileRef, url: { type: 'string' },
    revised_prompt: { type: 'string' }, revisedPrompt: { type: 'string' },
    created_at: { type: 'integer' }, type: { type: 'string' }, partial_image_index: { type: 'integer' },
    mediaType: { type: 'string' }, download_error: { type: 'string' }, preview_unavailable: { type: 'boolean' }, original_unavailable: { type: 'boolean' },
    ...metadataProperties,
  },
}

export const IMAGE_OUTPUT_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: {
    created: { type: 'integer' }, provider: { type: 'string' }, model: { type: 'string' },
    action: { type: 'string', enum: ['generate', 'edit'] }, streamed: { type: 'boolean' },
    images: { type: 'array', items: resultImage }, partial_images: { type: 'array', items: resultImage },
    warnings: { type: 'array', items: { type: 'string' } },
    ...metadataProperties,
  },
  required: ['provider', 'action', 'images'],
}

function validateValue(value, schema, name) {
  if (schema.oneOf) {
    let matched = 0
    for (const candidate of schema.oneOf) {
      try { validateValue(value, candidate, name); matched++ } catch { /* Try the next exact alternative. */ }
    }
    if (matched !== 1) throw new Error(`${name} must match exactly one of its supported types or reference shapes.`)
    return
  }
  if (schema.type === 'null') {
    if (value !== null) throw new Error(`${name} must be null.`)
    return
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value)) throw new Error(`${name} must be an array.`)
    for (const [index, item] of value.entries()) validateValue(item, schema.items, `${name}[${index}]`)
    return
  }
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${name} must be an object.`)
    for (const field of schema.required ?? []) if (!Object.hasOwn(value, field)) throw new Error(`${name}.${field} is required.`)
    for (const [key, item] of Object.entries(value)) {
      if (!Object.hasOwn(schema.properties, key)) throw new Error(`Unsupported image parameter: ${name}.${key}`)
      validateValue(item, schema.properties[key], `${name}.${key}`)
    }
    return
  }
  const valid = schema.type === 'integer' ? Number.isInteger(value) : typeof value === schema.type
  if (!valid) throw new Error(`${name} must be ${schema.type === 'integer' ? 'an integer' : `a ${schema.type}`}.`)
  if (schema.enum && !schema.enum.includes(value)) throw new Error(`${name} must be one of: ${schema.enum.join(', ')}.`)
}

function normalizeArguments(args, parameters) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Image arguments must be an object.')
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(parameters.properties, key)) throw new Error(`Unsupported image parameter: ${key}`)
    if (args[key] !== undefined) validateValue(args[key], parameters.properties[key], key)
  }
  for (const key of parameters.required) if (args[key] === undefined) throw new Error(`${key} is required.`)
  if (typeof args.prompt !== 'string' || !args.prompt.trim()) throw new Error('prompt must be a non-empty string.')
  if ([...args.prompt].length > 32000) throw new Error('prompt must not exceed 32000 Unicode characters.')
  if (typeof args.model === 'string' && !args.model.trim()) throw new Error('model must be non-empty when supplied.')
  if (typeof args.safety_identifier === 'string' && [...args.safety_identifier].length > 128) throw new Error('safety_identifier must not exceed 128 Unicode characters.')
  if (typeof args.svg?.model === 'string' && args.svg.model.length === 0) throw new Error('svg.model must be non-empty when supplied.')
  for (const [field, min, max] of [['n', 1, 10], ['output_compression', 0, 100], ['partial_images', 0, 3], ['frame_count', 2, 16], ['frame_duration_ms', 20, Infinity]]) {
    if (args[field] != null && (args[field] < min || args[field] > max)) throw new Error(`${field} must be an integer from ${min} to ${max}.`)
  }
  if (args.stream === true && ['gif', 'svg'].includes(args.output_format)) throw new Error('GIF and SVG outputs do not support stream=true.')
  return Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined))
}

export function normalizeImageArguments(args) {
  return normalizeArguments(args, IMAGE_PARAMETERS)
}

function validateImageReference(reference, name) {
  if (reference.file_id !== undefined && reference.file_id.length === 0) throw new Error(`${name}.file_id must be non-empty.`)
  if (reference.image_url !== undefined) {
    if ([...reference.image_url].length > 20971520) throw new Error(`${name}.image_url exceeds the 20971520-character limit.`)
    let url
    try { url = new URL(reference.image_url) } catch { throw new Error(`${name}.image_url must be a fully qualified image URL or data URL.`) }
    if (!['http:', 'https:', 'data:'].includes(url.protocol)) throw new Error(`${name}.image_url must use HTTP, HTTPS, or a data URL.`)
  }
}

export function normalizeEditImageArguments(args) {
  if (args?.image !== undefined && args?.images !== undefined) throw new Error('Supply either multipart image or JSON images, not both.')
  const json = args?.images !== undefined
  const normalized = normalizeArguments(args, json ? JSON_EDIT_IMAGE_PARAMETERS : MULTIPART_EDIT_IMAGE_PARAMETERS)
  if (normalized.mask !== undefined && normalized.markup !== undefined) throw new Error('mask and markup cannot be combined.')
  if (json) {
    if (normalized.images.length < 1 || normalized.images.length > 16) throw new Error('images must contain between 1 and 16 references.')
    normalized.images.forEach((reference, index) => validateImageReference(reference, `images[${index}]`))
    for (const key of ['mask', 'markup']) if (normalized[key] !== undefined) validateImageReference(normalized[key], key)
    return { transport: 'json', body: normalized }
  }
  const { image, mask, markup, ...body } = normalized
  const images = Array.isArray(image) ? image : [image]
  if (images.length < 1 || images.length > 16 || images.some(value => !value.trim())) throw new Error('image must contain between 1 and 16 non-empty image addresses.')
  for (const [field, value] of [['mask', mask], ['markup', markup]]) {
    if (value !== undefined && !value.trim()) throw new Error(`${field} must be a non-empty image address.`)
  }
  return { transport: 'multipart', body, image, ...(mask !== undefined ? { mask } : {}), ...(markup !== undefined ? { markup } : {}) }
}

/** Match the OpenAI SDK multipart field naming, including nested SVG settings. */
export function appendFormFields(form, value, prefix = '') {
  for (const [key, item] of Object.entries(value)) {
    if (item == null) continue
    const name = prefix ? `${prefix}[${key}]` : key
    if (typeof item === 'object') appendFormFields(form, item, name)
    else form.append(name, String(item))
  }
}

function operationOptions(options) {
  const timeout = AbortSignal.timeout(options.config.imageTimeoutMs)
  return { ...options, callerSignal: options.signal, deadlineSignal: timeout, signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout }
}

function metadata(value) {
  const result = {}
  for (const key of Object.keys(metadataProperties)) if (value?.[key] !== undefined) result[key] = value[key]
  return result
}

async function storeImage(item, format, options, name) {
  options.signal?.throwIfAborted()
  const result = {}
  if (typeof item.url === 'string' && item.url !== '') result.url = item.url
  if (typeof item.revised_prompt === 'string') {
    result.revised_prompt = item.revised_prompt
    result.revisedPrompt = item.revised_prompt
  }
  if (result.url && !options.attachments?.saveImages && !options.attachments?.saveFile) return result
  let input
  if (typeof item.b64_json === 'string' && item.b64_json !== '') {
    const data = decodeImageBase64(item.b64_json, MAX_OUTPUT_IMAGE_BYTES)
    const mediaType = imageMediaType(data) ?? (format === 'svg' ? 'image/svg+xml' : undefined)
    if (!mediaType) throw new Error('The provider returned an unsupported image encoding.')
    input = { data, mediaType }
  } else if (result.url) {
    try { input = await fetchImageInput(result.url, options, { maxBytes: MAX_OUTPUT_IMAGE_BYTES, mediaTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] }) }
    catch (error) {
      options.signal?.throwIfAborted()
      result.download_error = error instanceof Error ? error.message : 'The generated image could not be downloaded.'
      return result
    }
  } else throw new Error('An image response item must contain b64_json or url.')
  options.signal?.throwIfAborted()
  result.mediaType = input.mediaType
  const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' }[input.mediaType]
  const filename = `${name}.${extension}`
  const filesRequired = ['image/gif', 'image/svg+xml'].includes(input.mediaType)
  try {
    if (options.fileStorageAvailable !== false && options.attachments?.saveFile) {
      try {
        result.file = await options.attachments.saveFile({ data: input.data, name: filename })
      } catch (error) {
        options.callerSignal?.throwIfAborted()
        if (filesRequired || error?.code !== 'ATTACHMENT_FILES_UNSUPPORTED') throw error
        result.original_unavailable = true
      }
      options.signal?.throwIfAborted()
    } else if (filesRequired || !options.attachments?.saveImages) {
      throw new Error('The attachment provider must support file storage for this image format.')
    } else result.original_unavailable = true
    if (input.mediaType !== 'image/svg+xml' && options.attachments?.saveImages) {
      try {
        const refs = await options.attachments.saveImages([{ ...input, name: filename }])
        if (!refs?.[0]) throw new Error('The attachment provider returned no image reference.')
        result.attachment = refs[0]
      } catch (error) {
        options.signal?.throwIfAborted()
        if (!result.file) throw error
        result.preview_unavailable = true
      }
    }
    options.signal?.throwIfAborted()
  } catch (error) {
    options.callerSignal?.throwIfAborted()
    if (result.file && options.deadlineSignal?.aborted) {
      result.preview_unavailable = true
      return result
    }
    options.signal?.throwIfAborted()
    if (!result.url) throw error
    result.download_error = 'The downloaded image could not be saved as an attachment; the original URL is available.'
  }
  return result
}

async function requestImages(body, requestBody, path, options, action) {
  if (['gif', 'svg'].includes(body.output_format) && (options.fileStorageAvailable === false || !options.attachments?.saveFile)) {
    throw new Error('GIF and SVG output require original-file attachment storage in this profile.')
  }
  if (!options.attachments?.saveImages && !options.attachments?.saveFile && body.response_format !== 'url') {
    throw new Error('Image attachment storage is unavailable in this profile.')
  }
  const partials = []
  const images = []
  const warnings = []
  const name = `openai-${action}-${Date.now()}`
  const prefix = action === 'generate' ? 'image_generation' : 'image_edit'
  let responseMeta = {}
  let created
  let completedCount = 0

  async function capture(item, index, partial = false) {
    try {
      const image = await storeImage(item, item.output_format ?? responseMeta.output_format ?? body.output_format, options, `${name}-${partial ? 'partial-' : ''}${index + 1}`)
      const saved = {
        ...image, ...metadata(item),
        ...(Number.isInteger(item.created_at) ? { created_at: item.created_at } : {}),
        ...(typeof item.type === 'string' ? { type: item.type } : {}),
        ...(partial && Number.isInteger(item.partial_image_index) ? { partial_image_index: item.partial_image_index } : {}),
      }
      ;(partial ? partials : images).push(saved)
      if (image.original_unavailable) warnings.push(`${partial ? 'Progressive' : 'Output'} image ${index + 1} original-file storage is unavailable. Only the image preview is saved and may be normalized.`)
      if (image.preview_unavailable) warnings.push(`${partial ? 'Progressive' : 'Output'} image ${index + 1} preview is unavailable. The original file is saved.`)
    } catch (error) {
      // An explicit caller cancellation is authoritative even after some images were saved.
      options.callerSignal?.throwIfAborted()
      options.signal?.throwIfAborted()
      warnings.push(`${partial ? 'Progressive' : 'Output'} image ${index + 1} could not be saved. Other completed images remain available.`)
    }
  }

  let value
  try {
    ;({ value } = await requestProviderImage({
      provider: options.provider, credential: options.credential, path, body: requestBody,
      timeoutMs: options.config.imageTimeoutMs, signal: options.signal, stream: body.stream === true,
      attribution: options.attribution, fetchImpl: options.fetchImpl, maxResponseBytes: MAX_RESPONSE_BYTES,
      onEvent: async event => {
        if (event.type === `${prefix}.partial_image`) {
          await capture(event, partials.length, true)
        } else if (event.type === `${prefix}.completed`) {
          if (completedCount >= 10) throw new Error('The image stream returned more than 10 completed images.')
          responseMeta = metadata(event)
          if (created === undefined) created = event.created_at
          await capture(event, completedCount++)
        }
        await options.onImageEvent?.(event)
      },
    }))
  } catch (error) {
    options.callerSignal?.throwIfAborted()
    if (body.stream !== true || images.length === 0) throw error
    if (options.signal?.aborted && !options.deadlineSignal?.aborted) throw error
    warnings.push('The image stream ended with a transport error or deadline after a completed image. Saved final images are available; the request was not retried.')
  }

  if (body.stream === true) {
    if (completedCount === 0) throw new Error('The image stream ended without the expected completed event.')
  } else {
    options.signal?.throwIfAborted()
    const items = value.data
    responseMeta = metadata(value)
    created = value.created
    if (!Array.isArray(items) || items.length === 0 || items.length > 10) throw new Error('The Images response must contain between 1 and 10 image results.')
    for (const [index, item] of items.entries()) {
      try { await capture(item, index) } catch (error) {
        options.callerSignal?.throwIfAborted()
        if (images.length === 0 || !options.deadlineSignal?.aborted) throw error
        warnings.push('The image deadline elapsed while saving later images. Previously saved output images remain available.')
        break
      }
    }
  }
  if (images.length === 0) throw new Error('No completed image could be saved or returned. The image request was not retried.')
  options.callerSignal?.throwIfAborted()
  return {
    provider: options.provider.id, ...(typeof body.model === 'string' ? { model: body.model } : {}), action,
    ...(Number.isInteger(created) ? { created } : {}), ...responseMeta,
    streamed: body.stream === true, images, ...(body.stream === true ? { partial_images: partials } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
  }
}

export async function executeImageGeneration(args, options) {
  const body = normalizeImageArguments(args)
  return requestImages(body, body, options.config.imagePath, operationOptions(options), 'generate')
}

export async function executeImageEdit(args, options) {
  const normalized = normalizeEditImageArguments(args)
  const { body, image, mask, markup } = normalized
  const scoped = operationOptions(options)
  if (normalized.transport === 'json') return requestImages(body, body, options.config.imageEditPath, scoped, 'edit')
  const inputs = await (options.loadEditImages ?? loadEditImages)(image, scoped)
  const form = new FormData()
  appendFormFields(form, body)
  const field = Array.isArray(image) ? 'image[]' : 'image'
  inputs.forEach((input, index) => form.append(field, new Blob([input.data], { type: input.mediaType }), input.name ?? `image-${index + 1}.${input.mediaType === 'image/jpeg' ? 'jpg' : input.mediaType.split('/')[1]}`))
  for (const [key, address, loader] of [['mask', mask, options.loadEditMask ?? loadEditMask], ['markup', markup, options.loadEditMarkup ?? loadEditMarkup]]) {
    if (address === undefined) continue
    const input = await loader(address, scoped)
    form.append(key, new Blob([input.data], { type: input.mediaType }), input.name ?? `${key}.png`)
  }
  scoped.signal.throwIfAborted()
  return requestImages(body, form, options.config.imageEditPath, scoped, 'edit')
}

export function renderImageResult(value) {
  const action = value.action === 'edit' ? 'Edited' : 'Generated'
  const blocks = [{ type: 'text', text: `${action} ${value.images.length} image${value.images.length === 1 ? '' : 's'} with ${value.provider}${value.model ? `/${value.model}` : ''}.` }]
  for (const [index, image] of value.images.entries()) {
    if (image.revised_prompt ?? image.revisedPrompt) blocks.push({ type: 'text', text: `Revised prompt ${index + 1}: ${image.revised_prompt ?? image.revisedPrompt}` })
    if (image.attachment) blocks.push({ type: 'image', attachment: image.attachment })
    if (image.file) blocks.push({ type: 'file', attachment: image.file })
    if (image.url) blocks.push({ type: 'text', text: `Image ${index + 1} URL: ${image.url}` })
    if (image.download_error) blocks.push({ type: 'text', text: `Image download: ${image.download_error}` })
  }
  if (value.partial_images?.length) {
    blocks.push({ type: 'text', text: `Progressive images (${value.partial_images.length}):` })
    for (const image of value.partial_images) {
      if (image.attachment) blocks.push({ type: 'image', attachment: image.attachment })
      if (image.file) blocks.push({ type: 'file', attachment: image.file })
    }
  }
  for (const warning of value.warnings ?? []) blocks.push({ type: 'text', text: `Warning: ${warning}` })
  if (value.usage) blocks.push({ type: 'text', text: `Usage: ${JSON.stringify(value.usage)}` })
  if (value.svg_usage) blocks.push({ type: 'text', text: `SVG usage: ${JSON.stringify(value.svg_usage)}` })
  return blocks
}

function definition(name, description, parameters, execute) {
  return {
    name, description, parameters,
    output: {
      schema: IMAGE_OUTPUT_SCHEMA,
      render: (_args, value) => renderImageResult(value),
      presentationMeta: (_args, value) => value,
    },
    timeoutMs: 310_000, isConcurrencySafe: () => true, execute,
    presentCall: args => ({ card: 'generic', title: args.prompt, kind: 'edit', rawInput: args.prompt }),
  }
}

export function createImageToolDefinition(execute) {
  return definition('generate_image', 'Generate images using the standard OpenAI Images API. Supports all generation parameters, streaming progressive images, URL/Base64 responses, and GIF/SVG output where supported by the chosen model. Returns durable image or file attachments and API metadata.', IMAGE_PARAMETERS, execute)
}

export function createEditImageToolDefinition(execute) {
  return definition('edit_image', 'Edit images using the standard OpenAI Images API. Use image for multipart uploads or images for JSON references by image_url/file_id. Supports mask or markup, streaming, and model-specific GIF/SVG output. Returns durable image or file attachments and API metadata.', EDIT_IMAGE_PARAMETERS, execute)
}
