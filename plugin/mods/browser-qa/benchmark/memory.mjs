import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)
const options = { timeout: 2_000, windowsHide: true }
// By its full path: Windows looks for a bare name in the current folder first.
const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const windowsCommand = 'Get-CimInstance Win32_Process -ErrorAction Stop | ForEach-Object { '
  + '"$($_.ProcessId) $($_.ParentProcessId) $([math]::Floor($_.WorkingSetSize / 1024))" }'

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

export function sampleMemory(pid) {
  let peakKiB = 0
  let samples = 0
  let failure
  let pending
  function sample() {
    pending = (async () => {
      try {
        peakKiB = Math.max(peakKiB, sumTree(await processRows(), pid))
        samples++
      } catch (error) {
        failure ??= (error.stderr?.trim() || error.message).split('\n')[0].trim()
      } finally {
        pending = undefined
      }
    })()
    return pending
  }
  const intervalMs = process.platform === 'win32' ? 500 : 100
  const timer = setInterval(() => {
    if (!pending) sample()
  }, intervalMs)
  return {
    async capture() {
      await (pending ?? sample())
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
      }
    },
  }
}
