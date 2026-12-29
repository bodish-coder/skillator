import { once } from 'node:events'
import { createServer } from 'node:http'
import { sandboxEnv } from '../runtime/sandbox.mjs'

const fixturePath = /^\/(?:[A-Za-z0-9._~-]+\/)*[A-Za-z0-9._~-]*$/
const actions = new Set(['goto', 'click', 'fill', 'text', 'screenshot'])
const maxFixtureBytes = 256 * 1024

function validPath(path) {
  return typeof path === 'string' && fixturePath.test(path) && !path.split('/').some(part => part === '.' || part === '..')
}

export function validateJob(job) {
  if (!job || !job.pages || typeof job.pages !== 'object' || Array.isArray(job.pages) || !Array.isArray(job.actions)) {
    throw new Error('Provide an object with local pages and an actions array.')
  }
  const pages = new Map(Object.entries(job.pages))
  if (!pages.size || pages.size > 20 || !job.actions.length || job.actions.length > 25) throw new Error('Job exceeds fixture or action limits.')
  let bytes = 0
  for (const [path, body] of pages) {
    if (!validPath(path) || typeof body !== 'string') throw new Error('Provide each fixture as HTML at a local path.')
    bytes += Buffer.byteLength(body)
  }
  if (bytes > maxFixtureBytes) throw new Error('Fixture HTML is too large.')
  for (const action of job.actions) {
    if (!action || !actions.has(action.type)) throw new Error('Unsupported browser action.')
    if (action.type === 'goto' && !pages.has(action.path)) throw new Error('Navigation must target a page in this job.')
    if (['click', 'fill', 'text'].includes(action.type) && (typeof action.selector !== 'string' || !action.selector || action.selector.length > 512)) {
      throw new Error('Provide a selector of at most 512 characters.')
    }
    if (action.type === 'fill' && (typeof action.value !== 'string' || action.value.length > 4096)) throw new Error('Fill text is too long or missing.')
  }
  return pages
}

export async function runJob(job, createRuntime) {
  const pages = validateJob(job)
  const server = createServer((request, response) => {
    const body = request.method === 'GET' ? pages.get(request.url.split('?')[0]) : undefined   // a form adds a query
    response.writeHead(body === undefined ? 404 : 200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
    response.end(body)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = `http://127.0.0.1:${server.address().port}`
  let runtime
  try {
    runtime = createRuntime({
      maxSessions: 1, sessionTtlMs: 20_000, actionTimeoutMs: 3000, launchTimeoutMs: 8000,
      allowedOrigin: origin,
      browserEnv: sandboxEnv({ PATH: '/usr/local/bin:/usr/bin:/bin', HOME: '/tmp', LANG: 'C.UTF-8', PLAYWRIGHT_BROWSERS_PATH: '/ms-playwright', AWS_SECRET_ACCESS_KEY: 'drop', GITHUB_TOKEN: 'drop' }),
    })
    const browser = await runtime.open()
    const results = []
    for (const action of job.actions) {
      switch (action.type) {
        case 'goto': await browser.goto(`${origin}${action.path}`); break
        case 'click': await browser.click(action.selector); break
        case 'fill': await browser.fill(action.selector, action.value); break
        case 'text': results.push({ text: (await browser.text(action.selector))?.slice(0, 8192) ?? '' }); break
        case 'screenshot': {
          const image = await browser.screenshot()
          if (image.length > 2 * 1024 * 1024 || results.some(result => result.png)) throw new Error('A job can return one screenshot of at most 2 MiB.')
          results.push({ png: image.toString('base64') })
          break
        }
      }
    }
    return results
  } finally {
    // the results, or the first error, count more than a failed cleanup
    try { await runtime?.close() } catch (error) { console.error(`Cleanup failed: ${String(error.message).split('\n', 1)[0]}`) } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
  }
}
