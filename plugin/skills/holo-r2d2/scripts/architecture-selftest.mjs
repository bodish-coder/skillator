#!/usr/bin/env node
/**
 * holo-r2d2 F302 — validate architecture diagram references, checklist, stubs.
 * No network. --selftest | --dry-run <checklist.json|isomorphism.json>
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const skillRoot = resolve(__dirname, '..');

/** @type {readonly string[]} */
export const RENDER_LOOP_STEPS = [
  'render-to-file',
  'open-viewer',
  'list-defects',
  'fix-top-defect',
  're-render',
];

/** @type {readonly { id: string, rel: string }[]} */
export const REQUIRED_PATHS = [
  { id: 'skill', rel: 'SKILL.md' },
  { id: 'upstream', rel: 'UPSTREAM.md' },
  { id: 'arch-mode', rel: 'references/architecture-diagram-mode.md' },
  { id: 'render-arch', rel: 'references/render-and-look-architecture.md' },
  { id: 'patterns', rel: 'references/pattern-library.md' },
  { id: 'isomorphism', rel: 'references/isomorphism-test.md' },
  { id: 'fixture-checklist', rel: 'scripts/fixtures/architecture-dry-run-checklist.json' },
  { id: 'fixture-iso', rel: 'scripts/fixtures/architecture-isomorphism-stub.json' },
];

/** @type {readonly string[]} */
export const PATTERN_IDS = [
  'layered',
  'request-flow',
  'pipeline',
  'publish-subscribe',
  'failover',
  'deployment',
  'data-lineage',
];

/**
 * @param {string} root
 */
export function validateLayout(root = skillRoot) {
  const missing = [];
  for (const { id, rel } of REQUIRED_PATHS) {
    const p = join(root, rel);
    if (!existsSync(p)) missing.push({ id, rel });
  }

  const renderRef = join(root, 'references/render-and-look-architecture.md');
  if (existsSync(renderRef)) {
    const text = readFileSync(renderRef, 'utf8');
    if (!/\|\s*1\s*\|/.test(text)) {
      missing.push({ id: 'render-checklist', rel: 'references/render-and-look-architecture.md (checklist)' });
    }
  }

  const patternsRef = join(root, 'references/pattern-library.md');
  if (existsSync(patternsRef)) {
    const pt = readFileSync(patternsRef, 'utf8');
    for (const pid of PATTERN_IDS) {
      if (!pt.includes(`\`${pid}\``)) {
        missing.push({ id: `pattern-${pid}`, rel: 'references/pattern-library.md' });
      }
    }
  }

  const skillPath = join(root, 'SKILL.md');
  if (existsSync(skillPath)) {
    const skill = readFileSync(skillPath, 'utf8');
    if (!skill.includes('architecture-diagram-mode.md')) {
      missing.push({ id: 'skill-pointer', rel: 'SKILL.md architecture pointer' });
    }
  }

  return {
    ok: missing.length === 0 && RENDER_LOOP_STEPS.length === 5,
    missing,
    stepCount: RENDER_LOOP_STEPS.length,
  };
}

/**
 * @param {unknown} data
 */
export function validateDryRunChecklist(data) {
  const errors = [];
  if (!data || typeof data !== 'object') return { ok: false, errors: ['not an object'] };
  const o = /** @type {Record<string, unknown>} */ (data);
  if (o.schema !== 'holo-r2d2/architecture-dry-run/1') errors.push('schema');
  if (o.mode !== 'architecture-diagram') errors.push('mode');
  if (!Array.isArray(o.renderLoopSteps) || o.renderLoopSteps.length !== RENDER_LOOP_STEPS.length) {
    errors.push('renderLoopSteps');
  } else {
    for (let i = 0; i < RENDER_LOOP_STEPS.length; i++) {
      if (o.renderLoopSteps[i] !== RENDER_LOOP_STEPS[i]) errors.push(`renderLoopSteps[${i}]`);
    }
  }
  if (!Array.isArray(o.sections) || o.sections.length < 7) errors.push('sections');
  return { ok: errors.length === 0, errors };
}

/**
 * @param {unknown} data
 */
export function validateIsomorphismStub(data) {
  const errors = [];
  if (!data || typeof data !== 'object') return { ok: false, errors: ['not an object'] };
  const o = /** @type {Record<string, unknown>} */ (data);
  if (o.schema !== 'holo-r2d2/architecture-isomorphism/1') errors.push('schema');
  if (typeof o.sourcePath !== 'string' || !o.sourcePath) errors.push('sourcePath');
  if (typeof o.renderPath !== 'string' || !o.renderPath) errors.push('renderPath');
  if (!Array.isArray(o.nodes) || o.nodes.length < 1) errors.push('nodes');
  if (!Array.isArray(o.edges)) errors.push('edges');
  const verdict = o.verdict;
  if (verdict !== 'pass' && verdict !== 'fail' && verdict !== 'pass-with-gaps') errors.push('verdict');
  if (typeof o.patternId === 'string' && !PATTERN_IDS.includes(o.patternId) && o.patternId !== 'custom') {
    errors.push('patternId');
  }
  return { ok: errors.length === 0, errors };
}

/**
 * @param {string} filePath
 */
export function dryRunFile(filePath) {
  const text = readFileSync(filePath, 'utf8');
  const data = JSON.parse(text);
  if (data.schema === 'holo-r2d2/architecture-dry-run/1') {
    return { kind: 'checklist', ...validateDryRunChecklist(data) };
  }
  if (data.schema === 'holo-r2d2/architecture-isomorphism/1') {
    return { kind: 'isomorphism', ...validateIsomorphismStub(data) };
  }
  return { kind: 'unknown', ok: false, errors: ['unknown schema'] };
}

function runSelftest() {
  const layout = validateLayout();
  const checklistPath = join(skillRoot, 'scripts/fixtures/architecture-dry-run-checklist.json');
  const isoPath = join(skillRoot, 'scripts/fixtures/architecture-isomorphism-stub.json');
  const checklist = dryRunFile(checklistPath);
  const iso = dryRunFile(isoPath);
  const ok = layout.ok && checklist.ok && iso.ok;
  const out = {
    ok,
    skillRoot,
    steps: RENDER_LOOP_STEPS,
    layout,
    checklist,
    isomorphism: iso,
  };
  console.log(JSON.stringify(out, null, 2));
  if (!ok) process.exit(1);
}

const arg = process.argv[2];
if (arg === '--selftest') {
  runSelftest();
} else if (arg === '--dry-run' && process.argv[3]) {
  const result = dryRunFile(resolve(process.argv[3]));
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exit(1);
} else if (!arg) {
  runSelftest();
} else {
  console.error('Usage: architecture-selftest.mjs [--selftest] | --dry-run <json>');
  process.exit(2);
}