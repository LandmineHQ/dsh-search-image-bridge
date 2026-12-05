import path from 'node:path'

export const DEFAULT_SEARCH_PATH = '/v1/tools/search'
export const DEFAULT_FETCH_PATH = '/v1/tools/fetch'
export const DEFAULT_IMAGE_PATH = '/v1/images/generations'
export const DEFAULT_IMAGE_EDIT_PATH = '/v1/images/edits'
export const DEFAULT_SEARCH_TIMEOUT_MS = 60_000
export const DEFAULT_IMAGE_TIMEOUT_MS = 300_000

/** Accept a path on the configured provider origin, never a second absolute URL. */
export function normalizeEndpointPath(value, fallback) {
  const text = typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback
  if (typeof text !== 'string' || text.trim() === '') throw new Error('The endpoint path must be a non-empty string.')
  if (text.startsWith('//') || /^[a-z][a-z\d+.-]*:/iu.test(text) || /[?#\\\u0000-\u001f\u007f]/u.test(text)) {
    throw new Error('The endpoint must be a URL path without a scheme, network host, query, fragment, backslash, or control character.')
  }
  const segments = text.split('/')
  for (const segment of segments) {
    let decoded
    try { decoded = decodeURIComponent(segment) } catch { throw new Error('The endpoint path contains invalid percent encoding.') }
    if (segment === '..' || decoded === '..') throw new Error('The endpoint path must not contain "..".')
  }
  const normalized = path.posix.normalize(`/${segments.filter(Boolean).join('/')}`)
  if (normalized === '/' || normalized.includes('/../')) throw new Error('The endpoint path must name an API resource.')
  return normalized
}

/**
 * Join a provider base URL and an endpoint path with node:path. Providers may
 * configure either the origin or an origin ending in /v1; collapse only that
 * known duplicated version segment, leaving every other path intact.
 */
export function joinProviderUrl(baseURL, endpointPath) {
  if (typeof baseURL !== 'string' || baseURL.trim() === '') throw new Error('The connected provider has no base URL.')
  const url = new URL(baseURL)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('The provider base URL must use HTTP or HTTPS.')
  if (url.username !== '' || url.password !== '') throw new Error('The provider base URL must not contain user information.')
  if (url.search !== '' || url.hash !== '') throw new Error('The provider base URL must not contain a query or fragment.')
  let suffix = normalizeEndpointPath(endpointPath)
  const basePath = url.pathname.replace(/\/+$/u, '')
  if (/(?:^|\/)v1$/u.test(basePath) && suffix.startsWith('/v1/')) suffix = suffix.slice(3)
  url.pathname = path.posix.join(basePath || '/', suffix)
  return url.toString()
}

/** One provider may feed both services, but a service may have only one route. */
export function connectionFor(connections, service) {
  const matches = (Array.isArray(connections) ? connections : [])
    .filter(connection => connection?.service === service && typeof connection.provider === 'string' && connection.provider.trim() !== '')
  if (matches.length === 0) return undefined
  if (matches.length !== 1 || new Set(matches.map(connection => connection.provider)).size !== 1) {
    throw new Error(`The ${service} outlet has ambiguous provider connections. Reconnect it in the blueprint.`)
  }
  return { provider: matches[0].provider, service }
}
