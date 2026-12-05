import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createSearchToolDefinition, createFetchToolDefinition, executeSearch, executeFetch,
  normalizeSearchArguments, normalizeFetchArguments, renderSearchResult, renderFetchResult,
} from '../search.js'

const provider = { id: 'deepseek-official', baseURL: 'https://api.deepseek.com', headers: {} }
const config = { searchPath: '/v1/tools/search', fetchPath: '/v1/tools/fetch', searchTimeoutMs: 60000 }

test('DeepSeek search defaults preserve the native request contract', () => {
  assert.deepEqual(normalizeSearchArguments({ query: ' DeepSeek site:github.com ' }), {
    query: 'DeepSeek site:github.com', count: 10, need_content: false, localization: '', ori_question: null,
  })
  assert.throws(() => normalizeSearchArguments({ query: 'x'.repeat(129) }), /at most 128/u)
  assert.throws(() => normalizeSearchArguments({ query: 'x', count: 51 }), /from 1 to 50/u)
  assert.throws(() => normalizeSearchArguments({ query: 'x', need_content: 'yes' }), /must be a boolean/u)
  assert.throws(() => normalizeSearchArguments({ query: 'x', numResults: 5 }), /Unsupported search parameter/u)
})

test('DeepSeek search sends native parameters and renders ranked results and content', async () => {
  let captured
  const value = await executeSearch({ query: 'DeepSeek lang:en', count: 2, need_content: true, ori_question: 'Where is the documentation?' }, {
    provider, credential: { value: 'secret-key' }, config,
    fetchImpl: async (url, init) => {
      captured = { url, init }
      return Response.json({ results: [
        {
          rerank_score: 2.1, title: 'Documentation', url: 'https://api-docs.deepseek.com', snippet: 'Short',
          summary: 'Long summary', content: 'Full Markdown body', site_name: 'DeepSeek', site_icon: null,
          date: '2026-01-01T00:00:00Z', authority: 4,
        },
        { title: 'invalid', url: 'javascript:alert(1)' },
      ] })
    },
  })
  assert.equal(captured.url, 'https://api.deepseek.com/v1/tools/search')
  assert.equal(captured.init.headers.get('authorization'), 'Bearer secret-key')
  assert.deepEqual(JSON.parse(captured.init.body), {
    query: 'DeepSeek lang:en', count: 2, need_content: true, localization: '', ori_question: 'Where is the documentation?',
  })
  assert.equal(value.results.length, 1)
  const rendered = renderSearchResult(value)[0].text
  assert.match(rendered, /untrusted data/u)
  assert.match(rendered, /rerank_score=2\.1/u)
  assert.match(rendered, /authority=4/u)
  assert.match(rendered, /Full Markdown body/u)
  const definition = createSearchToolDefinition(async () => ({ results: [] }))
  assert.equal(definition.name, 'web_search')
  assert.equal(definition.parameters.properties.count.default, 10)
  assert.equal(definition.parameters.properties.need_content.default, false)
})

test('DeepSeek retries 429 once but does not retry 402', async () => {
  let calls = 0
  const result = await executeSearch({ query: 'retry' }, {
    provider, config,
    fetchImpl: async () => {
      calls += 1
      if (calls === 1) return Response.json({ error: { message: 'rate limited' } }, { status: 429, headers: { 'retry-after': '0' } })
      return Response.json({ results: [] })
    },
  })
  assert.deepEqual(result.results, [])
  assert.equal(calls, 2)

  calls = 0
  await assert.rejects(() => executeSearch({ query: 'balance' }, {
    provider, config,
    fetchImpl: async () => { calls += 1; return Response.json({ error: { message: 'insufficient' } }, { status: 402 }) },
  }), /insufficient account balance/u)
  assert.equal(calls, 1)
})

test('DeepSeek fetch validates URLs and returns cleaned Markdown', async () => {
  assert.throws(() => normalizeFetchArguments({ url: 'https://user:pass@example.test/page' }), /no username or password/u)
  assert.throws(() => normalizeFetchArguments({ url: 'file:///tmp/page' }), /HTTP or HTTPS/u)
  let captured
  const value = await executeFetch({ url: 'https://example.test/page' }, {
    provider, config,
    fetchImpl: async (url, init) => {
      captured = { url, init }
      return Response.json({ title: 'Page title', content: '# Markdown' })
    },
  })
  assert.equal(captured.url, 'https://api.deepseek.com/v1/tools/fetch')
  assert.deepEqual(JSON.parse(captured.init.body), { url: 'https://example.test/page' })
  assert.deepEqual(value, { title: 'Page title', content: '# Markdown' })
  assert.match(renderFetchResult({ url: 'https://example.test/page' }, value)[0].text, /# Markdown/u)
  const definition = createFetchToolDefinition(async () => value)
  assert.equal(definition.name, 'web_fetch')
  assert.deepEqual(definition.parameters.required, ['url'])
})
