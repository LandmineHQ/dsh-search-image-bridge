import { Buffer } from 'node:buffer'

export const MAX_EDIT_IMAGES = 16
export const MAX_EDIT_IMAGE_BYTES = 50_000_000
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']

export function imageMediaType(data) {
  const matches = signature => signature.every((value, index) => data[index] === value)
  if (matches([137, 80, 78, 71, 13, 10, 26, 10])) return 'image/png'
  if (matches([255, 216, 255])) return 'image/jpeg'
  if (matches([71, 73, 70, 56, 55, 97]) || matches([71, 73, 70, 56, 57, 97])) return 'image/gif'
  if (matches([82, 73, 70, 70]) && [87, 69, 66, 80].every((value, index) => data[index + 8] === value)) return 'image/webp'
  return undefined
}

export function decodeImageBase64(value, maxBytes = MAX_EDIT_IMAGE_BYTES) {
  if (typeof value !== 'string' || value === '') throw new Error('The image has no Base64 data.')
  if (value.length > Math.ceil(maxBytes / 3) * 4 + 1024) throw new Error(`The image exceeds the ${maxBytes}-byte limit.`)
  const compact = value.replace(/\s+/gu, '')
  if (compact.length % 4 === 1 || !/^[A-Za-z\d+/]*={0,2}$/u.test(compact)) throw new Error('The image contains invalid Base64 data.')
  const bytes = Buffer.from(compact, 'base64')
  if (bytes.length === 0 || bytes.toString('base64').replace(/=+$/u, '') !== compact.replace(/=+$/u, '')) {
    throw new Error('The image contains non-canonical Base64 data.')
  }
  if (bytes.byteLength > maxBytes) throw new Error(`The image exceeds the ${maxBytes}-byte limit.`)
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

function sessionAttachments(agent) {
  const entries = new Map()
  for (const message of agent?.session?.deriveMessages?.() ?? []) {
    if (!Array.isArray(message.content)) continue
    for (const block of message.content) {
      if (!['image', 'file'].includes(block?.type) || !block.attachment) continue
      const id = block.attachment.attachmentId
      // File references preserve original bytes when an image preview was normalized.
      if (!entries.has(id) || block.type === 'file') entries.set(id, { type: block.type, ref: block.attachment })
    }
  }
  return [...entries.values()]
}

async function readSessionFile(ref, options, constraints) {
  if (!options.attachments?.readFileStream) throw new Error('File attachment reads are unavailable in this profile.')
  const maxBytes = constraints.maxBytes ?? MAX_EDIT_IMAGE_BYTES
  if (ref.bytes >= maxBytes) throw new Error(`${constraints.field ?? 'image'} must be smaller than ${maxBytes} bytes.`)
  const chunks = []
  let total = 0
  for await (const chunk of options.attachments.readFileStream(ref, options.signal)) {
    options.signal?.throwIfAborted()
    total += chunk.byteLength
    if (total >= maxBytes) throw new Error(`${constraints.field ?? 'image'} must be smaller than ${maxBytes} bytes.`)
    chunks.push(chunk)
  }
  options.signal?.throwIfAborted()
  const data = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength }
  return checkedImage(data, constraints, ref.name)
}

function checkedImage(data, constraints, name) {
  const { maxBytes = MAX_EDIT_IMAGE_BYTES, mediaTypes = IMAGE_TYPES, field = 'image' } = constraints
  if (data.byteLength === 0 || data.byteLength >= maxBytes) throw new Error(`${field} must be non-empty and smaller than ${maxBytes} bytes.`)
  const mediaType = imageMediaType(data)
  if (!mediaType || !mediaTypes.includes(mediaType)) throw new Error(`${field} must use ${mediaTypes.join(', ')}.`)
  return { data, mediaType, ...(name ? { name } : {}) }
}

async function readBinaryResponse(response, signal, maxBytes) {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared >= maxBytes) {
    void response.body?.cancel().catch(() => {})
    throw new Error(`The image must be smaller than ${maxBytes} bytes.`)
  }
  const reader = response.body?.getReader()
  if (!reader) throw new Error('The image response has no readable body.')
  const chunks = []
  let total = 0
  let complete = false
  const abort = () => { void reader.cancel(signal.reason).catch(() => {}) }
  signal?.addEventListener('abort', abort, { once: true })
  try {
    signal?.throwIfAborted()
    for (;;) {
      const { done, value } = await reader.read()
      signal?.throwIfAborted()
      if (done) { complete = true; break }
      total += value.byteLength
      if (total >= maxBytes) throw new Error(`The image must be smaller than ${maxBytes} bytes.`)
      chunks.push(value)
    }
  } finally {
    signal?.removeEventListener('abort', abort)
    if (!complete) void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  const data = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength }
  return data
}

/** Public image URLs are fetched without provider headers or credentials. */
export async function fetchImageInput(address, options, constraints = {}) {
  let url
  try { url = new URL(address) } catch { throw new Error('The image URL is invalid.') }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('The image URL must use HTTP or HTTPS without user information.')
  }
  const timeout = AbortSignal.timeout(options.config?.imageTimeoutMs ?? 300_000)
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout
  signal.throwIfAborted()
  let response
  try {
    response = await (options.fetchImageImpl ?? options.fetchImpl ?? fetch)(url.toString(), {
      method: 'GET', signal, redirect: 'error', credentials: 'omit', headers: { accept: 'image/png,image/jpeg,image/webp' },
    })
  } catch {
    signal.throwIfAborted()
    throw new Error('The image URL could not be downloaded.')
  }
  if (!response.ok) {
    void response.body?.cancel().catch(() => {})
    throw new Error(`The image download failed (HTTP ${response.status}).`)
  }
  const data = await readBinaryResponse(response, signal, constraints.maxBytes ?? MAX_EDIT_IMAGE_BYTES)
  signal.throwIfAborted()
  return checkedImage(data, constraints)
}

async function readLocal(address, options, constraints) {
  const { fs, workingDirectory, agent, signal } = options
  if (!fs || !workingDirectory) throw new Error('Local image input requires the session filesystem and working-directory services.')
  const cwd = await workingDirectory.ensure(agent, signal)
  const target = await fs.resolve(address, { cwd, signal })
  const info = await fs.stat(target, signal)
  if (!info) throw new Error(`Cannot read ${JSON.stringify(address)}: not found.`)
  if (info.type !== 'file') throw new Error(`Cannot read ${JSON.stringify(address)}: not a regular file.`)
  const maxBytes = constraints.maxBytes ?? MAX_EDIT_IMAGE_BYTES
  if (info.size >= maxBytes) throw new Error(`${constraints.field ?? 'image'} must be smaller than ${maxBytes} bytes.`)
  const data = await fs.readBytes(target, signal, maxBytes)
  signal?.throwIfAborted()
  const image = checkedImage(data, constraints, address.split(/[\\/]/u).at(-1))
  options.observe?.(target, info)
  return image
}

/** Resolve binary uploads through the caller's filesystem or session-owned attachments. */
export async function loadImageInput(address, options, constraints = {}) {
  if (typeof address !== 'string' || address.trim() === '') throw new Error(`${constraints.field ?? 'image'} must be a non-empty image address.`)
  const value = address.trim()
  options.signal?.throwIfAborted()
  if (/^https?:/iu.test(value)) return fetchImageInput(value, options, constraints)
  if (/^data:/iu.test(value)) {
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([\s\S]+)$/iu.exec(value)
    if (!match) throw new Error('Image data URLs must contain Base64 PNG, JPEG, or WebP data.')
    const image = checkedImage(decodeImageBase64(match[2], constraints.maxBytes), constraints)
    if (image.mediaType !== match[1].toLowerCase()) throw new Error('The image data URL type does not match its bytes.')
    return image
  }
  const owned = sessionAttachments(options.agent)
  const matches = owned.filter(entry => `attachment:${entry.ref.attachmentId}` === value
    || (entry.type === 'image' ? options.access?.(entry.ref)?.readonlyPath : options.fileAccess?.(entry.ref)?.readonlyPath) === value)
  if (matches.length > 1) throw new Error('This image address matches multiple session attachments. Use attachment:<attachmentId>.')
  if (matches.length === 1) {
    const entry = matches[0]
    if (entry.type === 'file') return readSessionFile(entry.ref, options, constraints)
    if (!options.attachments?.readImage) throw new Error('Image attachments are unavailable in this profile.')
    const { data } = await options.attachments.readImage(entry.ref, options.signal)
    options.signal?.throwIfAborted()
    return checkedImage(data, constraints, entry.ref.name)
  }
  if (value.startsWith('attachment:')) throw new Error('This image attachment is not available in the current conversation.')
  return readLocal(value, options, constraints)
}

export async function loadEditImages(input, options, constraints = {}) {
  const requested = Array.isArray(input) ? input : [input]
  const maxImages = constraints.maxImages ?? MAX_EDIT_IMAGES
  if (requested.length < 1 || requested.length > maxImages) throw new Error(`image must contain between 1 and ${maxImages} input images.`)
  const result = []
  for (const address of requested) result.push(await loadImageInput(address, options, constraints))
  return result
}

export function loadEditMask(input, options) {
  return loadImageInput(input, options, { field: 'mask', mediaTypes: ['image/png'], maxBytes: 4_000_000 })
}

export function loadEditMarkup(input, options) {
  return loadImageInput(input, options, { field: 'markup', mediaTypes: ['image/png'] })
}
