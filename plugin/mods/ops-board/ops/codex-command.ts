import { findExe, norm } from '../hooks/lib/calls'

type CodexCommandOptions = {
  win: boolean
  path?: string
  nodeExe: string | null
  override?: string
  exists(path: string): Promise<boolean>
}

export async function findCodexCommand({ win, path, nodeExe, override, exists }: CodexCommandOptions): Promise<string[] | null> {
  const absoluteLocal = (value: string) => !/[\x00-\x1f\x7f]/.test(value)
    && (win ? /^[A-Za-z]:[\\/]/.test(value) : value.startsWith('/') && !value.startsWith('//'))
  const present = async (candidate: string) => {
    try { return await exists(candidate) } catch { return false }
  }
  if (override !== undefined) {
    if (!absoluteLocal(override) || (win && !/\.(?:exe|m?js)$/i.test(override))) return null
    if (!await present(override)) return null
    if (!/\.m?js$/i.test(override)) return [override]
    return nodeExe ? [nodeExe, override] : null
  }

  const native = await findExe('codex', path, win, present)
  if (native) return [native]
  if (!win || !nodeExe) return null
  for (const raw of (path ?? '').split(';')) {
    const directory = raw.trim().replace(/^"(.*)"$/, '$1')
    if (!absoluteLocal(directory)) continue
    const entry = norm(directory) + '/node_modules/@openai/codex/bin/codex.js'
    if (await present(entry)) return [nodeExe, entry]
  }
  return null
}
