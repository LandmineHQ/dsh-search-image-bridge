import { connectionFor } from './endpoint.js'
import { TOOL_NAMES, toolEnabledFor } from './routing.js'

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const text = value => typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined

function atPath(value, path) {
  let current = value
  for (const key of path) {
    if (!record(current)) return undefined
    current = current[key]
  }
  return current
}

function stringHeaders(value) {
  if (!record(value)) return {}
  return Object.fromEntries(Object.entries(value).filter(([, item]) => typeof item === 'string'))
}

/** Merge live routes with their settings-backed connection facts. */
export function describeProviders(ctx) {
  const descriptors = new Map()
  try {
    for (const descriptor of ctx.get('settings')?.describe?.() ?? []) descriptors.set(descriptor.ns, descriptor)
  } catch { /* A profile without settings still exposes live routes. */ }
  let directory = []
  let registered = []
  try { directory = ctx.get('llm')?.listConfigurableProviders?.() ?? [] } catch { /* optional */ }
  try { registered = ctx.get('llm')?.listProviders?.() ?? [] } catch { /* optional */ }
  const providers = new Map()
  for (const entry of directory) {
    const id = text(entry?.provider)
    if (!id) continue
    const settingsPath = Array.isArray(entry.settingsPath) ? entry.settingsPath : []
    const descriptor = descriptors.get(entry.settingsNs)
    const stored = settingsPath.length === 0 ? descriptor?.value : atPath(descriptor?.value, settingsPath)
    const profile = record(stored) ? stored : {}
    const environmentBase = Array.isArray(entry.baseURLEnv)
      ? entry.baseURLEnv.map(name => text(process.env[name])).find(Boolean) : undefined
    providers.set(id, {
      id,
      displayName: text(profile.displayName) ?? text(entry.displayName) ?? id,
      baseURL: text(profile.baseURL) ?? text(entry.defaultBaseURL) ?? environmentBase ?? null,
      protocol: text(profile.api) ?? null,
      apiKeyEnv: text(profile.apiKeyEnv) ?? null,
      apiKeyField: text(profile.apiKey) ?? null,
      nativeAuth: record(entry.nativeAuth) ? entry.nativeAuth : null,
      headers: stringHeaders(profile.headers),
      configured: Object.keys(profile).length > 0,
      live: false,
    })
  }
  for (const entry of registered) {
    const id = text(entry?.id)
    if (!id) continue
    const current = providers.get(id)
    if (current) {
      current.live = true
      current.configured = true
      if (text(entry.name)) current.displayName = entry.name
    } else {
      providers.set(id, {
        id, displayName: text(entry.name) ?? id, baseURL: null, protocol: null,
        apiKeyEnv: null, apiKeyField: null, nativeAuth: null, headers: {}, configured: true, live: true,
      })
    }
  }
  return [...providers.values()].filter(provider => provider.configured)
}

/** Resolve the selected route's own credential; no secret crosses the Client. */
export async function resolveCredential(ctx, provider) {
  if (provider.apiKeyField) return { value: provider.apiKeyField, source: 'settings' }
  const references = [provider.apiKeyEnv, ...(Array.isArray(provider.nativeAuth?.env) ? provider.nativeAuth.env : [])].filter(Boolean)
  for (const reference of references) {
    try {
      const resolved = await ctx.get('credentials')?.resolve?.(reference)
      if (text(resolved?.value)) return { value: resolved.value, source: text(resolved.source) ?? 'credentials' }
    } catch { /* Try the provider's next native source. */ }
    if (text(process.env[reference])) return { value: process.env[reference], source: 'env' }
  }
  if (provider.baseURL) {
    try {
      const token = await ctx.get('deepseekAccount')?.resolveToken?.(provider.baseURL)
      if (text(token)) return { value: token, source: 'account' }
    } catch { /* No account credential applies to this route. */ }
  }
  return undefined
}

export function providerForService(ctx, config, service, toolName) {
  const connection = connectionFor(config.connections, service)
  if (!connection) {
    const label = toolName ?? (service === 'search' ? 'web_search' : 'generate_image')
    throw new Error(`No provider is connected to ${label}. Open Plugins → Search & image bridge and save a connection.`)
  }
  const provider = describeProviders(ctx).find(candidate => candidate.id === connection.provider)
  if (!provider) throw new Error(`The connected provider "${connection.provider}" is no longer configured. Reconnect ${service} in the blueprint.`)
  if (!provider.baseURL) throw new Error(`Provider "${provider.displayName}" has no base URL. Configure it under Settings → Models.`)
  return provider
}

export function providerForTool(ctx, config, tool, selection) {
  if (!toolEnabledFor(config, tool, selection)) {
    throw new Error(`The current model is not connected to ${TOOL_NAMES[tool] ?? tool}. Enable the tool and save a connection for this model in the blueprint.`)
  }
  const provider = describeProviders(ctx).find(candidate => candidate.id === selection.provider)
  if (!provider) throw new Error(`The provider "${selection.provider}" for model "${selection.model}" is no longer configured.`)
  if (!provider.live) throw new Error(`The provider route for model "${selection.model}" is not loaded. Reconnect an available model.`)
  if (!provider.baseURL) throw new Error(`Provider "${provider.displayName}" has no base URL. Configure it under Settings → Models.`)
  return provider
}

export function providerForSearchModel(ctx, config) {
  const route = config.searchConnection
  if (typeof route?.provider !== 'string' || route.provider.trim() === '' || typeof route.model !== 'string' || route.model.trim() === '') {
    throw new Error('No model is connected to web_search and web_fetch. Connect a model in the search component and save it.')
  }
  const provider = describeProviders(ctx).find(candidate => candidate.id === route.provider)
  if (!provider) throw new Error(`The provider "${route.provider}" for model "${route.model}" is no longer configured.`)
  if (!provider.live) throw new Error(`The provider route for model "${route.model}" is not loaded. Reconnect an available model.`)
  if (!provider.baseURL) throw new Error(`Provider "${provider.displayName}" has no base URL. Configure it under Settings → Models.`)
  return provider
}

export async function listSearchModels(ctx) {
  const failures = []
  const groups = await Promise.all(describeProviders(ctx).filter(provider => provider.live).map(async provider => {
    try {
      const models = await ctx.get('llm')?.listModels?.(provider.id) ?? []
      return models.map(model => ({
        provider: provider.id, model: model.id, name: model.name ?? model.id, providerName: provider.displayName,
      }))
    } catch {
      failures.push({ provider: provider.id, message: 'Model catalog unavailable' })
      return []
    }
  }))
  const models = [...new Map(groups.flat().map(model => [`${model.provider}\u0000${model.model}`, model])).values()]
  return { models, failures }
}

export async function publicProvider(ctx, provider) {
  const credential = await resolveCredential(ctx, provider)
  return {
    id: provider.id, displayName: provider.displayName, baseURL: provider.baseURL,
    protocol: provider.protocol, live: provider.live,
    credential: { configured: credential !== undefined || Object.keys(provider.headers).some(name => name.toLowerCase() === 'authorization'), source: credential?.source ?? null },
  }
}
