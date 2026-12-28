import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Names a browser or worker process may keep, in any letter case, because a copy
// of a Windows environment holds Path and SystemRoot.
const ALLOWED_ENV = new Set([
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP', 'TMPDIR',
  'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
  'LANG', 'LC_ALL', 'LC_CTYPE',
  'PLAYWRIGHT_BROWSERS_PATH',
])
const allowed = key => ALLOWED_ENV.has(key.toUpperCase())
const SECRET_ENV = /(?:^|_)(?:SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|API_KEY|APIKEY)(?:_|$)|^(?:AWS_|GITHUB_|GH_|NPM_|ANTHROPIC_|OPENAI_)/i

export function sandboxEnv(source = process.env) {
  return Object.fromEntries(Object.entries(source).filter(([key, value]) => typeof value === 'string' && value && allowed(key)))
}

export function keepAllowedEnv(env = process.env) {
  for (const key of Object.keys(env)) {
    if (!allowed(key)) delete env[key]
  }
}

// Removes only names that look like a secret, for a process that needs the rest
// of its environment. To keep unknown names out, use the allowlist above.
export function stripInheritedSecrets(env = process.env) {
  for (const key of Object.keys(env)) {
    if (SECRET_ENV.test(key)) delete env[key]
  }
  return env
}

// Chromium makes no connection of its own in an approved-origin session: Node
// fetches the approved pages (restrictContext in index.mjs). The resolver rule
// refuses every host, IP addresses too, for all TCP requests. WebRTC sends UDP
// without the resolver, so it has its own switch.
export function sandboxArgs(allowedOrigin) {
  return allowedOrigin ? ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'] : []
}

export async function createArtifactDir(root = tmpdir()) {
  return mkdtemp(join(root, 'skillator-bqa-'))
}

export function discardArtifactDir(dir) {
  return dir ? rm(dir, { recursive: true, force: true }) : Promise.resolve()
}
