import test from 'node:test'
import assert from 'node:assert/strict'
import { connectionFor, joinProviderUrl, normalizeEndpointPath } from '../endpoint.js'

test('joinProviderUrl preserves a root base URL', () => {
  assert.equal(joinProviderUrl('http://127.0.0.1:8788', '/v1/search'), 'http://127.0.0.1:8788/v1/search')
  assert.equal(joinProviderUrl('https://example.test/gateway/', '/v1/images/generations'), 'https://example.test/gateway/v1/images/generations')
})

test('joinProviderUrl collapses a duplicated /v1 segment', () => {
  assert.equal(joinProviderUrl('http://127.0.0.1:8788/v1', '/v1/search'), 'http://127.0.0.1:8788/v1/search')
  assert.equal(joinProviderUrl('http://127.0.0.1:8788/v1/', '/v1/images/generations'), 'http://127.0.0.1:8788/v1/images/generations')
  assert.equal(joinProviderUrl('https://example.test/openai/v1', '/images/generations'), 'https://example.test/openai/v1/images/generations')
})

test('endpoint paths stay on the provider origin', () => {
  assert.equal(normalizeEndpointPath('v1/search'), '/v1/search')
  assert.throws(() => normalizeEndpointPath('https://evil.test/search'), /URL path/u)
  assert.throws(() => normalizeEndpointPath('/v1/../admin'), /\.\./u)
  assert.throws(() => normalizeEndpointPath('/v1/%2e%2e/admin'), /\.\./u)
  assert.throws(() => normalizeEndpointPath('//evil.test/search'), /URL path/u)
  assert.throws(() => normalizeEndpointPath('/v1/search?key=secret'), /URL path/u)
  assert.throws(() => joinProviderUrl('https://user:pass@example.test', '/v1/search'), /user information/u)
})

test('each outlet has one unambiguous provider', () => {
  assert.deepEqual(connectionFor([{ provider: 'a', service: 'search' }, { provider: 'a', service: 'image' }], 'search'), { provider: 'a', service: 'search' })
  assert.equal(connectionFor([], 'search'), undefined)
  assert.throws(() => connectionFor([{ provider: 'a', service: 'search' }, { provider: 'b', service: 'search' }], 'search'), /ambiguous/u)
})
