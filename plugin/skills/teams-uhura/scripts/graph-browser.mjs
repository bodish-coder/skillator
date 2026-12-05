import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { LOGIN, redeemBrowserCode, whyAuth } from './graph.mjs'

const authError = (code, message) => Object.assign(new Error(message), { code })
const verifiedState = (params, state) => {
  const values = params.getAll('state')
  if (values.length !== 1) return false
  const incoming = Buffer.from(values[0])
  const expected = Buffer.from(state)
  return incoming.length === expected.length && timingSafeEqual(incoming, expected)
}

function callback(res, status, message) {
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': 'text/plain; charset=utf-8',
    'Referrer-Policy': 'no-referrer',
    Connection: 'close',
  })
  res.end(message)
}

// The listener belongs to this invocation only. Its callback, credentials, and verifier
// have no reason to leave the process or be written to the board's command output.
export async function browserSignIn(g, {
  scope, opener, fetch: f = fetch, now = Date.now, capMs, keepGoing, serverFactory = createServer,
}) {
  const state = randomBytes(32).toString('base64url')
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const deadline = now() + capMs
  const abort = new AbortController()
  let host
  let received = false
  let finish
  const response = new Promise(resolve => { finish = resolve })
  const server = serverFactory((req, res) => {
    if (req.method !== 'GET' || req.headers.host !== host || !/^\/(?:\?|$)/.test(req.url ?? '')) {
      return callback(res, 404, 'This address is reserved for the Skillator sign-in.')
    }
    const u = new URL(req.url, 'http://' + host)
    if (!verifiedState(u.searchParams, state)) return callback(res, 400, 'This sign-in response does not match. Return to the original sign-in tab.')
    if (received || abort.signal.aborted || !keepGoing()) return callback(res, 410, 'This sign-in is no longer active.')
    const codes = u.searchParams.getAll('code')
    const errors = u.searchParams.getAll('error')
    if ((codes.length === 1 && codes[0] && !errors.length) || (errors.length === 1 && errors[0] && !codes.length)) {
      received = true
      callback(res, 200, 'Skillator received the sign-in response. You can close this tab and return to the app.')
      finish(u.searchParams)
    } else {
      callback(res, 400, 'This sign-in response is incomplete.')
    }
  })
  const stop = reason => {
    if (abort.signal.aborted) return
    abort.abort(reason)
    finish(null)
  }
  const watch = setInterval(() => {
    if (!keepGoing()) stop('cancelled')
    else if (now() >= deadline) stop('expired')
  }, 100)
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    }).catch(() => { throw authError('loopback', 'could not start the local browser sign-in listener') })
    if (!keepGoing()) return null
    if (abort.signal.aborted || now() >= deadline) throw authError('expired', 'browser sign-in expired - Connect again')
    host = 'localhost:' + server.address().port
    const redirectUri = 'http://' + host + '/'
    const url = new URL(`${LOGIN}/${encodeURIComponent(g.tenant)}/oauth2/v2.0/authorize`)
    url.search = new URLSearchParams({
      client_id: g.clientId, response_type: 'code', response_mode: 'query', redirect_uri: redirectUri, prompt: 'select_account',
      scope, state, code_challenge_method: 'S256', code_challenge: challenge,
    }).toString()
    if (!opener(url.href)) throw authError('browser', 'could not open the system browser - open the board on a desktop with a default browser')
    const params = await response
    if (!keepGoing()) return null
    if (!params || now() >= deadline) throw authError('expired', 'browser sign-in expired - Connect again')
    if (params.has('error')) {
      // The description can include account details. Only extract Microsoft's numeric
      // error codes so the browser/board never echoes the description supplied by a URL.
      const codes = [...(params.get('error_description') ?? '').matchAll(/\bAADSTS([0-9]{4,9})\b/g)].map(m => Number(m[1]))
      const w = whyAuth({ error: params.get('error') === 'access_denied' ? 'access_denied' : 'browser_error', error_codes: codes })
      throw authError(w.code, w.code === 'auth' ? 'Microsoft refused browser sign-in - check the Entra sign-in logs' : w.message)
    }
    server.close()
    const token = await redeemBrowserCode(g, { code: params.get('code'), verifier, redirectUri, scope }, { fetch: f, now, signal: abort.signal })
    if (!keepGoing()) return null
    if (abort.signal.aborted || now() >= deadline) throw authError('expired', 'browser sign-in expired - Connect again')
    return token
  } catch (e) {
    if (!keepGoing()) return null
    if (abort.signal.reason === 'expired') throw authError('expired', 'browser sign-in expired - Connect again')
    throw e
  } finally {
    clearInterval(watch)
    server.close()
    server.closeAllConnections()
  }
}
