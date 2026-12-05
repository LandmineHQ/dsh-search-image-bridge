import { joinProviderUrl } from './endpoint.js'

const decoder = new TextDecoder()

async function readBounded(response, maxBytes) {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => {})
    throw new Error(`The provider response exceeds the ${maxBytes}-byte limit.`)
  }
  if (!response.body?.getReader) {
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength > maxBytes) throw new Error(`The provider response exceeds the ${maxBytes}-byte limit.`)
    return bytes
  }
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value)
      total += chunk.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new Error(`The provider response exceeds the ${maxBytes}-byte limit.`)
      }
      chunks.push(chunk)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  return bytes
}

function redact(value, secret) {
  return typeof secret === 'string' && secret.trim() !== '' ? value.split(secret.trim()).join('[redacted]') : value
}

function providerSecrets(provider, credential, headers) {
  const authorization = headers.get('authorization')
  return [...new Set([
    credential?.value, authorization, authorization?.replace(/^(?:Bearer|Basic)\s+/iu, ''),
    ...new Headers(provider.headers ?? {}).values(),
  ].filter(value => typeof value === 'string' && value.trim() !== '').map(value => value.trim()))]
    .sort((left, right) => right.length - left.length)
}

function responseError(status, payload, text) {
  const detail = typeof payload?.error?.message === 'string' ? payload.error.message
    : typeof payload?.message === 'string' ? payload.message : text.trim()
  const error = new Error(`Provider request failed (HTTP ${status})${detail === '' ? '' : `: ${detail}`}`)
  error.status = status
  if (typeof payload?.error?.code === 'string') error.code = payload.error.code
  return error
}

/** Send one credentialed request entirely in the Host and parse bounded JSON. */
export async function requestProviderJson({
  provider, credential, path, body, timeoutMs, signal, attribution = {}, fetchImpl = fetch, maxResponseBytes,
}) {
  const url = joinProviderUrl(provider.baseURL, path)
  const headers = new Headers(provider.headers ?? {})
  headers.set('accept', 'application/json')
  headers.set('content-type', 'application/json')
  for (const [name, value] of Object.entries(attribution)) {
    if (!headers.has(name)) headers.set(name, value)
  }
  if (!headers.has('authorization') && typeof credential?.value === 'string' && credential.value.trim() !== '') {
    headers.set('authorization', `Bearer ${credential.value.trim()}`)
  }
  const timeout = AbortSignal.timeout(timeoutMs)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
  combined.throwIfAborted()
  const secrets = providerSecrets(provider, credential, headers)
  try {
    let response
    try {
      response = await fetchImpl(url, {
        method: 'POST', headers, body: JSON.stringify(body), signal: combined, redirect: 'error',
      })
    } catch (error) {
      combined.throwIfAborted()
      throw new Error(`The provider request could not be completed: ${error instanceof Error ? error.message : String(error)}`)
    }
    const bytes = await readBounded(response, maxResponseBytes)
    const text = decoder.decode(bytes)
    let payload
    try { payload = text === '' ? null : JSON.parse(text) } catch { payload = undefined }
    if (!response.ok) {
      const error = responseError(response.status, payload, text)
      const retryAfter = response.headers.get('retry-after')
      if (retryAfter !== null) error.retryAfter = retryAfter
      throw error
    }
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new Error('The provider returned a non-object or invalid JSON response.')
    }
    combined.throwIfAborted()
    return { value: payload, url, response }
  } catch (error) {
    combined.throwIfAborted()
    throw sanitizeImageError(error, secrets)
  }
}

function cancelBody(body, reason) {
  try { Promise.resolve(body?.cancel(reason)).catch(() => {}) } catch { /* Cleanup must not hide the request error. */ }
}

/** Race custom fetches/readers that do not implement AbortSignal; callbacks remain cooperative. */
function withAbort(operation, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => { cleanup(); reject(signal.reason) }
    const cleanup = () => signal.removeEventListener('abort', abort)
    signal.addEventListener('abort', abort, { once: true })
    Promise.resolve(operation).then(
      value => { cleanup(); resolve(value) },
      error => { cleanup(); reject(error) },
    )
    if (signal.aborted) abort()
  })
}

/** Consume only one chunk at a time; returning false stops and cancels the reader. */
async function consumeImageResponse(response, maxBytes, signal, onChunk) {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) {
    cancelBody(response.body)
    throw new Error(`The provider response exceeds the ${maxBytes}-byte limit.`)
  }
  if (signal.aborted) {
    cancelBody(response.body, signal.reason)
    signal.throwIfAborted()
  }
  if (!response.body?.getReader) {
    const bytes = new Uint8Array(await withAbort(response.arrayBuffer(), signal))
    if (bytes.byteLength > maxBytes) throw new Error(`The provider response exceeds the ${maxBytes}-byte limit.`)
    await onChunk(bytes)
    signal.throwIfAborted()
    return
  }
  const reader = response.body.getReader()
  let complete = false
  let released = false
  let total = 0
  const release = () => {
    if (!released) { reader.releaseLock(); released = true }
  }
  const abort = () => {
    cancelBody(reader, signal.reason)
    release()
  }
  signal.addEventListener('abort', abort, { once: true })
  try {
    for (;;) {
      signal.throwIfAborted()
      const { done, value } = await withAbort(reader.read(), signal)
      if (done) { complete = true; break }
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value)
      total += chunk.byteLength
      if (total > maxBytes) throw new Error(`The provider response exceeds the ${maxBytes}-byte limit.`)
      const proceed = await onChunk(chunk)
      signal.throwIfAborted()
      if (proceed === false) break
    }
  } finally {
    signal.removeEventListener('abort', abort)
    // Stop network reads immediately, but await the active event callback above.
    if (!complete && !released) cancelBody(reader, signal.reason)
    release()
  }
}

async function readImageJson(response, maxBytes, signal) {
  const chunks = []
  let total = 0
  await consumeImageResponse(response, maxBytes, signal, chunk => {
    chunks.push(chunk)
    total += chunk.byteLength
  })
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  const text = new TextDecoder().decode(bytes)
  let payload
  try { payload = text === '' ? null : JSON.parse(text) } catch { payload = undefined }
  return payload
}

function imageError(payload, prefix) {
  const detail = typeof payload?.error?.message === 'string' ? payload.error.message
    : typeof payload?.message === 'string' ? payload.message : ''
  const error = new Error(detail ? `${prefix}: ${detail}` : prefix)
  const code = payload?.error?.code ?? payload?.code
  if (typeof code === 'string') error.code = code
  return error
}

async function readImageEvents(response, maxBytes, signal, onEvent) {
  const decoder = new TextDecoder()
  const events = []
  let line = ''
  let skipLF = false
  let eventType = ''
  let data = []
  let stopped = false

  async function dispatch() {
    const type = eventType
    eventType = ''
    if (data.length === 0) {
      if (/(?:^|\.)error$/u.test(type)) throw imageError({}, 'The provider returned an image stream error')
      return
    }
    const text = data.join('\n')
    data = []
    if (text.trim() === '[DONE]') { stopped = true; return }
    let event
    try { event = JSON.parse(text) } catch { throw new Error('The provider returned invalid JSON in an image stream event.') }
    if (event === null || typeof event !== 'object' || Array.isArray(event)) {
      throw new Error('The provider returned a non-object image stream event.')
    }
    if (typeof event.type !== 'string' && type !== '') event = { ...event, type }
    if (/(?:^|\.)error$/u.test(type) || /(?:^|\.)error$/u.test(event.type ?? '') || event.error != null) {
      throw imageError(event, 'The provider returned an image stream error')
    }
    signal.throwIfAborted()
    if (onEvent) await onEvent(event)
    signal.throwIfAborted()
    if (/(?:^|\.)completed$/u.test(event.type ?? '')) events.push(event)
  }

  async function consumeLine(value) {
    if (value === '') { await dispatch(); return }
    if (value.startsWith(':')) return
    const colon = value.indexOf(':')
    const field = colon < 0 ? value : value.slice(0, colon)
    let content = colon < 0 ? '' : value.slice(colon + 1)
    if (content.startsWith(' ')) content = content.slice(1)
    if (field === 'data') data.push(content)
    else if (field === 'event') eventType = content
  }

  async function consumeText(text) {
    let start = 0
    for (let index = 0; index < text.length; index++) {
      if (skipLF) {
        skipLF = false
        if (text[index] === '\n') { start = index + 1; continue }
      }
      const character = text[index]
      if (character !== '\n' && character !== '\r') continue
      const value = line + text.slice(start, index)
      line = ''
      start = index + 1
      skipLF = character === '\r'
      await consumeLine(value)
      if (stopped) return false
    }
    line += text.slice(start)
    return true
  }

  await consumeImageResponse(response, maxBytes, signal, chunk => consumeText(decoder.decode(chunk, { stream: true })))
  if (!stopped) {
    await consumeText(decoder.decode())
    if (line !== '') { await consumeLine(line); line = '' }
    await dispatch()
  }
  signal.throwIfAborted()
  if (events.length === 0) throw new Error('The provider image stream ended without a completed event.')
  return { events }
}

function sanitizeImageError(error, secrets) {
  const sanitize = value => secrets.reduce((text, secret) => redact(text, secret), value)
  const message = sanitize(error instanceof Error ? error.message : String(error)).slice(0, 1100)
  const result = new Error(message)
  if (error instanceof Error) result.name = error.name
  for (const field of ['status', 'code', 'retryAfter']) {
    if (error?.[field] !== undefined) result[field] = typeof error[field] === 'string' ? sanitize(error[field]) : error[field]
  }
  return result
}

/** One image request: JSON or multipart input, bounded JSON or incremental SSE output. Never retries. */
export async function requestProviderImage({
  provider, credential, path, body, timeoutMs, signal, attribution = {}, fetchImpl = fetch,
  maxResponseBytes = 96 * 1024 * 1024, stream, onEvent,
}) {
  const form = typeof FormData !== 'undefined' && body instanceof FormData
  if (!form && (body === null || typeof body !== 'object' || Array.isArray(body))) {
    throw new Error('The image request body must be a JSON object or FormData.')
  }
  const streaming = stream ?? (form ? body.get('stream') === 'true' : body.stream === true)
  const url = joinProviderUrl(provider.baseURL, path)
  const headers = new Headers(provider.headers ?? {})
  headers.set('accept', streaming ? 'text/event-stream' : 'application/json')
  if (form) headers.delete('content-type')
  else headers.set('content-type', 'application/json')
  for (const [name, value] of Object.entries(attribution)) {
    if (!headers.has(name) && !(form && name.toLowerCase() === 'content-type')) headers.set(name, value)
  }
  if (!headers.has('authorization') && typeof credential?.value === 'string' && credential.value.trim() !== '') {
    headers.set('authorization', `Bearer ${credential.value.trim()}`)
  }
  const secrets = providerSecrets(provider, credential, headers)
  const timeout = AbortSignal.timeout(timeoutMs)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
  combined.throwIfAborted()
  let response
  try {
    try {
      const pending = Promise.resolve(fetchImpl(url, {
        method: 'POST', headers, body: form ? body : JSON.stringify(body), signal: combined, redirect: 'error',
      }))
      // A custom fetch may resolve after cancellation and still own a response body.
      pending.then(value => { if (combined.aborted) cancelBody(value?.body, combined.reason) }, () => {})
      response = await withAbort(pending, combined)
    } catch (error) {
      combined.throwIfAborted()
      throw new Error(`The provider request could not be completed: ${error instanceof Error ? error.message : String(error)}`)
    }
    const jsonResponse = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase().endsWith('json')
    if (!response.ok || !streaming || jsonResponse) {
      const payload = await readImageJson(response, maxResponseBytes, combined)
      if (!response.ok) {
        // Image bodies may contain Base64; never quote an unparsed response in an error.
        const error = imageError(payload, `Provider request failed (HTTP ${response.status})`)
        error.status = response.status
        const retryAfter = response.headers.get('retry-after')
        if (retryAfter !== null) error.retryAfter = retryAfter
        throw error
      }
      if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new Error('The provider returned a non-object or invalid JSON response.')
      }
      if (payload.error != null) throw imageError(payload, 'The provider returned an image error')
      if (streaming) throw new Error('The provider returned JSON instead of an image event stream.')
      combined.throwIfAborted()
      return { value: payload, url, response }
    }
    const value = await readImageEvents(response, maxResponseBytes, combined, onEvent)
    return { value, url, response }
  } catch (error) {
    combined.throwIfAborted()
    throw sanitizeImageError(error, secrets)
  }
}
