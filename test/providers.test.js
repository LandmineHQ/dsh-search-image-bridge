import test from 'node:test'
import assert from 'node:assert/strict'
import { describeProviders, providerForService, providerForSearchModel, providerForTool, publicProvider, resolveCredential, listSearchModels } from '../providers.js'

function context() {
  const services = {
    settings: {
      describe: () => [{ ns: 'llm-pi-ai', value: { providers: { club: {
        baseURL: 'http://127.0.0.1:8788/v1', apiKeyEnv: 'CLUB_KEY', api: 'openai-completions', headers: { 'x-private': 'header-value' },
      } } } }],
    },
    llm: {
      listConfigurableProviders: () => [{ provider: 'club', displayName: 'Club Auto', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'club'] }],
      listProviders: () => [{ id: 'club', name: 'Club Auto' }],
      listModels: async provider => {
        assert.equal(provider, 'club')
        return [{ id: 'deepseek-chat', name: 'DeepSeek Chat' }]
      },
    },
    credentials: { resolve: async reference => reference === 'CLUB_KEY' ? { value: 'resolved-secret', source: 'file' } : undefined },
  }
  return { get: name => services[name] }
}

test('provider directory resolves settings and keeps live status', () => {
  const providers = describeProviders(context())
  assert.equal(providers.length, 1)
  assert.equal(providers[0].baseURL, 'http://127.0.0.1:8788/v1')
  assert.equal(providers[0].live, true)
  assert.equal(providers[0].configured, true)
})

test('credential stays in Host while the public projection reports readiness', async () => {
  const ctx = context()
  const provider = describeProviders(ctx)[0]
  const credential = await resolveCredential(ctx, provider)
  assert.equal(credential.value, 'resolved-secret')
  const projected = await publicProvider(ctx, provider)
  assert.deepEqual(projected.credential, { configured: true, source: 'file' })
  assert.equal(JSON.stringify(projected).includes('resolved-secret'), false)
  assert.equal(JSON.stringify(projected).includes('header-value'), false)
})

test('each service resolves its connected provider', () => {
  const ctx = context()
  const selected = providerForService(ctx, { connections: [{ provider: 'club', service: 'image' }] }, 'image')
  assert.equal(selected.id, 'club')
  assert.throws(() => providerForService(ctx, { connections: [] }, 'search'), /No provider is connected/u)
  assert.throws(() => providerForService(ctx, { connections: [] }, 'image', 'edit_image'), /connected to edit_image/u)
})

test('search resolves the exact model route and lists its models', async () => {
  const ctx = context()
  assert.throws(() => providerForSearchModel(ctx, { searchConnection: null }), /No model is connected/u)
  const provider = providerForSearchModel(ctx, { searchConnection: { provider: 'club', model: 'deepseek-chat' } })
  assert.equal(provider.id, 'club')
  const { models, failures } = await listSearchModels(ctx)
  assert.deepEqual(models, [{ provider: 'club', model: 'deepseek-chat', name: 'DeepSeek Chat', providerName: 'Club Auto' }])
  assert.deepEqual(failures, [])
})

test('every tool resolves credentials from the exact connected model provider', () => {
  const ctx = context()
  const config = {
    enabledTools: { search: true, fetch: true, image: true, edit: true },
    toolConnections: [
      { target: { provider: 'club', model: 'deepseek-chat' }, tool: 'search' },
      { target: { provider: 'club', model: 'deepseek-chat' }, tool: 'fetch' },
      { target: { provider: 'club', model: 'deepseek-chat' }, tool: 'image' },
      { target: { provider: 'club', model: 'deepseek-chat' }, tool: 'edit' },
    ],
  }
  for (const tool of ['search', 'fetch', 'image', 'edit']) {
    assert.equal(providerForTool(ctx, config, tool, { provider: 'club', model: 'deepseek-chat' }).id, 'club')
    assert.throws(() => providerForTool(ctx, config, tool, { provider: 'club', model: 'other-model' }), /current model is not connected/u)
  }
})
