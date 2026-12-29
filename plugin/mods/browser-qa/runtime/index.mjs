import { chromium } from 'playwright'
import { captureAriaRefs, refSelector } from './aria-refs.mjs'
import { createArtifactDir, discardArtifactDir, sandboxArgs, sandboxEnv } from './sandbox.mjs'

function boundedInteger(value, name, maximum) {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new RangeError(`${name} must be an integer between 1 and ${maximum}`)
  }
  return value
}

function httpUrl(value) {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new TypeError('Browser QA requires an HTTP or HTTPS URL without credentials')
  }
  return url
}

function cancellationError(signal) {
  return new Error('Browser QA session cancelled', { cause: signal.reason })
}

function awaitOrAbort(pending, signal) {
  const aborted = () => signal.reason
  if (signal.aborted) return Promise.reject(aborted())
  return new Promise((resolve, reject) => {
    const stop = () => reject(aborted())
    signal.addEventListener('abort', stop, { once: true })
    pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}

async function restrictContext(context, origin, timeout) {
  // Playwright routing does not see every hop after a redirect. Fetch the first
  // response without following redirects and block redirects in isolated mode.
  await context.route('**/*', async route => {
    let response
    try {
      const url = new URL(route.request().url())
      if (url.origin !== origin) {
        await route.abort('blockedbyclient')
        return
      }
      response = await route.fetch({ maxRedirects: 0, timeout })
      if (response.status() >= 300 && response.status() < 400) {
        await route.abort('blockedbyclient')
        return
      }
      await route.fulfill({ response })
    } catch {
      // A deadline or context close can invalidate both the request and its route.
      await route.abort('failed').catch(() => {})
    } finally {
      await response?.dispose().catch(() => {})
    }
  })
  await context.routeWebSocket('**/*', socket => socket.close().catch(() => {}))
}

function createSession(options, callerSignal, release) {
  const { allowedOrigin, actionTimeoutMs, launchTimeoutMs, sessionTtlMs, browserEnv, artifactRoot } = options
  const lifecycle = new AbortController()
  const signal = lifecycle.signal
  let browser
  let artifactDir
  let shutdown
  let busy = false
  let stuck   // why the browser did not close: it says more than the folder that it holds

  function close(reason = new Error('Browser QA session closed')) {
    if (shutdown) return shutdown
    shutdown = Promise.resolve().then(async () => {
      if (!browser) await startup.catch(() => {})
      await browser?.close()
    }).catch(error => { stuck = error; throw error }).finally(() => {
      clearTimeout(expiry)
      callerSignal?.removeEventListener('abort', cancel)
      const dir = artifactDir
      artifactDir = undefined
      // A folder that stays holds downloads. runtime.close() tells it too, for a session that ended by itself.
      return discardArtifactDir(dir).catch(error => { options.notRemoved.push(error); if (!stuck) throw error }).finally(release)
    })
    lifecycle.abort(reason)
    return shutdown
  }

  function closeInBackground(reason) {
    void close(reason).catch(() => {})
  }

  const cancel = () => closeInBackground(cancellationError(callerSignal))
  const expiry = setTimeout(() => closeInBackground(new Error('Browser QA session expired')), sessionTtlMs)
  expiry.unref()
  callerSignal?.addEventListener('abort', cancel, { once: true })

  const startup = Promise.resolve().then(async () => {
    signal.throwIfAborted()
    artifactDir = await createArtifactDir(artifactRoot)
    // If this fails, open() closes the session, and that removes the folder.
    browser = await chromium.launch({
      headless: true,
      chromiumSandbox: true,
      timeout: Math.min(launchTimeoutMs, sessionTtlMs),
      env: sandboxEnv(browserEnv),
      args: await sandboxArgs(allowedOrigin),
      downloadsPath: artifactDir,
    })
    signal.throwIfAborted()
    browser.once('disconnected', () => closeInBackground(new Error('Browser QA browser disconnected')))
    const context = await browser.newContext({
      acceptDownloads: false,
      ...(allowedOrigin ? { serviceWorkers: 'block' } : {}),
    })
    if (allowedOrigin) await restrictContext(context, allowedOrigin, actionTimeoutMs)
    const page = await context.newPage()
    signal.throwIfAborted()

    async function action(work) {
      signal.throwIfAborted()
      if (busy) throw new Error('Browser QA session already has an action in progress')
      busy = true
      try {
        return await awaitOrAbort(Promise.resolve().then(work), signal)
      } catch (error) {
        await close(error).catch(() => {})
        throw error
      } finally {
        busy = false
      }
    }

    const timeout = actionTimeoutMs
    /** @type {Record<string, string>} */
    let refMap = {}
    return Object.freeze({
      async goto(value) {
        const url = httpUrl(value)
        if (allowedOrigin && url.origin !== allowedOrigin) {
          throw new Error('Browser QA navigation outside the approved origin')
        }
        const response = await action(() => page.goto(url.href, { waitUntil: 'domcontentloaded', timeout }))
        return { url: page.url(), status: response?.status() ?? null }
      },
      click: selector => action(() => page.locator(selector).click({ timeout })),
      clickRef: ref => action(() => page.locator(refSelector(ref, refMap)).click({ timeout })),
      fill: (selector, value) => action(() => page.locator(selector).fill(value, { timeout })),
      text: selector => action(() => page.locator(selector).innerText({ timeout })),
      async ariaSnapshot() {
        const snap = await action(() => captureAriaRefs(page))
        refMap = snap.refs
        return snap.text
      },
      screenshot: () => action(() => page.screenshot({ timeout })),
      close: () => close(),
    })
  })

  return { ready: awaitOrAbort(startup, signal), close }
}

/**
 * Browser processes and their fresh contexts are disposable. Chromium's sandbox
 * stays on. The browser receives an allowlisted environment, never inherited
 * secrets. With an approved origin, routing fetches that origin from Node, and
 * Chromium itself can open no connection. Download files are removed when the session closes.
 * A separate trust boundary still needs its own worker process.
 */
export function createBrowserRuntime({
  maxSessions = 2,
  sessionTtlMs = 30000,
  actionTimeoutMs = 5000,
  launchTimeoutMs = 10000,
  browserEnv,
  allowedOrigin,
  artifactRoot,
} = {}) {
  boundedInteger(maxSessions, 'maxSessions', 32)
  boundedInteger(sessionTtlMs, 'sessionTtlMs', 3600000)
  boundedInteger(actionTimeoutMs, 'actionTimeoutMs', 3600000)
  boundedInteger(launchTimeoutMs, 'launchTimeoutMs', 3600000)
  if (allowedOrigin !== undefined) {
    const url = httpUrl(allowedOrigin)
    if (url.origin !== allowedOrigin || url.protocol !== 'http:' || url.hostname !== '127.0.0.1') {
      throw new TypeError('allowedOrigin must be a canonical http://127.0.0.1 origin')
    }
  }
  const options = { sessionTtlMs, actionTimeoutMs, launchTimeoutMs, browserEnv, allowedOrigin, artifactRoot, notRemoved: [] }
  const sessions = new Set()
  let shutdown
  return Object.freeze({
    get activeCount() { return sessions.size },
    async open({ signal } = {}) {
      if (shutdown) throw new Error('Browser QA runtime closed')
      if (signal?.aborted) throw cancellationError(signal)
      if (sessions.size >= maxSessions) throw new Error('Browser QA session limit reached')
      const session = createSession(options, signal, () => sessions.delete(session))
      sessions.add(session)
      try {
        return await session.ready
      } catch (error) {
        await session.close(error).catch(() => {})
        throw error
      }
    },
    close() {
      shutdown ??= Promise.allSettled([...sessions].map(session => session.close())).then(results => {
        const errors = [...new Set([...results.filter(result => result.status === 'rejected').map(result => result.reason), ...options.notRemoved])]
        if (errors.length) throw new AggregateError(errors, 'Could not close all browser QA sessions')
      })
      return shutdown
    },
  })
}
