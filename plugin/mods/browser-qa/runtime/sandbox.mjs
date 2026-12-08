import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Names a browser process may keep. Everything else, including inherited
// tokens and cloud credentials, stays in the parent and never reaches Chromium.
const ALLOWED_ENV = [
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP', 'TMPDIR',
  'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
  'LANG', 'LC_ALL', 'LC_CTYPE',
  'PLAYWRIGHT_BROWSERS_PATH',
]
const SECRET_ENV = /(?:^|_)(?:SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|API_KEY|APIKEY)(?:_|$)|^(?:AWS_|GITHUB_|GH_|NPM_|ANTHROPIC_|OPENAI_)/i

export function sandboxEnv(source = process.env) {
  const env = {}
  for (const key of ALLOWED_ENV) {
    const value = source[key]
    if (typeof value === 'string' && value && !SECRET_ENV.test(key)) env[key] = value
  }
  return env
}

export function stripInheritedSecrets(env = process.env) {
  for (const key of Object.keys(env)) {
    if (SECRET_ENV.test(key)) delete env[key]
  }
  return env
}

// Approved-origin sessions cannot resolve a name except the loopback fixture.
export function sandboxArgs(allowedOrigin) {
  return allowedOrigin ? ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] : []
}

export async function createArtifactDir(root = tmpdir()) {
  return mkdtemp(join(root, 'skillator-bqa-'))
}

export function discardArtifactDir(dir) {
  return dir ? rm(dir, { recursive: true, force: true }) : Promise.resolve()
}
