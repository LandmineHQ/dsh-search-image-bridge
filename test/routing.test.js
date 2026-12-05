import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_ENABLED_TOOLS, agentOfEvent, enabledToolsOf, normalizeToolConnections, toolEnabledFor } from '../routing.js'

const a = { provider: 'p1', model: 'm1' }
const b = { provider: 'p2', model: 'm2' }

test('only web_search is activated by default', () => {
  assert.deepEqual(enabledToolsOf({}), { search: true, fetch: false, image: false, edit: false })
  assert.deepEqual(DEFAULT_ENABLED_TOOLS, { search: true, fetch: false, image: false, edit: false })
  assert.deepEqual(enabledToolsOf({ enabledTools: { search: false, fetch: true } }), { search: false, fetch: true, image: false, edit: false })
  assert.deepEqual(enabledToolsOf({ searchEnabled: true, imageEnabled: true }), { search: true, fetch: false, image: true, edit: true })
  assert.deepEqual(enabledToolsOf({ searchEnabled: false, imageEnabled: false }), { search: false, fetch: false, image: false, edit: false })
  assert.deepEqual(enabledToolsOf({ enabledTools: { search: true }, searchEnabled: false, imageEnabled: true }), { search: true, fetch: false, image: false, edit: false })
})

test('n:n connections preserve every model/tool pair and deduplicate exact pairs', () => {
  const connections = normalizeToolConnections({ toolConnections: [
    { target: a, tool: 'search' }, { target: a, tool: 'image' },
    { target: b, tool: 'search' }, { target: a, tool: 'search' },
  ] })
  assert.deepEqual(connections, [
    { target: a, tool: 'search' }, { target: a, tool: 'image' }, { target: b, tool: 'search' },
  ])
})

test('legacy exact search model migrates once without guessing an image model', () => {
  assert.deepEqual(normalizeToolConnections({ searchConnection: a, connections: [{ provider: 'image-provider', service: 'image' }] }), [
    { target: a, tool: 'search' },
  ])
  const declared = normalizeToolConnections({ searchConnection: a, toolConnections: [{ target: b, tool: 'fetch' }] })
  assert.deepEqual(declared, [{ target: b, tool: 'fetch' }])
})

test('lifecycle payloads and bare agents both resolve to the agent', () => {
  const agent = { id: 'agent-1' }
  assert.equal(agentOfEvent({ agent, source: 'user', signal: undefined }), agent)
  assert.equal(agentOfEvent(agent), agent)
  assert.equal(agentOfEvent(undefined), undefined)
})

test('tool admission requires both checkbox and exact current-model connection', () => {
  const config = {
    enabledTools: { search: true, fetch: false, image: true, edit: false },
    toolConnections: [{ target: a, tool: 'search' }, { target: a, tool: 'image' }, { target: b, tool: 'search' }],
  }
  assert.equal(toolEnabledFor(config, 'search', a), true)
  assert.equal(toolEnabledFor(config, 'search', b), true)
  assert.equal(toolEnabledFor(config, 'image', a), true)
  assert.equal(toolEnabledFor(config, 'image', b), false)
  assert.equal(toolEnabledFor(config, 'fetch', a), false)
  assert.equal(toolEnabledFor(config, 'search', { provider: 'p1', model: 'other' }), false)
  assert.equal(toolEnabledFor(config, 'search', undefined), false)
})
