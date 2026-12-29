import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)
// Windows: the query of all processes takes 7 to 12 s on a busy computer.
const options = { timeout: process.platform === 'win32' ? 30_000 : 2_000, windowsHide: true }
// By its full path: Windows looks for a bare name in the current folder first.
const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const windowsCommand = 'Get-CimInstance Win32_Process -ErrorAction Stop | ForEach-Object { '
  + '"$($_.ProcessId) $($_.ParentProcessId) $([math]::Floor($_.WorkingSetSize / 1024))" }'

const MAX_TIMEOUTS = 3   // in a row; then no more 30 s waits for each batch

async function processRows() {
  if (process.platform === 'win32') {
    const result = await execute(powershell, [
      '-NoProfile', '-NonInteractive', '-Command', windowsCommand,
    ], options)
    return result.stdout
  }
  const result = await execute('ps', ['-Ao', 'pid=,ppid=,rss='], options)
  return result.stdout
}

function sumTree(rows, rootPid) {
  const children = new Map()
  let rootRss
  for (const line of rows.trim().split(/\r?\n/u)) {
    const [pid, parent, rss] = line.trim().split(/\s+/u).map(Number)
    if (!Number.isInteger(pid) || !Number.isInteger(parent) || !Number.isFinite(rss)) continue
    if (pid === rootPid) rootRss = rss
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push({ pid, rss })
  }
  if (rootRss === undefined) throw new Error('engine process missing from process snapshot')
  let rss = rootRss
  const pending = [...(children.get(rootPid) ?? [])]
  while (pending.length) {
    const child = pending.pop()
    rss += child.rss
    pending.push(...(children.get(child.pid) ?? []))
  }
  return rss
}

export function sampleMemory(pid, query = processRows) {
  let peakKiB = 0
  let samples = 0
  let failure
  let pending
  let timeouts = 0
  const gaveUp = () => timeouts >= MAX_TIMEOUTS
  function sample() {
    pending = (async () => {
      try {
        peakKiB = Math.max(peakKiB, sumTree(await query(), pid))
        samples++
        timeouts = 0
      } catch (error) {
        timeouts = error.killed === true ? timeouts + 1 : 0
        failure ??= (error.stderr?.trim() || error.message).split('\n')[0].trim()
      } finally {
        pending = undefined
      }
    })()
    return pending
  }
  const intervalMs = process.platform === 'win32' ? 500 : 100
  const timer = setInterval(() => {
    if (!pending && !gaveUp()) sample()
  }, intervalMs)
  return {
    async capture() {
      if (pending || !gaveUp()) await (pending ?? sample())
    },
    async stop() {
      clearInterval(timer)
      await pending
      return {
        metric: process.platform === 'win32' ? 'process-tree working set' : 'process-tree RSS',
        intervalMs,
        samples,
        peakMiB: samples > 0 ? +(peakKiB / 1024).toFixed(2) : null,
        ...(failure && { sampleError: failure }),
        ...(gaveUp() && { samplingStopped: `after ${MAX_TIMEOUTS} queries in a row that reached their time limit` }),
      }
    },
  }
}
