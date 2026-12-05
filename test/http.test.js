import test from 'node:test'
import assert from 'node:assert/strict'
import { requestProviderJson, requestProviderImage } from '../http.js'

const base = {
  provider: { baseURL: 'http://provider.test/v1', headers: { 'x-custom': 'yes' } },
  credential: { value: 'secret-key' }, path: '/v1/search', body: { query: 'x' },
  timeoutMs: 1000, maxResponseBytes: 1024,
}

test('HTTP requests preserve provider headers and do not follow redirects', async () => {
  let captured
  const { value } = await requestProviderJson({
    ...base, attribution: { 'user-agent': 'dsh-test' },
    fetchImpl: async (url, init) => {
      captured = { url, init }
      return Response.json({ sources: [] })
    },
  })
  assert.deepEqual(value, { sources: [] })
  assert.equal(captured.url, 'http://provider.test/v1/search')
  assert.equal(captured.init.headers.get('x-custom'), 'yes')
  assert.equal(captured.init.headers.get('user-agent'), 'dsh-test')
  assert.equal(captured.init.redirect, 'error')
})

test('HTTP errors retain provider code without exposing the credential', async () => {
  await assert.rejects(() => requestProviderJson({
    ...base,
    fetchImpl: async () => Response.json({ error: { code: 'bad_request', message: 'Invalid query; echoed secret-key' } }, { status: 400 }),
  }), error => {
    assert.equal(error.status, 400)
    assert.equal(error.code, 'bad_request')
    assert.match(error.message, /Invalid query/u)
    assert.equal(error.message.includes('secret-key'), false)
    return true
  })
})

test('oversized responses fail before entering tool output', async () => {
  await assert.rejects(() => requestProviderJson({
    ...base, maxResponseBytes: 8,
    fetchImpl: async () => new Response('{"too":"large"}', { headers: { 'content-type': 'application/json' } }),
  }), /exceeds the 8-byte limit/u)
})

const encoder = new TextEncoder()
const imageBase = { ...base, path: '/v1/images/generations', body: { prompt: 'draw' } }
const completed = { type: 'image_generation.completed', b64_json: 'Bwg=' }
const eventFrame = event => `data: ${JSON.stringify(event)}\n\n`

test('image errors redact custom provider headers across HTTP, SSE and network failures', async () => {
  const message = 'rejected custom-header-secret and custom-header-secret-long'
  const options = {
    ...imageBase,
    provider: { ...base.provider, headers: { 'x-api-key': 'custom-header-secret', 'x-provider-token': 'custom-header-secret-long' } },
  }
  for (const mode of ['http', 'sse', 'network']) {
    await assert.rejects(() => requestProviderImage({
      ...options, stream: mode === 'sse',
      fetchImpl: async () => {
        if (mode === 'network') throw new Error(message)
        if (mode === 'sse') return new Response(eventFrame({ type: 'error', message, code: 'custom-header-secret' }), { headers: { 'content-type': 'text/event-stream' } })
        return Response.json({ error: { message, code: 'custom-header-secret' } }, { status: 401, headers: { 'retry-after': 'custom-header-secret-long' } })
      },
    }), error => {
      const text = JSON.stringify({ message: error.message, code: error.code, retryAfter: error.retryAfter })
      assert.equal(text.includes('custom-header-secret'), false, mode)
      assert.equal(text.includes('[redacted]'), true, mode)
      assert.equal(text.includes('[redacted]-long'), false, 'redact longer overlapping values first')
      return true
    })
  }
})

function chunkedResponse(chunks, { close = true, status = 200, headers = {}, onPull, onCancel } = {}) {
  const state = { pulls: 0, cancelled: false, reason: undefined }
  let index = 0
  const body = new ReadableStream({
    pull(controller) {
      state.pulls++
      onPull?.(index, controller)
      if (index < chunks.length) {
        const chunk = chunks[index++]
        controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk)
      } else if (close) controller.close()
    },
    cancel(reason) {
      state.cancelled = true
      state.reason = reason
      return onCancel?.(reason)
    },
  }, { highWaterMark: 0 })
  const response = new Response(body, { status, headers: { 'content-type': 'text/event-stream', ...headers } })
  return { response, body, state }
}

function imageRequest(stream, options = {}) {
  return requestProviderImage({ ...imageBase, stream: true, fetchImpl: async () => stream.response, ...options })
}

function rejectsWithReleasedReader(stream, options, check) {
  return assert.rejects(() => imageRequest(stream, options), error => {
    assert.equal(stream.body.locked, false)
    return typeof check === 'function' ? check(error) : check.test(error.message)
  })
}

test('image JSON request retains headers, credentials, attribution and response envelope', async () => {
  let captured
  const response = Response.json({ created: 1, data: [{ b64_json: 'AAEC' }] })
  const result = await requestProviderImage({
    ...imageBase, attribution: { 'user-agent': 'dsh-test', 'x-custom': 'do-not-overwrite' },
    fetchImpl: async (url, init) => { captured = { url, init }; return response },
  })
  assert.equal(result.url, 'http://provider.test/v1/images/generations')
  assert.equal(result.response, response)
  assert.deepEqual(result.value, { created: 1, data: [{ b64_json: 'AAEC' }] })
  assert.equal(captured.init.method, 'POST')
  assert.equal(captured.init.redirect, 'error')
  assert.equal(captured.init.headers.get('authorization'), 'Bearer secret-key')
  assert.equal(captured.init.headers.get('x-custom'), 'yes')
  assert.equal(captured.init.headers.get('user-agent'), 'dsh-test')
  assert.equal(captured.init.headers.get('content-type'), 'application/json')
  assert.equal(captured.init.headers.get('accept'), 'application/json')
  assert.equal(captured.init.signal instanceof AbortSignal, true)
  assert.deepEqual(JSON.parse(captured.init.body), imageBase.body)
})

test('image FormData keeps the body and lets fetch supply its boundary', async () => {
  const body = new FormData()
  body.append('prompt', 'edit')
  body.append('image', new Blob(['image'], { type: 'image/png' }), 'input.png')
  let captured
  await requestProviderImage({
    ...imageBase, body, path: '/v1/images/edits',
    provider: { ...base.provider, headers: { 'Content-Type': 'broken-boundary', authorization: 'Bearer provider-token' } },
    attribution: { 'CONTENT-TYPE': 'also-broken', 'user-agent': 'dsh-test' },
    fetchImpl: async (_url, init) => { captured = init; return Response.json({ data: [] }) },
  })
  assert.equal(captured.body, body)
  assert.equal(captured.headers.has('content-type'), false)
  assert.equal(captured.headers.get('authorization'), 'Bearer provider-token')
  assert.equal(captured.headers.get('user-agent'), 'dsh-test')
  assert.equal(new Request('http://provider.test', captured).headers.get('content-type').startsWith('multipart/form-data; boundary='), true)
})

test('image HTTP errors retain code/retry-after, redact credentials and never retry', async () => {
  let requests = 0
  await assert.rejects(() => requestProviderImage({
    ...imageBase,
    provider: { ...base.provider, headers: { authorization: 'Bearer provider-token' } },
    fetchImpl: async () => {
      requests++
      return Response.json({ error: { code: 'rate_limited', message: 'secret-key provider-token' } }, {
        status: 429, headers: { 'retry-after': '2' },
      })
    },
  }), error => {
    assert.equal(requests, 1)
    assert.equal(error.status, 429)
    assert.equal(error.code, 'rate_limited')
    assert.equal(error.retryAfter, '2')
    assert.equal(error.message.includes('secret-key'), false)
    assert.equal(error.message.includes('provider-token'), false)
    return true
  })
})

test('image invalid JSON and HTTP error bodies never quote image data', async () => {
  const privateData = 'private-partial-base64-marker'
  for (const status of [200, 502]) {
    await assert.rejects(() => requestProviderImage({
      ...imageBase,
      fetchImpl: async () => new Response(`{"b64_json":"${privateData}`, { status }),
    }), error => {
      assert.equal(error.message.includes(privateData), false)
      assert.match(error.message, status === 200 ? /invalid JSON/u : /HTTP 502/u)
      return true
    })
  }
})

test('image JSON error envelopes fail even with HTTP 200', async () => {
  await assert.rejects(() => requestProviderImage({
    ...imageBase,
    fetchImpl: async () => Response.json({ error: { code: 'blocked', message: 'Rejected secret-key' } }),
  }), error => {
    assert.equal(error.code, 'blocked')
    assert.match(error.message, /Rejected \[redacted\]/u)
    return true
  })
})

test('SSE parses split UTF-8, CRLF, comments and multiline data incrementally', async () => {
  const wire = ': heartbeat\r\nevent: image_generation.partial_image\r\ndata: {"partial_image_index":0,\r\ndata: "b64_json":"AAEC","note":"雪山"}\r\n\r\n'
    + 'event: image_generation.completed\r\ndata: {"b64_json":"Bwg="}\r\n\r\ndata: [DONE]\r\n\r\n'
  const stream = chunkedResponse([...encoder.encode(wire)].map(byte => Uint8Array.of(byte)), { close: false })
  const seen = []
  const result = await imageRequest(stream, {
    onEvent: async event => {
      const pulls = stream.state.pulls
      await Promise.resolve()
      await Promise.resolve()
      assert.equal(stream.state.pulls, pulls, 'await callback before reading more bytes')
      seen.push(event)
    },
  })
  assert.deepEqual(seen, [
    { type: 'image_generation.partial_image', partial_image_index: 0, b64_json: 'AAEC', note: '雪山' },
    completed,
  ])
  assert.deepEqual(result.value, { events: [completed] })
  assert.equal(result.response, stream.response)
  assert.equal(stream.state.cancelled, true)
  assert.equal(stream.body.locked, false)
})

test('SSE accepts a final completed frame without a blank line', async () => {
  const event = { type: 'image_edit.completed', b64_json: 'AAEC' }
  const stream = chunkedResponse([`data: ${JSON.stringify(event)}`])
  const result = await imageRequest(stream)
  assert.deepEqual(result.value, { events: [event] })
  assert.equal(stream.body.locked, false)
})

test('SSE stops at DONE without waiting for EOF or parsing trailing bytes', async () => {
  const stream = chunkedResponse([eventFrame(completed) + 'data: [DONE]\n\ndata: invalid-json\n\n'], {
    close: false,
    onCancel: () => new Promise(() => {}),
  })
  const result = await imageRequest(stream)
  assert.deepEqual(result.value.events, [completed])
  assert.equal(stream.state.pulls, 1)
  assert.equal(stream.state.cancelled, true)
  assert.equal(stream.body.locked, false)
})

test('SSE keeps all completed events and discards partial events from its result', async () => {
  const partial = { type: 'image_generation.partial_image', b64_json: 'AAEC' }
  const second = { ...completed, b64_json: 'Cgs=' }
  const stream = chunkedResponse([eventFrame(partial), eventFrame(completed), eventFrame(second)])
  const seen = []
  const result = await imageRequest(stream, { onEvent: event => { seen.push(event) } })
  assert.deepEqual(seen, [partial, completed, second])
  assert.deepEqual(result.value.events, [completed, second])
})

test('SSE JSON errors cancel and release without exposing partial Base64', async () => {
  const privateData = 'private-partial-base64-marker'
  const stream = chunkedResponse([`data: {"type":"image_generation.partial_image","b64_json":"${privateData}\n\n`], { close: false })
  await rejectsWithReleasedReader(stream, {}, error => {
    assert.match(error.message, /invalid JSON/u)
    assert.equal(error.message.includes(privateData), false)
    assert.equal(stream.state.cancelled, true)
    return true
  })
})

test('SSE error frames retain structured code, redact secrets and cancel the stream', async () => {
  const stream = chunkedResponse(['event: error\ndata: {"error":{"message":"Rejected secret-key","code":"blocked"},"b64_json":"private-base64"}\n\n'], { close: false })
  await rejectsWithReleasedReader(stream, {}, error => {
    assert.equal(error.code, 'blocked')
    assert.match(error.message, /Rejected \[redacted\]/u)
    assert.equal(error.message.includes('private-base64'), false)
    assert.equal(stream.state.cancelled, true)
    return true
  })
})

test('SSE typed errors are errors even without event headers', async () => {
  const stream = chunkedResponse([eventFrame({ type: 'error', message: 'Failed', code: 'bad_image' })], { close: false })
  await rejectsWithReleasedReader(stream, {}, error => {
    assert.equal(error.code, 'bad_image')
    assert.match(error.message, /Failed/u)
    return true
  })
})

test('SSE requires a completed event on EOF and DONE', async () => {
  for (const end of ['', 'data: [DONE]\n\n']) {
    const stream = chunkedResponse([eventFrame({ type: 'image_generation.partial_image', b64_json: 'AAEC' }) + end])
    await rejectsWithReleasedReader(stream, {}, /without a completed event/u)
  }
})

test('SSE rejects JSON values that are not event objects', async () => {
  const stream = chunkedResponse(['data: []\n\n'], { close: false })
  await rejectsWithReleasedReader(stream, {}, /non-object image stream event/u)
  assert.equal(stream.state.cancelled, true)
})

test('image response content-length limit cancels before reading', async () => {
  const stream = chunkedResponse([eventFrame(completed)], { headers: { 'content-length': '1025' } })
  await rejectsWithReleasedReader(stream, {}, /exceeds the 1024-byte limit/u)
  assert.equal(stream.state.pulls, 0)
  assert.equal(stream.state.cancelled, true)
})

test('SSE enforces cumulative byte limits, counting UTF-8 bytes', async () => {
  const wire = eventFrame({ type: 'image_generation.completed', note: '雪'.repeat(12) })
  const chunks = [...encoder.encode(wire)].map(byte => Uint8Array.of(byte))
  const stream = chunkedResponse(chunks, { close: false })
  await rejectsWithReleasedReader(stream, { maxResponseBytes: wire.length }, /byte limit/u)
  assert.equal(stream.state.cancelled, true)
})

test('image JSON streaming bodies enforce cumulative limits and release readers', async () => {
  const stream = chunkedResponse(['{"data":', '[1,2,3]}'])
  await rejectsWithReleasedReader(stream, { stream: false, maxResponseBytes: 8 }, /exceeds the 8-byte limit/u)
  assert.equal(stream.state.cancelled, true)
})

test('aborting a pending SSE read preserves the reason and releases immediately', async () => {
  const controller = new AbortController()
  const reason = new Error('stop image request')
  const stream = chunkedResponse([], {
    close: false,
    onPull: () => queueMicrotask(() => controller.abort(reason)),
    onCancel: () => new Promise(() => {}),
  })
  await rejectsWithReleasedReader(stream, { signal: controller.signal }, error => {
    assert.equal(error, reason)
    assert.equal(stream.state.cancelled, true)
    assert.equal(stream.state.reason, reason)
    return true
  })
})

test('the image deadline covers the entire response stream', async () => {
  const controller = new AbortController()
  const guard = setTimeout(() => controller.abort(new Error('test deadline guard')), 250)
  const stream = chunkedResponse([eventFrame({ type: 'image_generation.partial_image', b64_json: 'AAEC' })], { close: false })
  try {
    await rejectsWithReleasedReader(stream, { timeoutMs: 15, signal: controller.signal }, error => {
      assert.equal(error.name, 'TimeoutError')
      assert.equal(stream.state.cancelled, true)
      return true
    })
  } finally { clearTimeout(guard) }
})

test('aborting an event callback releases the reader but waits for its side effects', async () => {
  const controller = new AbortController()
  const reason = new Error('stop callback')
  const stream = chunkedResponse([eventFrame(completed)], { close: false })
  let callbackStarted
  let finishCallback
  const started = new Promise(resolve => { callbackStarted = resolve })
  const callback = new Promise(resolve => { finishCallback = resolve })
  let settled = false
  let saved = false
  const pending = imageRequest(stream, {
    signal: controller.signal,
    onEvent: async () => {
      callbackStarted()
      await callback
      saved = true
    },
  })
  pending.then(() => { settled = true }, () => { settled = true })
  await started
  controller.abort(reason)
  await new Promise(resolve => setImmediate(resolve))
  try {
    assert.equal(stream.state.cancelled, true)
    assert.equal(stream.body.locked, false, 'release network reader while the callback settles')
    assert.equal(settled, false, 'do not finish the tool while attachment storage still runs')
    assert.equal(saved, false)
  } finally {
    finishCallback()
    await assert.rejects(() => pending, error => error === reason)
  }
  assert.equal(saved, true)
})

test('the image deadline waits for an already-started event callback to finish', async () => {
  const stream = chunkedResponse([eventFrame(completed)], { close: false })
  let callbackStarted
  let finishCallback
  let deadlineElapsed
  const started = new Promise(resolve => { callbackStarted = resolve })
  const callback = new Promise(resolve => { finishCallback = resolve })
  const deadline = new Promise(resolve => { deadlineElapsed = resolve })
  const controller = new AbortController()
  const guard = setTimeout(() => controller.abort(new Error('test deadline guard')), 250)
  let settled = false
  const pending = imageRequest(stream, {
    timeoutMs: 15,
    signal: controller.signal,
    fetchImpl: async (_url, init) => {
      init.signal.addEventListener('abort', () => deadlineElapsed(init.signal.reason), { once: true })
      return stream.response
    },
    onEvent: async () => { callbackStarted(); await callback },
  })
  pending.then(() => { settled = true }, () => { settled = true })
  try {
    await started
    const reason = await deadline
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(reason.name, 'TimeoutError')
    assert.equal(stream.state.cancelled, true)
    assert.equal(stream.body.locked, false)
    assert.equal(settled, false)
  } finally {
    finishCallback()
    await assert.rejects(() => pending, error => error.name === 'TimeoutError')
    clearTimeout(guard)
  }
})

test('event callback failures cancel and release without another request', async () => {
  const stream = chunkedResponse([eventFrame(completed)], { close: false })
  await rejectsWithReleasedReader(stream, { onEvent: async () => { throw new Error('cannot save image') } }, /cannot save image/u)
  assert.equal(stream.state.cancelled, true)
  assert.equal(stream.state.pulls, 1)
})

test('image request recognizes JSON and multipart stream fields', async () => {
  const form = new FormData()
  form.append('prompt', 'draw')
  form.append('stream', 'true')
  for (const body of [{ prompt: 'draw', stream: true }, form]) {
    let captured
    const result = await requestProviderImage({
      ...imageBase, body,
      fetchImpl: async (_url, init) => {
        captured = init
        return chunkedResponse([eventFrame(completed)]).response
      },
    })
    assert.equal(captured.headers.get('accept'), 'text/event-stream')
    assert.deepEqual(result.value.events, [completed])
  }
})

test('image fetch and response-read errors are credential-redacted', async () => {
  await assert.rejects(() => requestProviderImage({
    ...imageBase,
    fetchImpl: async () => { throw new Error('network failed secret-key') },
  }), error => {
    assert.match(error.message, /network failed \[redacted\]/u)
    return true
  })
  const stream = chunkedResponse([], { onPull: (_index, controller) => controller.error(new Error('stream failed secret-key')) })
  await rejectsWithReleasedReader(stream, {}, error => {
    assert.match(error.message, /stream failed \[redacted\]/u)
    return true
  })
})

test('already aborted image requests never call fetch', async () => {
  const controller = new AbortController()
  const reason = new Error('already stopped')
  controller.abort(reason)
  let requests = 0
  await assert.rejects(() => requestProviderImage({
    ...imageBase, signal: controller.signal,
    fetchImpl: async () => { requests++; return Response.json({ data: [] }) },
  }), error => error === reason)
  assert.equal(requests, 0)
})

test('image errors redact credentials before truncating long messages', async () => {
  const secret = 'super-sensitive-credential-value'
  await assert.rejects(() => requestProviderImage({
    ...imageBase, credential: { value: secret }, maxResponseBytes: 4096,
    fetchImpl: async () => Response.json({ error: { message: 'x'.repeat(990) + secret } }, { status: 400 }),
  }), error => {
    assert.equal(error.message.includes('super-sens'), false)
    assert.equal(error.message.includes('[redacted]'), true)
    return true
  })
})

test('SSE error headers without data are not silently ignored', async () => {
  const stream = chunkedResponse([eventFrame(completed) + 'event: image_generation.error\n\n'], { close: false })
  await rejectsWithReleasedReader(stream, {}, /image stream error/u)
  assert.equal(stream.state.cancelled, true)
})

test('SSE passes future completed event formats through unchanged', async () => {
  const event = { type: 'future_image.completed', output_format: 'gif', animation: { frames: 3 }, b64_json: 'not-decoded-by-transport' }
  const stream = chunkedResponse([eventFrame(event)])
  const seen = []
  const result = await imageRequest(stream, { onEvent: value => { seen.push(value) } })
  assert.deepEqual(result.value, { events: [event] })
  assert.deepEqual(seen, [event])
})

test('streaming requests detect JSON error envelopes and JSON protocol mismatches', async () => {
  for (const errorResponse of [true, false]) {
    await assert.rejects(() => requestProviderImage({
      ...imageBase, stream: true,
      fetchImpl: async () => Response.json(errorResponse ? { error: { code: 'blocked', message: 'Rejected secret-key' } } : { data: [] }),
    }), error => {
      if (errorResponse) {
        assert.equal(error.code, 'blocked')
        assert.match(error.message, /Rejected \[redacted\]/u)
      } else assert.match(error.message, /JSON instead of an image event stream/u)
      return true
    })
  }
})

test('cancellation of a custom fetch cancels a response that arrives later', async () => {
  const controller = new AbortController()
  const reason = new Error('stop fetch')
  let deliver
  const pending = requestProviderImage({
    ...imageBase, signal: controller.signal,
    fetchImpl: () => new Promise(resolve => {
      deliver = resolve
      queueMicrotask(() => controller.abort(reason))
    }),
  })
  await assert.rejects(() => pending, error => error === reason)
  const late = chunkedResponse([], { close: false })
  deliver(late.response)
  await Promise.resolve()
  assert.equal(late.state.cancelled, true)
  assert.equal(late.body.locked, false)
})
