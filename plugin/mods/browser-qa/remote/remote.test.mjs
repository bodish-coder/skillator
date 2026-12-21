import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createRemoteBrowserService, remoteCdpClientHints } from './service.mjs'

const serviceToken = 'test-service-token-32bytes-long!'

async function withService(options, run) {
  const service = createRemoteBrowserService({ authToken: serviceToken, ...options })
  await service.listen(0)
  try {
    return await run(service)
  } finally {
    await service.close()
  }
}

async function request(baseUrl, path, { method = 'GET', token, body } = {}) {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (body !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(body)
  }
  const response = await fetch(`${baseUrl}${path}`, { method, headers, body })
  const text = await response.text()
  const payload = text ? JSON.parse(text) : null
  return { status: response.status, payload }
}

test('remote CDP client compatibility stub names Playwright connect', () => {
  const hints = remoteCdpClientHints('ws://127.0.0.1:1234/ws')
  assert.match(hints.playwright, /chromium\.connect/)
  assert.equal(hints.wsEndpoint, 'ws://127.0.0.1:1234/ws')
})

test('service refuses unauthenticated session creation', async () => {
  await withService({}, async service => {
    const denied = await request(service.url(), '/v1/sessions', { method: 'POST' })
    assert.equal(denied.status, 401)
    const wrong = await request(service.url(), '/v1/sessions', { method: 'POST', token: 'nope' })
    assert.equal(wrong.status, 401)
  })
})

test('service refuses wrong session token for CDP', async () => {
  let workers = 0
  const spawnWorker = async () => {
    workers += 1
    return {
      pid: workers,
      wsEndpoint: `ws://127.0.0.1:9${workers}/cdp`,
      exited: false,
      async close() {},
    }
  }
  await withService({ spawnWorker }, async service => {
    const created = await request(service.url(), '/v1/sessions', { method: 'POST', token: serviceToken })
    assert.equal(created.status, 201)
    const denied = await request(service.url(), `/v1/sessions/${created.payload.id}/cdp`, { token: 'bad' })
    assert.equal(denied.status, 403)
    const ok = await request(service.url(), `/v1/sessions/${created.payload.id}/cdp`, { token: created.payload.cdp.token })
    assert.equal(ok.status, 200)
    assert.equal(ok.payload.wsEndpoint, 'ws://127.0.0.1:91/cdp')
  })
})

test('session expiry ends CDP access and stops the worker', async () => {
  let closed = false
  const spawnWorker = async () => ({
    pid: 42,
    wsEndpoint: 'ws://127.0.0.1:9242/ws',
    get exited() { return closed },
    async close() { closed = true },
  })
  await withService({ sessionTtlMs: 80, spawnWorker }, async service => {
    const created = await request(service.url(), '/v1/sessions', { method: 'POST', token: serviceToken })
    await delay(120)
    const expired = await request(service.url(), `/v1/sessions/${created.payload.id}/cdp`, {
      token: created.payload.cdp.token,
    })
    assert.equal(expired.status, 410)
    assert.equal(closed, true)
    assert.equal(service.activeSessions, 0)
  })
})

test('deleting a session cleans up its dedicated worker', async () => {
  let closed = false
  const spawnWorker = async () => ({
    pid: 7,
    wsEndpoint: 'ws://127.0.0.1:9243/ws',
    get exited() { return closed },
    async close() { closed = true },
  })
  await withService({ spawnWorker }, async service => {
    const created = await request(service.url(), '/v1/sessions', { method: 'POST', token: serviceToken })
    assert.equal(service.activeSessions, 1)
    const removed = await request(service.url(), `/v1/sessions/${created.payload.id}`, { method: 'DELETE', token: serviceToken })
    assert.equal(removed.status, 204)
    assert.equal(closed, true)
    assert.equal(service.activeSessions, 0)
  })
})