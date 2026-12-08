import { networkInterfaces } from 'node:os'
import { stripInheritedSecrets } from '../runtime/sandbox.mjs'
import { runJob } from './job.mjs'

stripInheritedSecrets()
const { createBrowserRuntime } = await import('../runtime/index.mjs')

const maxInputBytes = 768 * 1024

try {
  if (process.platform !== 'linux' || !process.getuid?.() || Object.values(networkInterfaces()).flat().some(address => !address.internal)) {
    throw new Error('The fixture worker needs a non-root Linux container with networking disabled.')
  }
  const deadline = setTimeout(() => {
    console.error('Browser job exceeded its overall deadline.')
    process.exit(1)
  }, 35_000)
  try {
    const chunks = []
    let size = 0
    for await (const chunk of process.stdin) {
      size += chunk.length
      if (size > maxInputBytes) throw new Error('Browser job input is too large.')
      chunks.push(chunk)
    }
    const job = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    process.stdout.write(JSON.stringify({ results: await runJob(job, createBrowserRuntime) }) + '\n')
  } finally {
    clearTimeout(deadline)
  }
} catch (error) {
  console.error(String(error.message).split('\n', 1)[0])
  process.exitCode = 1
}
