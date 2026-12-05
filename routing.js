export const TOOL_IDS = ['search', 'fetch', 'image', 'edit']
export const TOOL_NAMES = Object.freeze({ search: 'web_search', fetch: 'web_fetch', image: 'generate_image', edit: 'edit_image' })
export const DEFAULT_ENABLED_TOOLS = Object.freeze({ search: true, fetch: false, image: false, edit: false })

/**
 * Lifecycle events deliver a payload wrapper (`{ agent, source, signal }`) while
 * `agents.list()` returns bare Agent objects; accept either shape.
 */
export const agentOfEvent = payload => payload?.agent ?? payload

export const routeKey = route => JSON.stringify([route?.provider, route?.model])
export const validRoute = route => typeof route?.provider === 'string' && route.provider.trim() !== ''
  && typeof route?.model === 'string' && route.model.trim() !== ''

export function normalizeToolConnections(values) {
  const connections = []
  const seen = new Set()
  const add = (target, tool) => {
    if (!validRoute(target) || !TOOL_IDS.includes(tool)) return
    const key = `${routeKey(target)}:${tool}`
    if (seen.has(key)) return
    seen.add(key)
    connections.push({ target: { provider: target.provider.trim(), model: target.model.trim() }, tool })
  }
  for (const connection of Array.isArray(values.toolConnections) ? values.toolConnections : []) add(connection?.target, connection?.tool)
  // Migrate only the exact model saved by the previous search UI. The former
  // provider-only image route has no model identity and is intentionally not guessed.
  if (connections.length === 0 && values.searchConnection) add(values.searchConnection, 'search')
  return connections
}

export function enabledToolsOf(values) {
  const declared = values.enabledTools ?? {
    ...typeof values.searchEnabled === 'boolean' ? { search: values.searchEnabled } : {},
    ...typeof values.imageEnabled === 'boolean' ? { image: values.imageEnabled, edit: values.imageEnabled } : {},
  }
  return Object.fromEntries(TOOL_IDS.map(tool => [tool,
    typeof declared[tool] === 'boolean' ? declared[tool] : DEFAULT_ENABLED_TOOLS[tool],
  ]))
}

/** A tool is admitted only for a currently selected model explicitly connected to it. */
export function toolEnabledFor(config, tool, selection) {
  if (!TOOL_IDS.includes(tool) || config.enabledTools?.[tool] !== true || !validRoute(selection)) return false
  return config.toolConnections.some(connection => connection.tool === tool && routeKey(connection.target) === routeKey(selection))
}
