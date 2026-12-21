#!/usr/bin/env node
// F305 — start N servers, wait on ports, run a command, tear down (webapp-testing pattern).
import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import { fileURLToPath } from 'node:url';

const DEFAULT_TIMEOUT_MS = 120_000;

function usage() {
  process.stderr.write(
    `usage: with-server.mjs --port <n> [--port <n> ...] -- <server-cmd...> -- <run-cmd...>\n` +
      `       with-server.mjs selftest\n`,
  );
}

function parseArgv(argv) {
  const ports = [];
  let i = 0;
  while (i < argv.length) {
    const a = argv[i];
    if (a === 'selftest') return { mode: 'selftest' };
    if (a === '--port') {
      const p = Number(argv[++i]);
      if (!Number.isInteger(p) || p < 1 || p > 65535) throw new Error('--port needs 1..65535');
      ports.push(p);
      i++;
      continue;
    }
    if (a === '--') break;
    throw new Error(`unknown arg: ${a}`);
  }
  if (!ports.length) throw new Error('at least one --port is required');
  i++;
  const serverArgv = [];
  while (i < argv.length && argv[i] !== '--') {
    serverArgv.push(argv[i++]);
  }
  if (i >= argv.length) throw new Error('need -- between server command and run command');
  i++;
  const runArgv = argv.slice(i);
  if (!serverArgv.length || !runArgv.length) throw new Error('server and run commands must be non-empty');
  return { mode: 'run', ports, serverArgv, runArgv };
}

function waitForPort(port, host, timeoutMs, signal) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      if (signal?.aborted) {
        reject(signal.reason ?? new Error('aborted'));
        return;
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error(`port ${port} not ready within ${timeoutMs}ms`));
        return;
      }
      const sock = createConnection({ port, host });
      sock.once('connect', () => {
        sock.end();
        resolve();
      });
      sock.once('error', () => {
        sock.destroy();
        setTimeout(tryOnce, 250);
      });
    };
    tryOnce();
  });
}

function runProcess(argv, { signal } = {}) {
  const child = spawn(argv[0], argv.slice(1), {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: process.env,
  });
  const onAbort = () => {
    child.kill('SIGTERM');
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, sig) => {
      signal?.removeEventListener('abort', onAbort);
      if (code === 0) resolve(0);
      else reject(new Error(`exit ${code ?? sig}`));
    });
  });
}

export async function withServer({ ports, serverArgv, runArgv, timeoutMs = DEFAULT_TIMEOUT_MS, signal }) {
  const server = spawn(serverArgv[0], serverArgv.slice(1), {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: process.env,
  });
  const host = '127.0.0.1';
  let exitCode = 1;
  try {
    await Promise.all(ports.map(p => waitForPort(p, host, timeoutMs, signal)));
    exitCode = await runProcess(runArgv, { signal });
  } finally {
    if (!server.killed) {
      server.kill('SIGTERM');
      await new Promise(r => server.once('exit', r));
    }
  }
  return exitCode;
}

async function selftest() {
  const { createServer } = await import('node:http');
  const server = createServer((_req, res) => {
    res.writeHead(200).end('ok');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  try {
    await waitForPort(port, '127.0.0.1', 5000);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

async function main() {
  let parsed;
  try {
    parsed = parseArgv(process.argv.slice(2));
  } catch (e) {
    usage();
    throw e;
  }
  if (parsed.mode === 'selftest') {
    await selftest();
    process.stdout.write('with-server: selftest ok\n');
    return;
  }
  const code = await withServer(parsed);
  process.exitCode = code;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(err => {
    console.error(err.message ?? err);
    process.exit(1);
  });
}