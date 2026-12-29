import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Names a browser or worker process may keep. On Windows in any letter case, because
// a copy of its environment holds Path and SystemRoot; elsewhere home is not HOME.
const ALLOWED_ENV = new Set([
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP', 'TMPDIR',
  'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
  'LANG', 'LC_ALL', 'LC_CTYPE',
  'PLAYWRIGHT_BROWSERS_PATH',
])
const allowed = (key, platform) => ALLOWED_ENV.has(platform === 'win32' ? key.toUpperCase() : key)

export function sandboxEnv(source = process.env, platform = process.platform) {
  return Object.fromEntries(Object.entries(source).filter(([key, value]) => typeof value === 'string' && value && allowed(key, platform)))
}

export function keepAllowedEnv(env = process.env) {
  for (const key of Object.keys(env)) {
    if (!allowed(key, process.platform)) delete env[key]
  }
}

// Chromium makes no connection of its own in an approved-origin session: Node
// fetches the approved pages (restrictContext in index.mjs). The resolver rule
// refuses every host, IP addresses too, for all TCP requests. WebRTC sends UDP
// without the resolver, so it has its own switch. Its multicast DNS for .local
// names ignores both, so that feature is off. Chromium obeys only the last
// --disable-features, so this one repeats the list that Playwright gives.
export async function sandboxArgs(allowedOrigin) {
  if (!allowedOrigin) return []
  const { server } = createRequire(import.meta.url)('playwright-core/lib/coreBundle')
  const defaults = await server.createPlaywright({ sdkLanguage: 'javascript' }).chromium.defaultArgs({ headless: true }, false, '')
  return [
    '--host-resolver-rules=MAP * ~NOTFOUND',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    `${defaults.find(arg => arg.startsWith('--disable-features='))},WebRtcHideLocalIpsWithMdns`,
  ]
}

export async function createArtifactDir(root = tmpdir()) {
  return mkdtemp(join(root, 'skillator-bqa-'))
}

export function discardArtifactDir(dir) {
  return dir ? rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) : Promise.resolve()
}
