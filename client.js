/*
 * Search & image bridge configuration UI.
 *
 * The blueprint interaction and revision-fenced form pattern are adapted from
 * dsh-image-bridge, Copyright (c) 2026 LandmineHQ, under the MIT License:
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-search-image-bridge',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const ENTRY_ID = 'dsh-search-image-bridge'
    const PACKAGE_NAME = '@local/dsh-search-image-bridge'
    const NS = 'settings.dshSearchImageBridge'
    const PROVIDERS_ROUTE = 'api/dsh-search-image-bridge/providers'
    const OUTLETS = [
      { kind: 'search', pathField: 'searchPath', tool: 'web_search', label: 'search' },
      { kind: 'fetch', pathField: 'fetchPath', tool: 'web_fetch', label: 'fetch' },
      { kind: 'image', pathField: 'imagePath', tool: 'generate_image', label: 'imageGeneration' },
      { kind: 'edit', pathField: 'imageEditPath', tool: 'edit_image', label: 'imageEdit' },
    ]
    const PATH_FIELDS = OUTLETS.map(outlet => outlet.pathField)
    const outletForKind = kind => OUTLETS.find(outlet => outlet.kind === kind)
    const isOutletKind = kind => outletForKind(kind) !== undefined
    const outletLabel = (t, kind) => t(outletForKind(kind)?.label ?? kind)
    const DEFAULTS = {
      searchPath: '/v1/tools/search',
      fetchPath: '/v1/tools/fetch',
      imagePath: '/v1/images/generations',
      imageEditPath: '/v1/images/edits',
      searchTimeoutMs: 60000,
      imageTimeoutMs: 300000,
    }

    const en = {
      unavailable: 'The Search & image bridge configuration is unavailable. Enable its plugin row, then retry.',
      loadingSettings: 'Loading the current configuration…',
      readOnly: 'This configuration is read-only.',
      directory: 'Providers and models',
      directoryHint: 'Configured providers and their models are shown here. Route status does not indicate network connectivity.',
      refresh: 'Refresh providers and models',
      retry: 'Retry',
      loadingProviders: 'Reading providers and models…',
      providersFailed: 'The provider and model directory could not be read. The current draft has been kept.',
      hostDisabled: 'The plugin row is off, so its directory route is unavailable. Enable the row and retry.',
      catalogHttp: 'The directory request returned HTTP {status}.',
      catalogInvalid: 'The directory response has an unexpected format.',
      catalogNetwork: 'Check the connection and retry.',
      partialFailures: 'Some providers or models could not be read. Saved selections are retained; unlisted entries may be unverified.',
      noModels: 'No models are available. Add or enable a model under Settings → Models, then refresh providers and models.',
      missingModel: 'Saved model is not in the current directory',
      unverifiedModel: 'This provider\'s model directory is temporarily unavailable; the saved model is unverified.',
      credentialReady: 'Credential configured',
      credentialMissing: 'Credential not configured',
      credentialSource: 'Source: {source}',
      models: 'Models',
      tools: 'Enabled tools',
      toolsHint: 'Only web_search is enabled by default. Hiding a tool keeps its connections and paths. After saving, models without a connection to a tool do not receive that tool.',
      hiddenInvalidPaths: 'Hidden tools contain invalid paths: {fields}. Restore their defaults before saving, or enable the tools to correct them.',
      restoreHiddenPaths: 'Restore default paths',
      noTools: 'No tools are enabled. Enable at least one tool above to show its outlet.',
      search: 'Web search',
      fetch: 'Web fetch',
      imageGeneration: 'Image generation',
      imageEdit: 'Image editing',
      instructions: 'Connect any model to any enabled tool. A model may use several tools, and a tool may have several models. New connections never replace existing ones.',
      keyboardHint: 'Drag between ports, or select two ports with a click, Enter, or Space. Escape cancels. Narrow screens can scroll horizontally.',
      baseUrl: 'Model provider base URL',
      multipleProviders: 'Multiple model providers ({count})',
      invalidBaseSummary: '{count} connected model provider base URLs are invalid.',
      noBaseUrl: 'Not connected',
      customPath: 'Custom request path',
      defaultPath: 'Default path: {path}',
      invalidPath: 'Enter a non-empty URL path. Absolute URLs, network paths, ?, #, backslashes, control characters, and .. segments are not allowed.',
      invalidBase: 'The connected model provider has an invalid base URL.',
      pendingConnection: 'Not connected. Models without a connection to this tool do not receive it. You can still edit and save the path.',
      pendingUrl: 'Not connected · {path}',
      multiplePending: '{count} connected models · {path}',
      connectionCount: '{count} connections',
      modelPort: 'Connect model {model} to an enabled tool',
      servicePort: 'Connect a model to {service}',
      leftPortTitle: 'Drag to a tool port, or select this model first',
      servicePortTitle: 'Drop a model here, or select this tool first',
      pendingModel: 'Model {model} selected. Choose an enabled tool, or press Escape.',
      pendingService: '{service} selected. Choose a model port, or press Escape.',
      disconnect: 'Disconnect',
      disconnectConnection: 'Disconnect {model} from {service}',
      defaultsTitle: 'Request parameters and API defaults',
      defaultSearch: "web_search · query · count=10 · need_content=false · localization='' · ori_question=null · {path} · {timeout} ms",
      defaultFetch: 'web_fetch · url · {path} · {timeout} ms',
      defaultImage: 'generate_image · specify model explicitly · omitted optional fields use OpenAI defaults · streaming supported · {path} · {timeout} ms',
      defaultImageEdit: 'edit_image · multipart requires model; JSON uses the API default when omitted · files or image references · streaming supported · {path} · {timeout} ms',
      searchTimeout: 'Search and fetch timeout per attempt (ms)',
      imageTimeout: 'Generation and editing timeout (ms)',
      timeoutHint: 'A whole number from 1,000 to 300,000 milliseconds.',
      invalidTimeout: 'Enter a whole number from 1,000 to 300,000 milliseconds.',
      save: 'Save',
      saving: 'Saving…',
      awaitingSave: 'Changes were accepted. Waiting for the updated configuration…',
      saved: 'Configuration saved.',
      savedRoutes: 'web_search: {search}; web_fetch: {fetch}; generate_image: {image}; edit_image: {edit}.',
      routeCount: '{count} connected',
      routeMissing: 'not connected',
      routeDisabled: 'disabled',
      unsaved: 'Unsaved changes',
      saveHint: 'Tool switches, connections, paths, and timeouts take effect and persist only when you click Save.',
      saveFailed: 'The configuration was not accepted. Your draft is kept; review it and retry.',
      conflict: 'The saved configuration changed while you were editing. Your draft is kept. Reload the saved values, or rebase your draft onto the current revision, review it, and save again.',
      reloadSaved: 'Reload saved values',
      keepDraft: 'Keep my draft',
      discard: 'Discard changes',
    }

    const zh = {
      unavailable: '搜索与生图桥接配置不可用。请启用对应插件行后重试。',
      loadingSettings: '正在读取当前配置…',
      readOnly: '此配置为只读。',
      directory: '提供方与模型',
      directoryHint: '此处列出已配置的 provider 及其模型；路由状态不表示网络连通性。',
      refresh: '刷新提供方与模型',
      retry: '重试',
      loadingProviders: '正在读取提供方与模型…',
      providersFailed: '提供方与模型目录读取失败，当前草稿已保留。',
      hostDisabled: '插件行已关闭，因此目录路由不可用。请启用该行后重试。',
      catalogHttp: '目录请求返回 HTTP {status}。',
      catalogInvalid: '目录响应格式不符合预期。',
      catalogNetwork: '请检查连接后重试。',
      partialFailures: '部分提供方或模型读取失败，已保存的选择仍会保留；未列出的项目可能尚未验证。',
      noModels: '暂无可用模型。请先在「设置 → 模型」中添加或启用模型，再刷新提供方与模型。',
      missingModel: '已保存的模型不在当前目录中',
      unverifiedModel: '此 provider 的模型目录暂不可用，已保存的模型尚未验证',
      credentialReady: '密钥已配置',
      credentialMissing: '密钥未配置',
      credentialSource: '来源：{source}',
      models: '模型',
      tools: '启用工具',
      toolsHint: '默认仅启用 web_search。隐藏工具不会删除其连线和路径。保存后，未连接某工具的模型不会获得该工具。',
      hiddenInvalidPaths: '隐藏工具包含无效路径：{fields}。请恢复默认路径后再保存，或启用工具后修正。',
      restoreHiddenPaths: '恢复默认路径',
      noTools: '尚未启用工具。请在上方至少启用一个工具以显示出口。',
      search: '网络搜索',
      fetch: '网页抓取',
      imageGeneration: '图片生成',
      imageEdit: '图片编辑',
      instructions: '可将任意模型连接到任意已启用工具。一个模型可连接多个工具，一个工具也可连接多个模型；新增连线不会替换已有连线。',
      keyboardHint: '可拖线，也可通过点击、Enter 或空格依次选择两端端口；Escape 取消。窄屏可横向滚动。',
      baseUrl: '模型所属 provider 的 baseURL',
      multipleProviders: '多个模型 provider（{count} 个）',
      invalidBaseSummary: '{count} 个已连接模型所属 provider 的 baseURL 无效。',
      noBaseUrl: '尚未连接',
      customPath: '自定义请求路径',
      defaultPath: '默认路径：{path}',
      invalidPath: '请输入非空 URL 路径；不允许完整绝对 URL、网络路径、?、#、反斜杠、控制字符及 .. 路径段。',
      invalidBase: '所连模型所属 provider 的 baseURL 无效。',
      pendingConnection: '尚未连接。未连接此工具的模型不会获得该工具；仍可编辑并保存路径。',
      pendingUrl: '尚未连接 · {path}',
      multiplePending: '已连接 {count} 个模型 · {path}',
      connectionCount: '{count} 条连线',
      modelPort: '将模型 {model} 连接到已启用工具',
      servicePort: '将模型连接到{service}',
      leftPortTitle: '拖到工具端口，或先选择此模型',
      servicePortTitle: '将模型拖放到此处，或先选择此工具',
      pendingModel: '已选择模型 {model}。请选择已启用工具，或按 Escape 取消。',
      pendingService: '已选择{service}。请选择模型端口，或按 Escape 取消。',
      disconnect: '断开',
      disconnectConnection: '断开模型 {model} 与{service}的连线',
      defaultsTitle: '请求参数与 API 默认行为',
      defaultSearch: "web_search · query · count=10 · need_content=false · localization='' · ori_question=null · {path} · {timeout} ms",
      defaultFetch: 'web_fetch · url · {path} · {timeout} ms',
      defaultImage: 'generate_image · 调用时显式指定 model · 可选字段省略时使用 OpenAI 默认值 · 支持 stream · {path} · {timeout} ms',
      defaultImageEdit: 'edit_image · multipart 必须指定 model；JSON 可省略并使用 API 默认值 · 支持文件与图片引用 · 支持 stream · {path} · {timeout} ms',
      searchTimeout: '搜索与抓取单次尝试超时（毫秒）',
      imageTimeout: '生成与编辑超时（毫秒）',
      timeoutHint: '可填写 1,000 至 300,000 之间的整数毫秒数。',
      invalidTimeout: '请输入 1,000 至 300,000 之间的整数毫秒数。',
      save: '保存',
      saving: '保存中…',
      awaitingSave: '更改已被接受，正在等待读取更新后的配置…',
      saved: '配置已保存。',
      savedRoutes: 'web_search：{search}；web_fetch：{fetch}；generate_image：{image}；edit_image：{edit}。',
      routeCount: '已连接 {count} 个模型',
      routeMissing: '未连接',
      routeDisabled: '已停用',
      unsaved: '有未保存的更改',
      saveHint: '工具开关、连线、路径与超时只有在点击「保存」后才会生效并持久化。',
      saveFailed: '配置未被接受，草稿已保留，请检查后重试。',
      conflict: '编辑期间已保存的配置发生了变化，草稿已保留。可以载入已保存的值，或将草稿重定基到当前 revision，检查后再次保存。',
      reloadSaved: '载入已保存的值',
      keepDraft: '保留我的草稿',
      discard: '放弃更改',
    }

    const color = {
      primary: 'var(--dsw-alias-label-primary)',
      secondary: 'var(--dsw-alias-label-secondary)',
      border: 'var(--dsw-alias-border-l1)',
      borderStrong: 'var(--dsw-alias-border-l2)',
      brand: 'var(--dsw-alias-brand-primary)',
      error: 'var(--dsw-alias-state-error-primary)',
      success: 'var(--dsw-alias-state-success-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
    }
    const hintStyle = {
      margin: '4px 0 0', color: color.secondary, fontSize: '12px', lineHeight: 1.6,
      overflowWrap: 'anywhere',
    }
    const titleStyle = {
      margin: 0, color: color.primary, fontSize: '13px', lineHeight: 1.5, fontWeight: 600,
    }
    const boxStyle = {
      minWidth: 0, boxSizing: 'border-box', padding: '10px 12px',
      border: `1px solid ${color.border}`, borderRadius: '8px',
      background: 'var(--dsw-alias-bg-layer-1)',
    }
    const actionsStyle = {
      display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px',
    }
    const buttonStyle = (primary, disabled) => ({
      padding: '6px 12px', borderRadius: '6px', fontFamily: 'inherit',
      fontSize: '13px', lineHeight: 1.5,
      border: primary ? `1px solid ${color.brand}` : `1px solid ${color.borderStrong}`,
      background: primary ? color.brand : 'var(--dsw-alias-bg-layer-2)',
      color: primary ? 'var(--dsw-alias-bg-base)' : color.primary,
      cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : 1,
    })
    const inputStyle = (disabled, readOnly, invalid) => ({
      boxSizing: 'border-box', width: '100%', minWidth: 0, padding: '7px 9px',
      border: `1px solid ${invalid ? color.error : color.border}`,
      borderRadius: '6px',
      background: disabled || readOnly ? 'var(--dsw-alias-bg-layer-1)' : 'var(--dsw-alias-bg-layer-2)',
      color: disabled || readOnly ? color.secondary : color.primary,
      fontFamily: 'inherit', fontSize: '13px', lineHeight: 1.5,
      opacity: disabled ? 0.65 : 1,
    })
    const badgeStyle = active => ({
      display: 'inline-flex', alignItems: 'center', width: 'fit-content',
      padding: '1px 6px', borderRadius: '4px', fontSize: '11px', lineHeight: 1.5,
      color: active ? color.success : color.secondary,
      border: `1px solid ${active ? color.success : color.border}`,
    })

    function format(t, key, values) {
      return t(key).replace(/\{(\w+)\}/g, (match, name) => (
        Object.hasOwn(values, name) ? String(values[name]) : match
      ))
    }

    function normalizePath(value) {
      const segments = value.trim().split('/').filter(segment => segment.length > 0 && segment !== '.')
      return `/${segments.join('/')}`
    }

    function validPath(value) {
      if (typeof value !== 'string') return false
      const path = value.trim()
      if (path.length === 0 || path.startsWith('//') || normalizePath(path) === '/') return false
      if (/^[a-z][a-z\d+.-]*:/i.test(path) || /[?#\\\u0000-\u001f\u007f]/.test(path)) return false
      for (const segment of path.split('/')) {
        if (segment === '..') return false
        try {
          if (decodeURIComponent(segment) === '..') return false
        } catch {
          return false
        }
      }
      return true
    }

    function validTimeout(value) {
      if (!/^\d+$/.test(value)) return false
      const timeout = Number(value)
      return Number.isSafeInteger(timeout) && timeout >= 1000 && timeout <= 300000
    }

    function modelKey(value) {
      return JSON.stringify([value.provider, value.model])
    }

    function targetOf(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
      if (typeof value.provider !== 'string' || value.provider.trim() === ''
        || typeof value.model !== 'string' || value.model.trim() === '') return null
      return { provider: value.provider.trim(), model: value.model.trim() }
    }

    function connectionOf(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value) || !isOutletKind(value.tool)) return null
      const target = targetOf(value.target)
      return target ? { target, tool: value.tool } : null
    }

    function connectionKey(value) {
      return JSON.stringify([value.tool, value.target.provider, value.target.model])
    }

    function sortConnections(connections) {
      return connections.sort((a, b) => {
        const toolOrder = OUTLETS.findIndex(outlet => outlet.kind === a.tool) - OUTLETS.findIndex(outlet => outlet.kind === b.tool)
        return toolOrder || modelKey(a.target).localeCompare(modelKey(b.target))
      })
    }

    function enabledToolsOf(config) {
      const enabled = { search: true, fetch: false, image: false, edit: false }
      if (config.enabledTools !== null && typeof config.enabledTools === 'object' && !Array.isArray(config.enabledTools)) {
        for (const outlet of OUTLETS) {
          if (typeof config.enabledTools[outlet.kind] === 'boolean') enabled[outlet.kind] = config.enabledTools[outlet.kind]
        }
      } else {
        // Read legacy switches only when the new map is absent. Existing image
        // users retain both image tools; provider-only legacy routes are ignored.
        if (typeof config.searchEnabled === 'boolean') enabled.search = config.searchEnabled
        if (typeof config.imageEnabled === 'boolean') {
          enabled.image = config.imageEnabled
          enabled.edit = config.imageEnabled
        }
      }
      return enabled
    }

    function configOf(value) {
      const config = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
      const candidates = Array.isArray(config.toolConnections) ? config.toolConnections : []
      const connections = []
      const seen = new Set()
      for (const candidate of candidates) {
        const connection = connectionOf(candidate)
        if (!connection || seen.has(connectionKey(connection))) continue
        seen.add(connectionKey(connection))
        connections.push(connection)
      }
      // Migrate only the old exact-model search route. A legacy provider-only
      // image route has no model identity and is deliberately not guessed.
      if (candidates.length === 0) {
        const legacy = targetOf(config.searchConnection)
        if (legacy) connections.push({ target: legacy, tool: 'search' })
      }
      return {
        enabledTools: enabledToolsOf(config),
        toolConnections: sortConnections(connections),
        searchPath: validPath(config.searchPath) ? normalizePath(config.searchPath) : DEFAULTS.searchPath,
        fetchPath: validPath(config.fetchPath) ? normalizePath(config.fetchPath) : DEFAULTS.fetchPath,
        imagePath: validPath(config.imagePath) ? normalizePath(config.imagePath) : DEFAULTS.imagePath,
        imageEditPath: validPath(config.imageEditPath) ? normalizePath(config.imageEditPath) : DEFAULTS.imageEditPath,
        searchTimeoutMs: Number.isSafeInteger(config.searchTimeoutMs)
          && config.searchTimeoutMs >= 1000 && config.searchTimeoutMs <= 300000
          ? config.searchTimeoutMs : DEFAULTS.searchTimeoutMs,
        imageTimeoutMs: Number.isSafeInteger(config.imageTimeoutMs)
          && config.imageTimeoutMs >= 1000 && config.imageTimeoutMs <= 300000
          ? config.imageTimeoutMs : DEFAULTS.imageTimeoutMs,
      }
    }

    function draftOf(config) {
      return {
        enabledTools: { ...config.enabledTools },
        toolConnections: config.toolConnections.map(connection => ({ target: { ...connection.target }, tool: connection.tool })),
        searchPath: config.searchPath,
        fetchPath: config.fetchPath,
        imagePath: config.imagePath,
        imageEditPath: config.imageEditPath,
        searchTimeoutMs: String(config.searchTimeoutMs),
        imageTimeoutMs: String(config.imageTimeoutMs),
      }
    }

    function editorOf(config, revision) {
      return { base: config, revision, draft: draftOf(config) }
    }

    function isDirty(editor) {
      return JSON.stringify(editor.draft) !== JSON.stringify(draftOf(editor.base))
    }

    function endpointOf(baseURL, customPath) {
      if (!validPath(customPath)) return { kind: 'path', url: null }
      let parsed
      try {
        parsed = new URL(baseURL)
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('invalid-base')
        if (parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '') {
          throw new Error('invalid-base')
        }
      } catch {
        return { kind: 'base', url: null }
      }
      const basePath = parsed.pathname.replace(/\/+$/, '')
      const hasVersionedSuffix = /^\/*v1\/+/.test(customPath.trim())
      let suffix = normalizePath(customPath)
      if (basePath.endsWith('/v1') && hasVersionedSuffix) suffix = suffix.slice(3)
      parsed.pathname = normalizePath(`${basePath}/${suffix}`)
      return { kind: 'ready', url: parsed.toString() }
    }

    function readProviderDirectory(payload) {
      if (payload === null || typeof payload !== 'object'
        || !Array.isArray(payload.providers) || !Array.isArray(payload.models) || !Array.isArray(payload.failures)) {
        throw new Error('provider-format')
      }
      const providers = new Map()
      for (const row of payload.providers) {
        if (row === null || typeof row !== 'object' || typeof row.id !== 'string' || row.id.trim() === '') {
          throw new Error('provider-format')
        }
        if (typeof row.baseURL !== 'string' && row.baseURL !== null) throw new Error('provider-format')
        const id = row.id.trim()
        providers.set(id, {
          id,
          displayName: typeof row.displayName === 'string' && row.displayName !== '' ? row.displayName : id,
          baseURL: row.baseURL ?? '',
          protocol: typeof row.protocol === 'string' ? row.protocol : '',
          live: row.live === true,
          credential: {
            configured: row.credential?.configured === true,
            source: typeof row.credential?.source === 'string' ? row.credential.source : null,
          },
        })
      }
      const models = new Map()
      for (const row of payload.models) {
        if (row === null || typeof row !== 'object'
          || typeof row.provider !== 'string' || row.provider.trim() === ''
          || typeof row.model !== 'string' || row.model.trim() === '') throw new Error('provider-format')
        const model = {
          provider: row.provider.trim(), model: row.model.trim(),
          name: typeof row.name === 'string' && row.name !== '' ? row.name : row.model.trim(),
          providerName: typeof row.providerName === 'string' && row.providerName !== '' ? row.providerName : row.provider.trim(),
        }
        models.set(modelKey(model), model)
      }
      const failures = payload.failures.map((failure, index) => {
        if (typeof failure === 'string') return { id: `failure-${index}`, provider: null, message: failure }
        if (failure === null || typeof failure !== 'object') throw new Error('provider-format')
        return {
          id: `${failure.provider ?? 'provider'}-${index}`,
          provider: typeof failure.provider === 'string' ? failure.provider : null,
          message: typeof failure.message === 'string' ? failure.message : 'Unknown directory failure',
        }
      })
      return { providers: [...providers.values()], models: [...models.values()], failures }
    }

    function useProviderDirectory(active) {
      const [generation, setGeneration] = React.useState(0)
      const [directory, setDirectory] = React.useState({ status: 'idle', items: [], models: [], failures: [], error: null })
      React.useEffect(() => {
        if (!active) return undefined
        const controller = new AbortController()
        let current = true
        setDirectory(previous => ({ ...previous, status: 'loading', error: null }))
        const load = async () => {
          try {
            const response = await fetch(new URL(PROVIDERS_ROUTE, document.baseURI), {
              method: 'GET', credentials: 'same-origin', headers: { accept: 'application/json' },
              signal: controller.signal,
            })
            if (response.status === 404) {
              if (current) setDirectory({ status: 'disabled', items: [], models: [], failures: [], error: { kind: 'http', status: 404 } })
              return
            }
            if (!response.ok) {
              if (current) setDirectory(previous => ({
                ...previous, status: 'error', error: { kind: 'http', status: response.status },
              }))
              return
            }
            let data
            try {
              data = readProviderDirectory(await response.json())
            } catch {
              if (current) setDirectory(previous => ({ ...previous, status: 'error', error: { kind: 'format' } }))
              return
            }
            if (current) setDirectory({
              status: 'ready', items: data.providers, models: data.models, failures: data.failures, error: null,
            })
          } catch {
            if (current && !controller.signal.aborted) {
              setDirectory(previous => ({ ...previous, status: 'error', error: { kind: 'network' } }))
            }
          }
        }
        void load()
        return () => {
          current = false
          controller.abort()
        }
      }, [active, generation])
      return {
        ...directory,
        refresh: () => setGeneration(value => value + 1),
      }
    }

    function curve(from, to) {
      const bend = Math.max(48, Math.abs(to.x - from.x) * 0.45)
      const direction = to.x >= from.x ? 1 : -1
      return `M ${from.x} ${from.y} C ${from.x + bend * direction} ${from.y}, ${to.x - bend * direction} ${to.y}, ${to.x} ${to.y}`
    }

    function samePoint(a, b) {
      return a === b || (a && b && Math.abs(a.x - b.x) < 0.1 && Math.abs(a.y - b.y) < 0.1)
    }

    function sameGeometry(a, b) {
      if (a.size !== b.size) return false
      for (const [key, point] of a) if (!samePoint(point, b.get(key))) return false
      return true
    }

    function Blueprint({ draft, directory, disabled, change, t }) {
      const stageRef = React.useRef(null)
      const scrollRef = React.useRef(null)
      const portRefs = React.useRef(new Map())
      const dragRef = React.useRef(null)
      const pendingRef = React.useRef(null)
      const clickSuppressRef = React.useRef(false)
      const connectRef = React.useRef(null)
      const [geometry, setGeometry] = React.useState(() => new Map())
      const [drag, setDrag] = React.useState(null)
      const [pending, setPending] = React.useState(null)
      const blueprintId = React.useId()

      const providerMap = new Map(directory.items.map(provider => [provider.id, provider]))
      const modelMap = new Map(directory.models.map(model => [modelKey(model), model]))
      for (const connection of draft.toolConnections) {
        const key = modelKey(connection.target)
        if (modelMap.has(key)) continue
        const unverified = directory.failures.some(failure => failure.provider === connection.target.provider)
        modelMap.set(key, {
          ...connection.target,
          name: connection.target.model,
          providerName: connection.target.provider,
          missing: !unverified,
          unverified,
        })
      }
      const models = [...modelMap.values()]
      const outlets = OUTLETS.filter(outlet => draft.enabledTools[outlet.kind])
      const modelSignature = models.map(modelKey).join('\u0000')
      const outletSignature = outlets.map(outlet => outlet.kind).join('\u0000')
      pendingRef.current = pending

      const setPortRef = React.useCallback((key, element) => {
        if (element) portRefs.current.set(key, element)
        else portRefs.current.delete(key)
      }, [])

      const measure = React.useCallback(() => {
        const stage = stageRef.current
        if (!stage) return
        const bounds = stage.getBoundingClientRect()
        const next = new Map()
        for (const [key, element] of portRefs.current) {
          if (!element?.isConnected) continue
          const rect = element.getBoundingClientRect()
          next.set(key, {
            x: rect.left - bounds.left + rect.width / 2,
            y: rect.top - bounds.top + rect.height / 2,
          })
        }
        setGeometry(previous => sameGeometry(previous, next) ? previous : next)
      }, [])

      React.useLayoutEffect(() => {
        const stage = stageRef.current
        const scroll = scrollRef.current
        if (!stage || !scroll) return undefined
        let frame = 0
        const schedule = () => {
          cancelAnimationFrame(frame)
          frame = requestAnimationFrame(measure)
        }
        const observer = new ResizeObserver(schedule)
        observer.observe(stage)
        observer.observe(scroll)
        for (const element of stage.querySelectorAll('[data-dsh-search-image-node]')) observer.observe(element)
        scroll.addEventListener('scroll', schedule, { passive: true })
        window.addEventListener('resize', schedule)
        schedule()
        return () => {
          cancelAnimationFrame(frame)
          observer.disconnect()
          scroll.removeEventListener('scroll', schedule)
          window.removeEventListener('resize', schedule)
        }
      }, [measure, modelSignature, outletSignature])

      const connect = React.useCallback((source, kind) => {
        if (disabled || !isOutletKind(kind) || !draft.enabledTools[kind]) return
        const model = modelMap.get(source)
        if (!model || model.missing || model.unverified) return
        const connection = { target: { provider: model.provider, model: model.model }, tool: kind }
        change(current => {
          if (current.toolConnections.some(item => connectionKey(item) === connectionKey(connection))) return current
          return { ...current, toolConnections: sortConnections([...current.toolConnections, connection]) }
        })
        setPending(null)
      }, [disabled, change, modelSignature, outletSignature, draft.enabledTools])
      connectRef.current = connect

      const releaseCapture = current => {
        const element = current?.captureElement
        if (!element || typeof element.hasPointerCapture !== 'function') return
        try {
          if (element.hasPointerCapture(current.pointerId)) element.releasePointerCapture(current.pointerId)
        } catch {
          // The browser may already have released capture during pointerup/cancel.
        }
      }

      const clearInteraction = React.useCallback(() => {
        releaseCapture(dragRef.current)
        dragRef.current = null
        // Only a completed drag suppresses its synthetic click.
        clickSuppressRef.current = false
        setDrag(null)
        setPending(null)
      }, [])

      React.useEffect(() => {
        clearInteraction()
      }, [clearInteraction, outletSignature, modelSignature])

      React.useEffect(() => {
        if (!drag) return undefined
        const move = event => {
          const current = dragRef.current
          if (!current || event.pointerId !== current.pointerId) return
          const moved = current.moved || Math.hypot(event.clientX - current.startX, event.clientY - current.startY) > 5
          if (moved && !current.moved) setPending(null)
          if (moved) {
            const scroll = scrollRef.current
            const bounds = scroll?.getBoundingClientRect()
            if (scroll && bounds) {
              const edge = 36
              const delta = event.clientX < bounds.left + edge ? -18
                : event.clientX > bounds.right - edge ? 18 : 0
              if (delta !== 0) scroll.scrollLeft += delta
            }
          }
          dragRef.current = { ...current, x: event.clientX, y: event.clientY, moved }
          setDrag({ ...dragRef.current })
        }
        const up = event => {
          const current = dragRef.current
          if (!current || event.pointerId !== current.pointerId) return
          const moved = current.moved || Math.hypot(event.clientX - current.startX, event.clientY - current.startY) > 5
          if (moved) {
            clickSuppressRef.current = true
            setPending(null)
            const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-dsh-search-image-port]')
            if (target && stageRef.current?.contains(target)) {
              const kind = target.dataset.dshSearchImagePort
              if (current.kind === 'model' && isOutletKind(kind)) {
                connectRef.current(current.id, kind)
              } else if (isOutletKind(current.kind) && kind === 'model') {
                connectRef.current(target.dataset.endpointId, current.kind)
              }
            }
          }
          releaseCapture(current)
          dragRef.current = null
          setDrag(null)
        }
        const cancel = event => {
          const current = dragRef.current
          if (!current || event.pointerId !== current.pointerId) return
          releaseCapture(current)
          clearInteraction()
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', cancel)
        return () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          window.removeEventListener('pointercancel', cancel)
          releaseCapture(dragRef.current)
        }
      }, [drag !== null, clearInteraction])

      React.useEffect(() => {
        const keydown = event => {
          if (event.key !== 'Escape' || (!dragRef.current && !pendingRef.current)) return
          event.preventDefault()
          clearInteraction()
        }
        const blur = () => clearInteraction()
        window.addEventListener('keydown', keydown)
        window.addEventListener('blur', blur)
        return () => {
          window.removeEventListener('keydown', keydown)
          window.removeEventListener('blur', blur)
        }
      }, [clearInteraction])

      const startDrag = (event, endpoint) => {
        if (disabled || endpoint.disabled || event.button !== 0) return
        clickSuppressRef.current = false
        const current = {
          ...endpoint, pointerId: event.pointerId, captureElement: event.currentTarget,
          x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false,
        }
        dragRef.current = current
        setDrag(current)
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // Window listeners still provide a complete drag when capture is unavailable.
        }
      }

      const choosePort = endpoint => {
        if (disabled || endpoint.disabled) return
        const current = pending
        if (!current) {
          setPending(endpoint)
          return
        }
        if (current.kind === endpoint.kind) {
          if (current.kind === 'model' && current.id !== endpoint.id) setPending(endpoint)
          else setPending(null)
          return
        }
        if (current.kind === 'model' && isOutletKind(endpoint.kind)) connect(current.id, endpoint.kind)
        else if (isOutletKind(current.kind) && endpoint.kind === 'model') connect(endpoint.id, current.kind)
        else setPending(endpoint)
      }

      const port = endpoint => {
        const isModel = endpoint.kind === 'model'
        const key = isModel ? `source:${endpoint.id}` : `outlet:${endpoint.kind}`
        const selected = pending && pending.kind === endpoint.kind && (
          isModel ? pending.id === endpoint.id : true
        )
        const model = isModel ? modelMap.get(endpoint.id) : null
        const label = isModel
          ? format(t, 'modelPort', { model: `${model?.providerName ?? model?.provider} / ${model?.name ?? model?.model}` })
          : format(t, 'servicePort', { service: outletLabel(t, endpoint.kind) })
        return h('button', {
          key: `port:${key}`,
          ref: element => setPortRef(key, element),
          type: 'button',
          disabled: disabled || endpoint.disabled,
          'data-dsh-search-image-port': endpoint.kind,
          ...(isModel ? { 'data-endpoint-id': endpoint.id } : { 'data-outlet': endpoint.kind }),
          'aria-label': label,
          'aria-pressed': selected === true,
          title: t(isModel ? 'leftPortTitle' : 'servicePortTitle'),
          onPointerDown: event => startDrag(event, endpoint),
          onClick: event => {
            const suppressed = clickSuppressRef.current
            clickSuppressRef.current = false
            if (suppressed && event.detail > 0) {
              event.preventDefault()
              event.stopPropagation()
              return
            }
            choosePort(endpoint)
          },
          style: {
            position: 'absolute', top: '22px', width: '20px', height: '20px', padding: 0,
            ...(isModel ? { right: '-10px' } : { left: '-10px' }),
            borderRadius: '50%',
            border: `3px solid ${selected ? color.brand : color.borderStrong}`,
            background: 'var(--dsw-alias-bg-base)', boxSizing: 'border-box',
            touchAction: 'none', cursor: disabled || endpoint.disabled ? 'default' : 'crosshair', zIndex: 4,
          },
        })
      }

      const modelNode = model => {
        const id = modelKey(model)
        const provider = providerMap.get(model.provider)
        return h('article', {
          key: id,
          'data-dsh-search-image-node': 'model',
          'data-endpoint-id': id,
          style: {
            position: 'relative', boxSizing: 'border-box', margin: '8px 12px', padding: '10px 14px',
            minHeight: '82px', border: `1px solid ${model.missing || model.unverified ? color.warn : color.border}`,
            borderRadius: '8px', background: 'var(--dsw-alias-bg-layer-2)',
            color: color.primary, overflowWrap: 'anywhere', zIndex: 2,
          },
        },
        port({ kind: 'model', id, disabled: model.missing === true || model.unverified === true }),
        h('div', { style: { ...actionsStyle, justifyContent: 'space-between', gap: '6px' } },
          h('strong', { style: { fontSize: '13px', lineHeight: 1.5 } }, model.name),
          h('span', {
            style: badgeStyle(provider?.credential.configured === true),
            title: provider?.credential.source ? format(t, 'credentialSource', { source: provider.credential.source }) : undefined,
          }, t(provider?.credential.configured === true ? 'credentialReady' : 'credentialMissing')),
        ),
        h('div', { style: { ...hintStyle, marginTop: '2px' } }, `${model.providerName} · ${model.provider}/${model.model}`),
        model.missing || model.unverified
          ? h('div', { role: 'note', style: { ...hintStyle, color: color.warn } }, t(model.unverified ? 'unverifiedModel' : 'missingModel')) : null,
        )
      }

      const disconnect = connection => change(current => ({
        ...current,
        toolConnections: current.toolConnections.filter(item => connectionKey(item) !== connectionKey(connection)),
      }))

      const modelLabel = target => {
        const model = modelMap.get(modelKey(target))
        return model ? `${model.providerName} / ${model.name}` : `${target.provider}/${target.model}`
      }

      const outletNode = outlet => {
        const { kind, pathField, tool, label } = outlet
        const connections = draft.toolConnections.filter(connection => connection.tool === kind)
        const path = draft[pathField]
        const pathValid = validPath(path)
        const providerIds = [...new Set(connections.map(connection => connection.target.provider))]
        const singleProvider = providerIds.length === 1 ? providerMap.get(providerIds[0]) : null
        const endpointStates = connections.map(connection => ({
          connection,
          provider: providerMap.get(connection.target.provider),
          endpoint: endpointOf(providerMap.get(connection.target.provider)?.baseURL ?? '', path),
        }))
        const invalidEndpoints = endpointStates.filter(state => state.endpoint.kind === 'base')
        const firstEndpoint = connections.length === 1 ? endpointStates[0].endpoint : null
        const finalText = connections.length === 0
          ? format(t, 'pendingUrl', { path: pathValid ? normalizePath(path) : path })
          : connections.length > 1
            ? format(t, 'multiplePending', { count: connections.length, path: pathValid ? normalizePath(path) : path })
            : firstEndpoint?.url ?? t(firstEndpoint?.kind === 'path' ? 'invalidPath' : 'invalidBase')
        const inputId = `${blueprintId}-${kind}-path`
        const baseId = `${blueprintId}-${kind}-base`
        const pathHintId = `${inputId}-hint`
        const baseValue = providerIds.length === 1 ? singleProvider?.baseURL ?? ''
          : providerIds.length > 1 ? format(t, 'multipleProviders', { count: providerIds.length }) : ''
        return h('article', {
          key: kind,
          'data-dsh-search-image-node': kind,
          'data-outlet': kind,
          style: {
            position: 'relative', boxSizing: 'border-box', margin: '8px 12px 16px', padding: '12px 14px',
            border: `1px solid ${connections.length ? color.brand : color.border}`, borderRadius: '8px',
            background: 'var(--dsw-alias-bg-layer-2)', color: color.primary, minWidth: 0, zIndex: 2,
          },
        },
        port({ kind, disabled: false }),
        h('div', { style: { display: 'flex', alignItems: 'flex-start', gap: '8px', minWidth: 0 } },
          h('span', {
            style: {
              flex: '0 0 auto', padding: '2px 6px', borderRadius: '4px',
              background: color.brand, color: 'var(--dsw-alias-bg-base)',
              fontSize: '11px', lineHeight: 1.5, fontWeight: 700,
            },
          }, 'POST'),
          h('code', {
            title: finalText,
            style: {
              minWidth: 0, color: firstEndpoint?.url || connections.length !== 1 ? color.primary : color.secondary,
              fontSize: '11px', lineHeight: 1.6, overflowWrap: 'anywhere',
            },
          }, finalText),
        ),
        h('div', { style: { ...actionsStyle, justifyContent: 'space-between', marginTop: '8px' } },
          h('h4', { style: titleStyle }, t(label)),
          h('code', { style: { color: color.secondary, fontSize: '12px' } }, tool),
        ),
        h('div', {
          className: 'dsh-search-image-path-pair',
          style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '8px', marginTop: '10px' },
        },
        h('div', { style: { minWidth: 0 } },
          h('label', { htmlFor: baseId, style: { ...hintStyle, display: 'block', margin: '0 0 4px' } }, t('baseUrl')),
          h('input', {
            id: baseId, type: 'text', readOnly: true, value: baseValue,
            placeholder: t('noBaseUrl'), tabIndex: 0, spellCheck: false, autoComplete: 'off',
            style: inputStyle(false, true, invalidEndpoints.length > 0),
          }),
        ),
        h('div', { style: { minWidth: 0 } },
          h('label', { htmlFor: inputId, style: { ...hintStyle, display: 'block', margin: '0 0 4px' } }, t('customPath')),
          h('input', {
            id: inputId, type: 'text', value: path, disabled,
            'aria-invalid': !pathValid, 'aria-describedby': pathHintId,
            spellCheck: false, autoComplete: 'off', style: inputStyle(disabled, false, !pathValid),
            onChange: event => {
              const value = event.target.value
              change(current => ({ ...current, [pathField]: value }))
            },
          }),
        ),
        ),
        h('p', {
          id: pathHintId, role: pathValid ? undefined : 'alert',
          style: { ...hintStyle, color: pathValid ? color.secondary : color.error },
        }, pathValid ? format(t, 'defaultPath', { path: DEFAULTS[pathField] }) : t('invalidPath')),
        connections.length === 0
          ? h('p', { style: { ...hintStyle, color: color.warn } }, t('pendingConnection'))
          : h('section', { 'aria-label': format(t, 'connectionCount', { count: connections.length }), style: { marginTop: '10px' } },
            h('p', { style: { ...hintStyle, margin: '0 0 4px' } }, format(t, 'connectionCount', { count: connections.length })),
            endpointStates.map(({ connection, endpoint }) => {
              const url = endpoint.url ?? t(endpoint.kind === 'path' ? 'invalidPath' : 'invalidBase')
              const key = connectionKey(connection)
              const name = modelLabel(connection.target)
              return h('div', {
                key,
                'data-dsh-search-image-connection': kind,
                'data-endpoint-id': modelKey(connection.target),
                style: {
                  display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '8px', alignItems: 'center',
                  padding: '8px 0', borderTop: `1px solid ${color.border}`,
                },
              },
              h('div', { style: { minWidth: 0 } },
                h('div', { style: { fontSize: '12px', fontWeight: 600, overflowWrap: 'anywhere', color: endpoint.kind === 'base' ? color.error : color.primary } }, name),
                h('code', { style: { ...hintStyle, display: 'block', margin: 0, fontSize: '11px', color: endpoint.kind === 'base' ? color.error : color.secondary } }, url),
              ),
              h('button', {
                type: 'button', disabled, style: buttonStyle(false, disabled),
                'aria-label': format(t, 'disconnectConnection', { model: name, service: t(label) }),
                onClick: () => disconnect(connection),
              }, t('disconnect')),
              )
            }),
          ),
        invalidEndpoints.length > 0
          ? h('p', { role: 'alert', style: { ...hintStyle, color: color.error } }, format(t, 'invalidBaseSummary', { count: invalidEndpoints.length })) : null,
        )
      }

      const edges = draft.toolConnections.filter(connection => draft.enabledTools[connection.tool]).map(connection => {
        const from = geometry.get(`source:${modelKey(connection.target)}`)
        const to = geometry.get(`outlet:${connection.tool}`)
        if (!from || !to) return null
        return h('path', {
          key: connectionKey(connection), d: curve(from, to), fill: 'none', stroke: color.brand,
          strokeWidth: 3, strokeOpacity: 0.68, strokeLinecap: 'round',
        })
      })
      const activePoint = drag ? (() => {
        const bounds = stageRef.current?.getBoundingClientRect()
        return bounds ? { x: drag.x - bounds.left, y: drag.y - bounds.top } : null
      })() : null
      const dragStart = drag
        ? geometry.get(drag.kind === 'model' ? `source:${drag.id}` : `outlet:${drag.kind}`)
        : null
      const preview = activePoint && dragStart
        ? drag.kind === 'model' ? curve(dragStart, activePoint) : curve(activePoint, dragStart)
        : null

      let pendingText = null
      if (pending) {
        pendingText = pending.kind === 'model'
          ? format(t, 'pendingModel', { model: modelLabel(modelMap.get(pending.id) ?? {}) })
          : format(t, 'pendingService', { service: outletLabel(t, pending.kind) })
      }

      const hiddenInvalid = OUTLETS.filter(outlet => !draft.enabledTools[outlet.kind] && !validPath(draft[outlet.pathField]))
      const restoreHiddenPaths = () => {
        const replacements = Object.fromEntries(hiddenInvalid.map(outlet => [outlet.pathField, DEFAULTS[outlet.pathField]]))
        change(current => ({ ...current, ...replacements }))
      }

      return h('section', {
        'data-dsh-search-image-blueprint': 'tools',
        'aria-labelledby': `${blueprintId}-title`,
        style: { display: 'grid', gap: '9px', minWidth: 0 },
      },
      h('style', null, '@media (max-width: 640px) { [data-dsh-search-image-blueprint] .dsh-search-image-path-pair { grid-template-columns: minmax(0, 1fr) !important; } }'),
      h('h3', { id: `${blueprintId}-title`, style: titleStyle }, t('tools')),
      h('section', { 'aria-label': t('tools'), style: { ...boxStyle, padding: '9px 12px' } },
        h('div', { style: { ...actionsStyle, alignItems: 'flex-start' } },
          OUTLETS.map(outlet => {
            const id = `${blueprintId}-enable-${outlet.kind}`
            return h('label', { key: outlet.kind, htmlFor: id, style: { ...actionsStyle, flexWrap: 'nowrap', gap: '6px', fontSize: '13px' } },
              h('input', {
                id, type: 'checkbox', checked: draft.enabledTools[outlet.kind], disabled,
                'aria-controls': `${blueprintId}-stage`,
                style: { margin: '3px 0 0', flexShrink: 0, accentColor: color.brand },
                onChange: event => {
                  const enabled = event.target.checked
                  change(current => ({ ...current, enabledTools: { ...current.enabledTools, [outlet.kind]: enabled } }))
                },
              }),
              h('span', null, outlet.tool),
            )
          }),
        ),
        h('p', { style: { ...hintStyle, marginBottom: 0 } }, t('toolsHint')),
        hiddenInvalid.length > 0 ? h('div', { role: 'alert', style: { marginTop: '8px' } },
          h('p', { style: { ...hintStyle, color: color.error } }, format(t, 'hiddenInvalidPaths', {
            fields: hiddenInvalid.map(outlet => `${t(outlet.label)} (${draft[outlet.pathField]})`).join(', '),
          })),
          h('button', { type: 'button', disabled, onClick: restoreHiddenPaths, style: buttonStyle(false, disabled) }, t('restoreHiddenPaths')),
        ) : null,
      ),
      h('p', { style: { ...hintStyle, margin: 0 } }, t('instructions')),
      h('p', { style: { ...hintStyle, margin: 0 } }, t('keyboardHint')),
      h('div', {
        ref: scrollRef,
        style: {
          position: 'relative', minWidth: 0, overflowX: 'auto', overflowY: 'hidden', padding: '12px',
          border: `1px solid ${color.border}`, borderRadius: '10px',
          background: 'var(--dsw-alias-bg-base)',
        },
      },
      h('div', {
        id: `${blueprintId}-stage`, ref: stageRef,
        style: {
          position: 'relative', width: 'max(100%, 860px)',
          minHeight: `${Math.max(430, models.length * 112 + 36, outlets.length * 120 + 36)}px`,
          display: 'grid', gridTemplateColumns: 'minmax(260px, 0.85fr) minmax(390px, 1.15fr)',
          gap: 'clamp(80px, 12vw, 180px)', alignItems: 'start',
        },
      },
      h('svg', {
        'aria-hidden': 'true', focusable: 'false',
        style: {
          position: 'absolute', inset: 0, width: '100%', height: '100%',
          overflow: 'visible', pointerEvents: 'none', zIndex: 1,
        },
      }, ...edges, preview
        ? h('path', {
          d: preview, fill: 'none', stroke: color.warn, strokeWidth: 3,
          strokeDasharray: '7 6', strokeLinecap: 'round',
        }) : null),
      h('div', { role: 'group', 'aria-label': t('models'), style: { minWidth: 0 } },
        models.length === 0
          ? h('p', { style: { ...hintStyle, padding: '12px' } },
            directory.status === 'ready' ? t('noModels')
              : directory.status === 'disabled' ? t('hostDisabled')
                : directory.status === 'error' ? t('providersFailed') : t('loadingProviders'))
          : models.map(modelNode),
      ),
      h('div', { role: 'group', 'aria-label': t('tools'), style: { minWidth: 0 } },
        outlets.length === 0
          ? h('p', { style: { ...hintStyle, padding: '12px' } }, t('noTools'))
          : outlets.map(outletNode),
      ),
      ),
      ),
      pendingText ? h('p', { role: 'status', style: { ...boxStyle, ...hintStyle, margin: 0 } }, pendingText) : null,
      )
    }

    function ConfigForm({ t, form }) {
      const state = form.state
      const ready = state.status !== 'loading' && state.status !== 'unavailable'
      const accepted = configOf(state.value)
      const acceptedKey = JSON.stringify(accepted)
      const [editor, setEditor] = React.useState(() => editorOf(accepted, state.revision))
      const [saving, setSaving] = React.useState(false)
      const [pendingSave, setPendingSave] = React.useState(null)
      const [result, setResult] = React.useState(null)
      const alive = React.useRef(false)
      const savingRef = React.useRef(false)
      const latest = React.useRef(null)
      latest.current = { state, accepted }
      const directory = useProviderDirectory(ready)
      const dirty = isDirty(editor)
      const formId = React.useId()

      React.useEffect(() => {
        alive.current = true
        return () => { alive.current = false }
      }, [])

      React.useEffect(() => {
        if (!ready || saving) return
        if (pendingSave !== null) {
          if (acceptedKey === pendingSave.key) {
            setEditor(editorOf(accepted, state.revision))
            setPendingSave(null)
            setResult('saved')
          } else if (!Object.is(state.revision, pendingSave.revision)) {
            setPendingSave(null)
            setResult('conflict')
          }
          return
        }
        if (!dirty) setEditor(editorOf(accepted, state.revision))
      }, [ready, acceptedKey, state.revision, dirty, saving, pendingSave])

      if (state.status === 'loading') return h('p', { role: 'status', style: hintStyle }, t('loadingSettings'))
      if (state.status === 'unavailable') return h('p', { role: 'status', style: hintStyle }, t('unavailable'))

      const writable = state.writable === true
      const busy = !writable || saving || pendingSave !== null
      const draft = editor.draft
      const conflict = dirty && (!Object.is(editor.revision, state.revision) || result === 'conflict')
      const validPaths = PATH_FIELDS.every(field => validPath(draft[field]))
      const validTimeouts = validTimeout(draft.searchTimeoutMs) && validTimeout(draft.imageTimeoutMs)
      const connectionKeys = new Set(draft.toolConnections.map(connectionKey))
      const validConnections = draft.toolConnections.every(connection => connectionOf(connection) !== null)
        && connectionKeys.size === draft.toolConnections.length
      const saveDisabled = busy || !dirty || conflict || !validPaths || !validTimeouts || !validConnections

      const change = update => {
        if (busy || savingRef.current) return
        setEditor(current => {
          const snapshot = isDirty(current) ? current : editorOf(latest.current.accepted, latest.current.state.revision)
          return { ...snapshot, draft: update(snapshot.draft) }
        })
        setResult(null)
      }
      const reload = () => {
        if (busy || savingRef.current) return
        setEditor(editorOf(latest.current.accepted, latest.current.state.revision))
        setResult(null)
      }
      const rebase = () => {
        if (busy || savingRef.current) return
        setEditor(current => ({
          ...current, base: latest.current.accepted, revision: latest.current.state.revision,
        }))
        setResult(null)
      }
      const save = async () => {
        if (saveDisabled || savingRef.current) return
        if (!Object.is(editor.revision, latest.current.state.revision)) {
          setResult('conflict')
          return
        }
        const desired = {
          enabledTools: Object.fromEntries(OUTLETS.map(outlet => [outlet.kind, draft.enabledTools[outlet.kind]])),
          toolConnections: sortConnections(draft.toolConnections.map(connection => connectionOf(connection)).filter(Boolean)),
          searchPath: normalizePath(draft.searchPath),
          fetchPath: normalizePath(draft.fetchPath),
          imagePath: normalizePath(draft.imagePath),
          imageEditPath: normalizePath(draft.imageEditPath),
          searchTimeoutMs: Number(draft.searchTimeoutMs),
          imageTimeoutMs: Number(draft.imageTimeoutMs),
        }
        const ops = [
          ...Object.entries(desired).map(([field, value]) => ({ op: 'set', path: [field], value })),
          { op: 'set', path: ['searchConnection'], value: null },
          { op: 'set', path: ['connections'], value: [] },
          { op: 'set', path: ['searchEnabled'], value: false },
          { op: 'set', path: ['imageEnabled'], value: false },
        ]
        savingRef.current = true
        setSaving(true)
        setResult(null)
        try {
          const acceptedAll = await form.mutate(ops, editor.revision)
          if (!alive.current) return
          if (acceptedAll === true) {
            setPendingSave({ key: JSON.stringify(desired), revision: editor.revision })
          } else {
            setResult(Object.is(editor.revision, latest.current.state.revision) ? 'failed' : 'conflict')
          }
        } catch {
          if (alive.current) {
            setResult(Object.is(editor.revision, latest.current.state.revision) ? 'failed' : 'conflict')
          }
        } finally {
          savingRef.current = false
          if (alive.current) setSaving(false)
        }
      }

      const toolStatus = kind => {
        if (!draft.enabledTools[kind]) return t('routeDisabled')
        const count = draft.toolConnections.filter(connection => connection.tool === kind).length
        return count === 0 ? t('routeMissing') : format(t, 'routeCount', { count })
      }
      const directoryError = directory.status === 'error'
      return h('div', {
        'data-dsh-search-image-config': '',
        style: { display: 'grid', gap: '16px', minWidth: 0, color: color.primary, fontFamily: 'inherit' },
      },
      h('section', { 'aria-labelledby': `${formId}-directory`, style: { minWidth: 0 } },
        h('div', { style: { ...actionsStyle, justifyContent: 'space-between' } },
          h('h3', { id: `${formId}-directory`, style: titleStyle }, t('directory')),
          h('button', {
            type: 'button', disabled: directory.status === 'loading', onClick: directory.refresh,
            style: buttonStyle(false, directory.status === 'loading'),
          }, t(directory.status === 'error' || directory.status === 'disabled' ? 'retry' : 'refresh')),
        ),
        h('p', { style: hintStyle }, t('directoryHint')),
        directory.status === 'loading'
          ? h('p', { role: 'status', style: hintStyle }, t('loadingProviders')) : null,
        directory.status === 'disabled' || directoryError
          ? h('div', { role: 'alert', style: { ...hintStyle, color: directory.status === 'disabled' ? color.warn : color.error } },
            h('p', { style: { margin: '6px 0 0' } },
              t(directory.status === 'disabled' ? 'hostDisabled' : 'providersFailed')),
            directoryError ? h('p', { style: { margin: '3px 0 0' } },
              directory.error?.kind === 'http'
                ? format(t, 'catalogHttp', { status: directory.error.status })
                : t(directory.error?.kind === 'format' ? 'catalogInvalid' : 'catalogNetwork')) : null,
          ) : null,
        directory.failures.length > 0 ? h('div', { style: { ...boxStyle, marginTop: '8px' } },
          h('p', { role: 'alert', style: { ...hintStyle, margin: 0, color: color.warn } }, t('partialFailures')),
          h('ul', { style: { ...hintStyle, paddingLeft: '18px' } }, directory.failures.slice(0, 5).map(failure => (
            h('li', { key: failure.id }, `${failure.provider ? `${failure.provider}: ` : ''}${failure.message}`)
          ))),
        ) : null,
      ),
      h(Blueprint, { draft, directory, disabled: busy, change, t }),
      h('aside', { 'aria-label': t('defaultsTitle'), style: { ...boxStyle, display: 'grid', gap: '4px' } },
        h('strong', { style: titleStyle }, t('defaultsTitle')),
        h('code', { style: { ...hintStyle, margin: 0 } }, format(t, 'defaultSearch', {
          path: DEFAULTS.searchPath, timeout: DEFAULTS.searchTimeoutMs,
        })),
        h('code', { style: { ...hintStyle, margin: 0 } }, format(t, 'defaultFetch', {
          path: DEFAULTS.fetchPath, timeout: DEFAULTS.searchTimeoutMs,
        })),
        h('code', { style: { ...hintStyle, margin: 0 } }, format(t, 'defaultImage', {
          path: DEFAULTS.imagePath, timeout: DEFAULTS.imageTimeoutMs,
        })),
        h('code', { style: { ...hintStyle, margin: 0 } }, format(t, 'defaultImageEdit', {
          path: DEFAULTS.imageEditPath, timeout: DEFAULTS.imageTimeoutMs,
        })),
      ),
      h('div', {
        style: {
          display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
          gap: '12px',
        },
      },
      [['searchTimeoutMs', 'searchTimeout'], ['imageTimeoutMs', 'imageTimeout']].map(([field, label]) => {
        const valid = validTimeout(draft[field])
        const id = `${formId}-${field}`
        return h('div', { key: field },
          h('label', { htmlFor: id, style: { ...titleStyle, display: 'block', marginBottom: '4px' } }, t(label)),
          h('input', {
            id, type: 'number', inputMode: 'numeric', min: 1000, max: 300000, step: 1, value: draft[field], disabled: busy,
            'aria-invalid': !valid, 'aria-describedby': `${id}-hint`, style: inputStyle(busy, false, !valid),
            onChange: event => {
              const value = event.target.value
              change(current => ({ ...current, [field]: value }))
            },
          }),
          h('p', {
            id: `${id}-hint`, role: valid ? undefined : 'alert',
            style: { ...hintStyle, color: valid ? color.secondary : color.error },
          }, t(valid ? 'timeoutHint' : 'invalidTimeout')),
        )
      }),
      ),
      conflict ? h('div', { role: 'alert', style: boxStyle },
        h('p', { style: { ...hintStyle, margin: 0, color: color.warn } }, t('conflict')),
        h('div', { style: { ...actionsStyle, marginTop: '8px' } },
          h('button', { type: 'button', disabled: busy, onClick: reload, style: buttonStyle(false, busy) }, t('reloadSaved')),
          h('button', { type: 'button', disabled: busy, onClick: rebase, style: buttonStyle(false, busy) }, t('keepDraft')),
        ),
      ) : null,
      h('div', null,
        h('div', { style: actionsStyle },
          h('button', {
            type: 'button', disabled: saveDisabled, onClick: save, style: buttonStyle(true, saveDisabled),
          }, t(saving ? 'saving' : 'save')),
          dirty && !conflict ? h('button', {
            type: 'button', disabled: busy, onClick: reload, style: buttonStyle(false, busy),
          }, t('discard')) : null,
          !writable
            ? h('span', { style: hintStyle }, t('readOnly'))
            : dirty && !saving && pendingSave === null ? h('span', { style: hintStyle }, t('unsaved')) : null,
        ),
        h('p', { style: hintStyle }, t('saveHint')),
        result === 'failed'
          ? h('p', { role: 'alert', style: { ...hintStyle, color: color.error } }, t('saveFailed')) : null,
        pendingSave !== null ? h('p', { role: 'status', style: hintStyle }, t('awaitingSave')) : null,
        result === 'saved'
          ? h('div', { role: 'status' },
            h('p', { style: { ...hintStyle, color: color.success } }, t('saved')),
            h('p', { style: { ...hintStyle, color: color.secondary } }, format(t, 'savedRoutes', {
              search: toolStatus('search'), fetch: toolStatus('fetch'),
              image: toolStatus('image'), edit: toolStatus('edit'),
            })),
          ) : null,
      ),
      )
    }

    function SharedConfigForm({ t, sharedForm }) {
      const subscribe = React.useCallback(listener => sharedForm.subscribe(listener), [sharedForm])
      const getSnapshot = React.useCallback(() => sharedForm.getSnapshot(), [sharedForm])
      const state = React.useSyncExternalStore(subscribe, getSnapshot)
      const mutate = React.useCallback((ops, revision) => sharedForm.mutate(ops, revision), [sharedForm])
      return h(ConfigForm, { t, form: { state, mutate } })
    }

    function BundleConfig({ t, form, fallbackForm }) {
      if (form?.state && typeof form.mutate === 'function') return h(ConfigForm, { t, form })
      if (fallbackForm) return h(SharedConfigForm, { t, sharedForm: fallbackForm })
      return h('p', { style: hintStyle }, t('unavailable'))
    }

    return {
      inject: ['slots', 'locale', 'configForms'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'dsh-search-image-bridge: dictionaries')
        const sharedForm = ctx.configForms.get(ENTRY_ID)
        const faces = () => ({ fallbackForm: sharedForm })
        ctx.effect(() => ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config', key: PACKAGE_NAME, locale: NS, inject: faces,
        }, BundleConfig)), 'dsh-search-image-bridge: bundle configuration')

        ctx.inject(['cordisInspect'], scope => {
          scope.effect(() => scope.cordisInspect.register({
            manifest: {
              id: 'DshSearchImageBridgeUi',
              description: 'Read-only diagnostics for the Search & image bridge model-to-tool N:N blueprint in this page.',
              methods: [{
                name: 'getState',
                description: 'Read form readiness, provider/model directory counts, and mounted blueprint counts.',
                inputSchema: { type: 'object', properties: {}, additionalProperties: false },
                outputSchema: { description: 'Public UI state only; never credentials or provider response bodies.' },
              }],
            },
            async query(method, _input, { signal }) {
              if (method !== 'getState') throw new Error('Unknown Search & image bridge UI inspection method.')
              const state = sharedForm.getSnapshot()
              const url = new URL(PROVIDERS_ROUTE, document.baseURI)
              let directory
              try {
                const response = await fetch(url, {
                  method: 'GET', credentials: 'same-origin', headers: { accept: 'application/json' },
                  signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
                })
                const data = response.ok ? readProviderDirectory(await response.json()) : null
                directory = {
                  status: response.status,
                  providers: data?.providers.length ?? null,
                  models: data?.models.length ?? null,
                  failures: data?.failures.length ?? null,
                }
              } catch (error) {
                directory = {
                  status: null, providers: null, models: null, failures: null,
                  error: error instanceof Error ? error.name : 'Error',
                }
              }
              return {
                providerUrl: `${url.protocol}//${url.host}${url.pathname}`,
                form: { status: state.status, writable: state.writable, revision: state.revision ?? null },
                directory,
                mounted: {
                  blueprints: document.querySelectorAll('[data-dsh-search-image-blueprint]').length,
                  models: document.querySelectorAll('[data-dsh-search-image-node="model"]').length,
                  toolOutlets: document.querySelectorAll('[data-dsh-search-image-node][data-outlet]').length,
                  connections: document.querySelectorAll('[data-dsh-search-image-connection]').length,
                },
              }
            },
          }), 'dsh-search-image-bridge: read-only UI inspection')
        })
      },
    }
  },
})
