#!/usr/bin/env node
/**
 * reel-arwen — validate skill layout, explicit-ask gate docs, checklist shape.
 * No network. No Remotion install. --selftest for CI-style pass/fail.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const skillRoot = resolve(__dirname, '..');

/** @type {readonly string[]} */
export const PREVIEW_LOOP_STEPS = [
  'save-source',
  'open-studio',
  'scrub-defects',
  'fix-top-defect',
  'reload-studio',
];

/** Phrases that must appear in SKILL.md for the explicit-ask gate contract. */
/** @type {readonly string[]} */
export const EXPLICIT_ASK_MARKERS = [
  'Explicit-ask gate',
  'explicitly asks',
  'remotion render',
  'live-friday',
];

/** @type {readonly { id: string, rel: string }[]} */
export const REQUIRED_PATHS = [
  { id: 'skill', rel: 'SKILL.md' },
  { id: 'upstream', rel: 'UPSTREAM.md' },
  { id: 'composition-ref', rel: 'references/composition.md' },
  { id: 'render-ref', rel: 'references/render-and-look.md' },
];

/**
 * @param {string} root
 */
export function validateExplicitAskGate(skillMdText) {
  const missing = [];
  for (const marker of EXPLICIT_ASK_MARKERS) {
    if (!skillMdText.includes(marker)) missing.push(marker);
  }
  const forbidsMonorepo =
    skillMdText.includes('not') &&
    (skillMdText.includes('skillator monorepo') ||
      skillMdText.includes('skillator2/'));
  if (!forbidsMonorepo) {
    missing.push('monorepo Remotion ban');
  }
  return { ok: missing.length === 0, missing };
}

/**
 * @param {string} root
 */
export function validateLayout(root = skillRoot) {
  const missing = [];
  for (const { id, rel } of REQUIRED_PATHS) {
    const p = join(root, rel);
    if (!existsSync(p)) missing.push({ id, rel });
  }

  const skillPath = join(root, 'SKILL.md');
  let gate = { ok: false, missing: ['SKILL.md'] };
  if (existsSync(skillPath)) {
    const skillText = readFileSync(skillPath, 'utf8');
    gate = validateExplicitAskGate(skillText);
    if (!gate.ok) {
      for (const m of gate.missing) {
        missing.push({ id: 'explicit-ask', rel: `SKILL.md (${m})` });
      }
    }
  }

  const renderRef = join(root, 'references/render-and-look.md');
  let encodeGate = false;
  if (existsSync(renderRef)) {
    const text = readFileSync(renderRef, 'utf8');
    if (!text.includes('| G0 |')) {
      missing.push({ id: 'encode-gate', rel: 'references/render-and-look.md (G0 row)' });
    }
    encodeGate = text.includes('explicit ask only');
  }

  return {
    ok: missing.length === 0 && PREVIEW_LOOP_STEPS.length === 5 && encodeGate,
    missing,
    stepCount: PREVIEW_LOOP_STEPS.length,
    explicitAsk: gate,
    encodeGate,
  };
}

function runSelftest() {
  const result = validateLayout();
  const out = {
    ok: result.ok,
    skillRoot,
    previewSteps: PREVIEW_LOOP_STEPS,
    explicitAskMarkers: EXPLICIT_ASK_MARKERS,
    stepCount: result.stepCount,
    explicitAsk: result.explicitAsk,
    encodeGate: result.encodeGate,
    missing: result.missing,
  };
  console.log(JSON.stringify(out, null, 2));
  if (!result.ok) process.exit(1);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain && process.argv.includes('--selftest')) {
  runSelftest();
}