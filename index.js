import z from '@deepseek-ai/schemastery'
import { AttachmentStore } from '@deepseek-ai/dsh-attachment'
import { attributionHeaders, resolveImageAttachmentAccess } from '@deepseek-ai/dsh-llm'
import {
  DEFAULT_SEARCH_PATH, DEFAULT_FETCH_PATH, DEFAULT_IMAGE_PATH, DEFAULT_IMAGE_EDIT_PATH, DEFAULT_SEARCH_TIMEOUT_MS, DEFAULT_IMAGE_TIMEOUT_MS,
  normalizeEndpointPath,
} from './endpoint.js'
import { TOOL_IDS, agentOfEvent, enabledToolsOf, normalizeToolConnections, toolEnabledFor } from './routing.js'
import { describeProviders, providerForTool, publicProvider, resolveCredential, listSearchModels } from './providers.js'
import { createSearchToolDefinition, createFetchToolDefinition, executeSearch, executeFetch } from './search.js'
import { createImageToolDefinition, createEditImageToolDefinition, executeImageGeneration, executeImageEdit } from './images.js'

export const name = 'dsh-search-image-bridge'
export const inject = ['llm', 'tools']
export const PROVIDERS_PATH = '/api/dsh-search-image-bridge/providers'

const legacyConnection = z.object({
  provider: z.string().min(1).required(),
  service: z.union([z.const('search'), z.const('image')]).required(),
}).required()
const modelRoute = z.object({
  provider: z.string().min(1).required(),
  model: z.string().min(1).required(),
}).required()
const toolConnection = z.object({
  target: modelRoute,
  tool: z.union(TOOL_IDS.map(tool => z.const(tool))).required(),
}).required()

export const Config = z.object({
  enabledTools: z.union([z.const(null), z.object({
    search: z.boolean().default(true), fetch: z.boolean().default(false),
    image: z.boolean().default(false), edit: z.boolean().default(false),
  })]).default(null).volatile()
    .description('Visible tool outlets. Only web_search is enabled by default; tools also require a connection from the current model.'),
  toolConnections: z.array(toolConnection).default([]).volatile()
    .description('Many-to-many model/tool connections. Each model receives only the tools connected to its exact provider/model route.'),
  // Legacy fields remain readable so an existing row can migrate without failing validation.
  searchEnabled: z.boolean().default(true).volatile().description('Legacy component switch; superseded by enabledTools.'),
  searchConnection: z.union([z.const(null), modelRoute]).default(null).volatile()
    .description('Legacy exact search model, migrated to toolConnections once when present.'),
  imageEnabled: z.boolean().default(false).volatile().description('Legacy component switch; superseded by enabledTools.'),
  connections: z.array(legacyConnection).default([]).volatile()
    .description('Legacy provider routes; provider-only image routes are not assigned a model automatically.'),
  searchPath: z.string().default(DEFAULT_SEARCH_PATH).volatile()
    .description('DeepSeek search path appended to the selected model provider base URL. Default: /v1/tools/search.'),
  fetchPath: z.string().default(DEFAULT_FETCH_PATH).volatile()
    .description('DeepSeek page fetch path appended to the selected model provider base URL. Default: /v1/tools/fetch.'),
  imagePath: z.string().default(DEFAULT_IMAGE_PATH).volatile()
    .description('Images generation path appended to the selected model provider base URL. Default: /v1/images/generations.'),
  imageEditPath: z.string().default(DEFAULT_IMAGE_EDIT_PATH).volatile()
    .description('Images edit path appended to the selected model provider base URL. Default: /v1/images/edits.'),
  searchTimeoutMs: z.number().step(1).min(1000).max(300000).default(DEFAULT_SEARCH_TIMEOUT_MS).volatile()
    .description('Deadline per search or fetch attempt in milliseconds. Default: 60000.'),
  imageTimeoutMs: z.number().step(1).min(1000).max(300000).default(DEFAULT_IMAGE_TIMEOUT_MS).volatile()
    .description('Image generation or edit request deadline in milliseconds. Default: 300000.'),
})

export function readConfig(config) {
  const fields = ['enabledTools', 'toolConnections', 'searchEnabled', 'imageEnabled', 'searchConnection', 'searchPath', 'fetchPath', 'imagePath', 'imageEditPath', 'searchTimeoutMs', 'imageTimeoutMs']
  const values = Object.fromEntries(fields.map(field => [field, config[field].get()]))
  return {
    enabledTools: enabledToolsOf(values),
    toolConnections: normalizeToolConnections(values),
    searchPath: normalizeEndpointPath(values.searchPath, DEFAULT_SEARCH_PATH),
    fetchPath: normalizeEndpointPath(values.fetchPath, DEFAULT_FETCH_PATH),
    imagePath: normalizeEndpointPath(values.imagePath, DEFAULT_IMAGE_PATH),
    imageEditPath: normalizeEndpointPath(values.imageEditPath, DEFAULT_IMAGE_EDIT_PATH),
    searchTimeoutMs: values.searchTimeoutMs,
    imageTimeoutMs: values.imageTimeoutMs,
  }
}

const selectionFor = agent => agent?.session.requestHeader()?.config ?? agent?.model.current()

export function apply(ctx, config) {
  const lifetime = new AbortController()
  const running = new Set()
  const attribution = attributionHeaders()
  const track = operation => {
    running.add(operation)
    return operation.finally(() => running.delete(operation))
  }
  ctx.effect(() => async () => {
    lifetime.abort(new Error('Search and image bridge was unloaded.'))
    await Promise.allSettled([...running])
  })

  const toolWhen = tool => ({ modelSelection }) => toolEnabledFor(readConfig(config), tool, modelSelection)
  async function optionsFor(tool, exec) {
    const values = readConfig(config)
    const provider = providerForTool(ctx, values, tool, selectionFor(exec.agent))
    const credential = await resolveCredential(ctx, provider)
    return {
      provider, credential, config: values, attribution,
      signal: AbortSignal.any([exec.signal, lifetime.signal]),
    }
  }

  const searchDefinition = createSearchToolDefinition((args, exec) => track((async () => {
    return executeSearch(args, await optionsFor('search', exec))
  })()))
  const fetchDefinition = createFetchToolDefinition((args, exec) => track((async () => {
    return executeFetch(args, await optionsFor('fetch', exec))
  })()))
  async function imageOptions(exec, tool) {
    const options = await optionsFor(tool, exec)
    options.attachments = exec.agent?.ctx.get('attachments') ?? ctx.get('attachments')
    options.fileStorageAvailable = typeof options.attachments?.saveFile === 'function'
      && options.attachments.saveFile !== AttachmentStore.prototype.saveFile
    options.fs = exec.agent?.ctx.get('fs') ?? ctx.get('fs')
    options.workingDirectory = exec.agent?.ctx.get('workingDirectory') ?? ctx.get('workingDirectory')
    options.agent = exec.agent
    options.access = attachment => options.attachments && options.fs?.processPathFromHostPath
      ? resolveImageAttachmentAccess(options.attachments, path => options.fs.processPathFromHostPath(path), attachment)
      : undefined
    options.observe = (target, info) => ctx.emit('fs/observed', target, { kind: 'present', version: info.version }, exec)
    return options
  }
  const imageDefinition = createImageToolDefinition((args, exec) => track((async () => {
    return executeImageGeneration(args, await imageOptions(exec, 'image'))
  })()))
  const editImageDefinition = createEditImageToolDefinition((args, exec) => track((async () => {
    return executeImageEdit(args, await imageOptions(exec, 'edit'))
  })()))

  // Agent-scoped registrations shadow the shipped tools without rewriting their
  // configuration. Each step independently checks its exact model connection.
  const agentRegistrations = new Map()
  function uninstallAgent(agent) {
    const registration = agentRegistrations.get(agent)
    if (!registration) return
    agentRegistrations.delete(agent)
    try { registration() } catch { /* The agent scope may already be disposed. */ }
  }
  function installAgent(agent) {
    if (!agent?.ctx?.tools || agentRegistrations.has(agent)) return
    let dispose
    dispose = agent.ctx.effect(() => {
      const unregisterSearch = agent.ctx.tools.register(searchDefinition, { when: toolWhen('search') })
      const unregisterFetch = agent.ctx.tools.register(fetchDefinition, { when: toolWhen('fetch') })
      return () => { unregisterSearch(); unregisterFetch(); agentRegistrations.delete(agent) }
    })
    agentRegistrations.set(agent, dispose)
    ctx.effect(() => () => uninstallAgent(agent))
  }
  ctx.on('agent/created', payload => installAgent(agentOfEvent(payload)))
  ctx.on('agent/disposed', payload => uninstallAgent(agentOfEvent(payload)))
  try {
    for (const entry of ctx.get('agents')?.list?.() ?? []) installAgent(agentOfEvent(entry))
  } catch { /* New agents still receive the scoped registration. */ }

  ctx.effect(() => ctx.tools.register(imageDefinition, { when: toolWhen('image') }))
  ctx.effect(() => ctx.tools.register(editImageDefinition, { when: toolWhen('edit') }))
  ctx.effect(() => () => {
    for (const agent of [...agentRegistrations.keys()]) uninstallAgent(agent)
  })

  ctx.inject(['connection'], scope => {
    scope.effect(() => scope.connection.fetch.register({
      path: PROVIDERS_PATH, methods: ['GET'], requestBody: 'buffered',
      fetch: request => track((async () => {
        const signal = AbortSignal.any([request.signal, lifetime.signal, AbortSignal.timeout(30_000)])
        try {
          const providers = describeProviders(ctx)
          const projected = []
          for (const provider of providers) {
            signal.throwIfAborted()
            projected.push(await publicProvider(ctx, provider))
          }
          const { models, failures } = await listSearchModels(ctx)
          signal.throwIfAborted()
          return Response.json({ providers: projected, models, failures }, { headers: { 'cache-control': 'no-store' } })
        } catch (error) {
          signal.throwIfAborted()
          return Response.json({ error: 'The provider directory could not be loaded. Refresh and try again.' }, { status: 503 })
        }
      })()),
    }))
  })
}
