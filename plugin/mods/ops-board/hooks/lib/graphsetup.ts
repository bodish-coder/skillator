// F240: the Graph backfill's part of the Teams setup form (teams-uhura F230), shared by the
// mod (hooks/messagestab.tsx) and the ops app (ops/state.ts). Pure. The values go to
// `team.mjs graph save` on stdin, which checks them again; the sign-in runs as
// `graph signin --start` (the URL and code) then `--wait`. The client secret is masked as
// typed and never drawn back: a saved one is only "set" or "not set".

import type { GraphView } from '../../types'
export type { GraphView }

export type GraphMode = 'delegated' | 'app'
// The form as typed ('' = keep the saved value).
export type GraphValues = { mode: GraphMode; browserSignin: boolean; link: string; tenant: string; clientId: string; secret: string; certPath: string }
// The board's sign-in: a device code or browser prompt while `--wait` runs.
export type GraphSignin = { busy: boolean; url: string | null; code: string | null; message: string | null; browser?: boolean }

// graph.mjs DEFAULT_CLIENT_ID (Microsoft Graph Command Line Tools); a test keeps them equal.
export const DEFAULT_CLIENT_ID = '14d82eec-204b-4c2f-b7e8-296a70dab67e'

export const freshGraph = (v: GraphView | null): GraphValues =>
  ({ mode: v?.mode ?? 'delegated', browserSignin: v?.browserSignin === true, link: '', tenant: '', clientId: '', secret: '', certPath: '' })
export const NO_SIGNIN: GraphSignin = { busy: false, url: null, code: null, message: null }
export const BROWSER_SIGNIN_PROMPT = 'Complete Microsoft sign-in in your browser.'
export const BROWSER_SIGNIN: GraphSignin = { ...NO_SIGNIN, busy: true, browser: true, message: BROWSER_SIGNIN_PROMPT }

const str = (x: unknown) => (typeof x === 'string' ? x : null)
export function parseGraphView(out: string): GraphView | null {
  try {
    const j = JSON.parse(out.trim().split(/\r?\n/).pop() ?? '') as Record<string, unknown>
    if (!j || typeof j !== 'object') return null
    return {
      configured: j.configured === true, missing: str(j.missing), mode: j.mode === 'app' ? 'app' : 'delegated',
      tenant: str(j.tenant) ?? '', clientId: str(j.clientId) ?? '', teamId: str(j.teamId), channelId: str(j.channelId),
      clientSecret: j.clientSecret === true, certPath: str(j.certPath), signedIn: j.signedIn === true,
      ...(j.browserSignin === true ? { browserSignin: true } : {}),
      inbound: j.inbound === 'view' || j.inbound === 'poll' ? j.inbound : 'webhook', outbound: j.outbound === 'graph' ? 'graph' : 'workflow',
    }
  } catch { return null }
}

const switched = (v: GraphValues, view: GraphView | null) => (view?.mode ?? 'delegated') !== v.mode
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const browserProfile = (v: GraphValues): boolean => v.mode === 'delegated' && v.browserSignin

// The board's own checks before saving; team.mjs checks the rest. null = good.
export function graphError(v: GraphValues, view: GraphView | null): string | null {
  const link = v.link.trim()
  if (link && !/^https:\/\/\S+$/.test(link)) return 'channel link: paste Teams\' Get link to channel (https://teams.microsoft.com/l/channel/...)'
  if (browserProfile(v)) {
    const tenant = v.tenant.trim() || (!switched(v, view) ? view?.tenant : '') || ''
    const clientId = v.clientId.trim() || (!switched(v, view) ? view?.clientId : '') || ''
    if (!GUID.test(tenant)) return 'Enter the Directory (tenant) ID from Entra App registrations.'
    if (!GUID.test(clientId) || clientId.toLowerCase() === DEFAULT_CLIENT_ID) return 'Enter the Application (client) ID from Entra App registrations.'
  }
  if (v.mode === 'app') {
    if (!v.clientId.trim() && switched(v, view)) return 'client id: app mode needs the app registration\'s client id'
    if (v.secret.trim() && v.certPath.trim()) return 'app mode: a client secret or a certificate path, not both'
  }
  return null
}

// The JSON `graph save` reads on stdin. Switching to delegated with nothing typed takes the
// delegated defaults back (tenant 'organizations' unless the link carries one, the public
// client id), as `graph setup` does; a certificate drops a saved secret and the other way round.
export function graphJson(v: GraphValues, view: GraphView | null): string {
  const o: Record<string, unknown> = { mode: v.mode }
  const link = v.link.trim(), tenant = v.tenant.trim(), clientId = v.clientId.trim()
  if (v.mode === 'delegated' && (v.browserSignin || view?.browserSignin)) o.browserSignin = v.browserSignin
  if (link) o.link = link
  if (tenant) o.tenant = tenant
  else if (v.mode === 'delegated' && switched(v, view) && !v.browserSignin && !link) o.tenant = 'organizations'
  if (clientId) o.clientId = clientId
  else if (v.mode === 'delegated' && switched(v, view) && !v.browserSignin) o.clientId = DEFAULT_CLIENT_ID
  if (v.mode === 'app') {
    if (v.certPath.trim()) { o.certPath = v.certPath.trim(); o.clearSecret = true }
    else if (v.secret.trim()) { o.clientSecret = v.secret.trim(); o.clearCert = true }
  }
  return JSON.stringify(o)
}

// The lines the form draws for each field: the secret as bullets, or set / not set.
export const secretShown = (v: GraphValues, view: GraphView | null): string =>
  v.secret ? '•'.repeat([...v.secret].length) : view?.mode === 'app' && view.clientSecret ? '(saved - type to replace)' : '(not set)'
export const linkShown = (v: GraphValues, view: GraphView | null): string =>
  v.link ? v.link : view?.channelId ? '(saved - paste to replace)' : '(not set - Teams: ... on the channel > Get link to channel)'
export const tenantShown = (v: GraphValues, view: GraphView | null): string =>
  v.tenant ? v.tenant : !switched(v, view) && view?.tenant ? `(${view.tenant})` : v.mode === 'delegated' ? '(organizations, or from the link)' : '(your tenant id, or from the link)'
export const clientShown = (v: GraphValues, view: GraphView | null): string =>
  v.clientId ? v.clientId : !switched(v, view) && view?.clientId ? `(${view.clientId})` : v.mode === 'delegated' ? `(${DEFAULT_CLIENT_ID})` : '(the app registration\'s client id)'
export const certShown = (v: GraphValues, view: GraphView | null): string =>
  v.certPath ? v.certPath : view?.mode === 'app' && view.certPath ? `(${view.certPath})` : '(none - or a PEM path instead of a secret)'

// One line: configured or what is missing, the mode, signed in.
export function graphStatus(view: GraphView | null): string {
  if (!view) return 'Graph backfill: status not read yet'
  if (!view.configured && view.signedIn && view.mode === 'delegated' && !view.channelId) return 'Graph backfill: signed in · Connect Teams to choose a channel'
  if (!view.configured) return `Graph backfill: not set up - ${view.missing ?? 'settings missing'}`
  return `Graph backfill: configured · ${view.mode} · ${view.mode === 'app' ? 'app credentials saved' : view.signedIn ? 'signed in' : 'not signed in'} · in: ${{ view: 'board open', poll: 'every minute', webhook: 'webhook' }[view.inbound]} · out: ${view.outbound === 'graph' ? 'Graph' : 'Workflows'}`
}

// `graph signin --start | --wait | --cancel` say key=value lines (never a token or the device code).
export type SigninOut = { result: string | null; url: string | null; code: string | null; why: string | null }
export function parseSignin(out: string): SigninOut {
  const kv: Record<string, string> = Object.create(null)
  for (const l of out.split(/\r?\n/)) {
    const m = /^(result|url|code|why|expires)=(.*)$/.exec(l)
    if (m) kv[m[1]!] = m[2]!.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, 300)
  }
  const url = kv.url && /^https:\/\/[A-Za-z0-9./-]+$/.test(kv.url) ? kv.url : null
  const code = kv.code && /^[A-Za-z0-9-]{4,20}$/.test(kv.code) ? kv.code : null
  return { result: kv.result ?? null, url, code, why: kv.why ?? null }
}

export const signinPrompt = (url: string, code: string) => `Open ${url} and enter the code ${code} - waiting for the sign-in…`
