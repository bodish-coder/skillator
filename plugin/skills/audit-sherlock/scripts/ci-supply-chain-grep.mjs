#!/usr/bin/env node
/**
 * Spot-check .github/workflows for ci-supply-chain red flags. Fixtures only in --selftest.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RULES = [
  { id: 'pull_request_target', re: /pull_request_target/ },
  { id: 'write-all', re: /permissions:\s*write-all|contents:\s*write/ },
  { id: 'unpinned-action', re: /uses:\s*[^@\s]+@(main|master)\s*$/m },
  { id: 'event-injection', re: /\$\{\{\s*github\.event\.(issue|pull_request|comment)/ },
  { id: 'self-hosted', re: /runs-on:\s*self-hosted/ },
];

function scanDir(dir) {
  const hits = [];
  let files;
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'));
  } catch {
    return hits;
  }
  for (const f of files) {
    const path = join(dir, f);
    const text = readFileSync(path, 'utf8');
    for (const rule of RULES) {
      if (rule.re.test(text)) hits.push({ file: path, rule: rule.id });
    }
  }
  return hits;
}

function selftest() {
  const fixtureRoot = join(__dirname, 'fixtures', 'ci-supply-chain');
  const hits = scanDir(fixtureRoot);
  const rules = new Set(hits.map((h) => h.rule));
  const need = ['pull_request_target', 'unpinned-action', 'event-injection'];
  for (const n of need) {
    if (!rules.has(n)) {
      console.error(`selftest fail: expected hit for ${n}, got ${[...rules].join(',')}`);
      process.exit(1);
    }
  }
  console.log(`selftest ok: ${hits.length} hits on fixture workflows`);
}

const arg = process.argv[2];
if (arg === '--selftest') {
  selftest();
  process.exit(0);
}

const workflows = join(process.cwd(), '.github', 'workflows');
let isWorkflowDir = false;
try {
  isWorkflowDir = statSync(workflows).isDirectory();
} catch {
  isWorkflowDir = false;
}
if (!isWorkflowDir) {
  console.log('ci-supply-chain-grep: no .github/workflows (skip)');
  process.exit(0);
}
const hits = scanDir(workflows);
for (const h of hits) console.log(`${h.rule}\t${h.file}`);
process.exit(hits.length ? 0 : 0);