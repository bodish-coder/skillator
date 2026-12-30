import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { networkInterfaces } from 'node:os'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createRemoteBrowserService } from '../remote/service.mjs'
import { createBrowserRuntime } from './index.mjs'
import { sandboxArgs } from './sandbox.mjs'

const self = fileURLToPath(import.meta.url)
const name = 'F255: an approved page sends no packet out of the computer, also not through multicast DNS'
const inside = process.argv[2] === 'inside'

if (!inside) test('F255: the switch against multicast DNS keeps every feature that Playwright turns off', async () => {
  const { server } = createRequire(import.meta.url)('playwright-core/lib/coreBundle')
  const list = args => args.findLast(arg => arg.startsWith('--disable-features='))?.split('=')[1].split(',')   // Chromium takes the last one
  const own = list(await server.createPlaywright({ sdkLanguage: 'javascript' }).chromium.defaultArgs({ headless: true }, false, 'unused'))
  assert.ok(own.length > 1)
  assert.deepEqual(list(await sandboxArgs('http://127.0.0.1:9')), [...own, 'WebRtcHideLocalIpsWithMdns'])
})

// Real multicast must not reach a real network, so this test starts itself again
// in a network namespace that has one interface, with nothing on the other end.
if (!inside) test(name, t => {
  // Without addrgenmode none, the kernel itself sends IPv6 packets.
  const network = 'ip link set lo up && ip link add bqa0 type dummy && ip link set bqa0 addrgenmode none && ip addr add 10.9.9.9/24 dev bqa0 && ip link set bqa0 up && ip route add default dev bqa0'
  const enter = (script, ...args) => spawnSync('unshare', ['-rn', 'sh', '-c', script, 'sh', ...args], {
    encoding: 'utf8', timeout: 240_000, env: { ...process.env, NODE_TEST_CONTEXT: undefined },   // with it, a failure inside gives exit 0
  })
  if (process.platform !== 'linux') return t.skip('it needs a Linux network namespace')
  const ready = enter(network)
  if (ready.status !== 0) return t.skip(`this system gives no private network namespace: ${ready.error?.message ?? ready.stderr.trim()}`)
  // Chromium's sandbox needs a user that is not root.
  const run = enter(`${network} && exec unshare -U --map-user=1000 --map-group=1000 "$@"`, process.execPath, self, 'inside')
  assert.equal(run.status, 0, run.stdout + run.stderr)
})
else test(name, async t => {
  assert.deepEqual(Object.keys(networkInterfaces()).sort(), ['bqa0', 'lo'], 'this is not the private namespace')
  // Packets of any kind on bqa0, and UDP on all interfaces: a name query to a resolver on this computer goes over lo.
  const sent = () => Number(/bqa0:(.*)/.exec(readFileSync('/proc/net/dev', 'utf8'))[1].trim().split(/\s+/)[9])
    + Number(/^Udp: \d.*$/m.exec(readFileSync('/proc/net/snmp', 'utf8'))[0].split(' ')[4])
    + Number(/^Udp6OutDatagrams\s+(\d+)/m.exec(readFileSync('/proc/net/snmp6', 'utf8'))?.[1] ?? 0)
  const query = createSocket('udp4'), none = sent()
  await new Promise((resolve, reject) => query.send('x', 53, '127.0.0.1', error => error ? reject(error) : resolve()))
  query.close()
  assert.ok(sent() > none, 'the control: a query over lo is not counted')
  const joined = () => readFileSync('/proc/net/igmp', 'utf8').includes('FB0000E0')   // 224.0.0.251, multicast DNS
  const html = `<p id="own"></p><p id="seen"></p><script>(async () => {
const one = new RTCPeerConnection(), two = new RTCPeerConnection(), seen = []
one.onicecandidate = two.onicecandidate = event => { if (event.candidate) seen.push(event.candidate.candidate) }
one.createDataChannel('x')
await one.setLocalDescription(await one.createOffer()); await two.setRemoteDescription(one.localDescription)
await two.setLocalDescription(await two.createAnswer()); await one.setRemoteDescription(two.localDescription)
await one.addIceCandidate({ candidate: 'candidate:1 1 udp 2113937151 page-text.local 4000 typ host', sdpMid: '0', sdpMLineIndex: 0 })
setTimeout(() => { document.querySelector('#seen').textContent = 'seen:' + seen.join() + one.localDescription.sdp }, 3000)
document.querySelector('#own').textContent = await (await fetch('/own')).text()
})()</script>`
  const web = createServer((request, response) => {
    if (request.url === '/own') response.end('reached')
    else response.writeHead(200, { 'content-type': 'text/html' }).end(html)
  })
  await new Promise(resolve => web.listen(0, '127.0.0.1', resolve))
  t.after(() => { web.closeAllConnections(); web.close() })
  const origin = `http://127.0.0.1:${web.address().port}`

  async function inRuntime(allowedOrigin, use) {
    const runtime = createBrowserRuntime({ allowedOrigin, sessionTtlMs: 60_000, launchTimeoutMs: 30_000, actionTimeoutMs: 15_000 })
    try {
      const session = await runtime.open()
      await session.goto(origin)
      await use(selector => session.text(selector))
    } finally { await runtime.close() }
  }
  async function inRemote(allowedOrigin, use) {
    const authToken = 'test-service-token-32bytes-long!'
    const service = createRemoteBrowserService({ authToken, sessionTtlMs: 60_000 })
    const base = await service.listen(0)
    try {
      const { cdp } = await (await fetch(`${base}/v1/sessions`, { method: 'POST', headers: { authorization: `Bearer ${authToken}` }, body: JSON.stringify({ allowedOrigin }) })).json()
      const { wsEndpoint } = await (await fetch(cdp.url, { headers: { authorization: `Bearer ${cdp.token}` } })).json()
      const page = await (await chromium.connectOverCDP(wsEndpoint)).newPage()
      await page.goto(origin)
      await use(selector => page.locator(selector).innerText())
    } finally { await service.close() }
  }
  for (const [where, open] of Object.entries({ runtime: inRuntime, remote: inRemote })) await t.test(where, async () => {
    for (const allowedOrigin of [undefined, origin]) {
      const label = `${where}, ${allowedOrigin ? 'limited' : 'control'}`
      await delay(2000)   // the last browser says goodbye to the multicast group
      const before = sent()
      await open(allowedOrigin, async text => {
        let seen = ''
        for (let i = 0; i < 100 && !(seen = await text('#seen')); i++) await delay(100)
        await delay(2000)
        const result = { packets: sent() > before, multicast: joined(), page: await text('#own') }
        assert.match(seen, /seen:/, label)
        assert.deepEqual(result, { packets: !allowedOrigin, multicast: !allowedOrigin, page: 'reached' }, label)
        if (allowedOrigin) assert.doesNotMatch(seen, /10\.9\.9\.9|\.local/, `${label}: the page sees an address of this computer`)
      })
    }
  })
})
