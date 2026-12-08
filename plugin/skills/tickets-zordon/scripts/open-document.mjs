import { spawn } from 'node:child_process'
import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const documentFile = /\.(?:md|markdown|html?|pdf|svg|png|jpe?g|webp)$/i

async function openDocument(path, checkOnly = false) {
  if (!path || isAbsolute(path) || /[\\:\x00-\x1f\x7f]/.test(path) || path.split('/').includes('..') || !documentFile.test(path)) {
    throw new Error('Choose a document linked inside this workspace.')
  }
  const root = await realpath(process.cwd())
  const file = await realpath(join(root, path)).catch(() => null)
  if (!file) throw new Error('The linked document could not be found.')
  const rel = relative(root, file)
  if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel) || !documentFile.test(file) || !(await stat(file)).isFile()) {
    throw new Error('Choose a document linked inside this workspace.')
  }
  if (checkOnly) return
  const url = pathToFileURL(file).href
  const systemRoot = /^[A-Za-z]:[\\/]/.test(process.env.SystemRoot ?? '') ? process.env.SystemRoot : 'C:/Windows'
  const [program, ...args] = process.platform === 'win32'
    ? [join(systemRoot, 'System32', 'rundll32.exe'), 'url.dll,FileProtocolHandler', url]
    : [process.platform === 'darwin' ? '/usr/bin/open' : '/usr/bin/xdg-open', url]
  await new Promise((resolve, reject) => {
    const child = spawn(program, args, { detached: true, stdio: 'ignore', windowsHide: true })
    child.once('error', () => reject(new Error('Could not open the linked document.')))
    child.once('spawn', () => { child.unref(); resolve() })
  })
}

try {
  const checkOnly = process.argv.length === 4 && process.argv[2] === '--check'
  if (!checkOnly && process.argv.length !== 3) throw new Error('Choose one document to open.')
  await openDocument(process.argv[checkOnly ? 3 : 2], checkOnly)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
