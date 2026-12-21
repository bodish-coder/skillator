#!/usr/bin/env node
// F305 — stub MCP eval harness (mcp-builder ten Q/A pattern).
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coldReaderCheck } from '../../../practice/scripts/cold-reader.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const qaPath = join(here, '..', 'evals', 'mcp-server-qa.json');

export function loadMcpQa(path = qaPath) {
  const bundle = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(bundle.pairs) || bundle.pairs.length !== 10) {
    throw new Error('mcp-server-qa.json must list exactly 10 pairs');
  }
  return bundle.pairs;
}

/** @param {string} transcript fictional tool output doc under test */
export function gradeMcpTranscript(transcript, pairs = loadMcpQa()) {
  return coldReaderCheck(transcript, pairs);
}

function selftest() {
  const pairs = loadMcpQa();
  const fixture = pairs
    .flatMap(p => p.mustInclude)
    .concat(['tools', 'input_schema', 'health', 'version', 'read', 'idempotent', '127.0.0.1', 'cleanup'])
    .join(' ');
  const errors = gradeMcpTranscript(fixture, pairs);
  if (errors.length) {
    throw new Error(errors.join('\n'));
  }
  if (!existsSync(qaPath)) throw new Error(`missing ${qaPath}`);
  process.stdout.write('mcp-eval: selftest ok (10 pairs)\n');
}

if (process.argv[2] === 'selftest') {
  try {
    selftest();
  } catch (e) {
    console.error(e.message ?? e);
    process.exit(1);
  }
}