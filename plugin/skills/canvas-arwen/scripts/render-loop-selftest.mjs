#!/usr/bin/env node
/**
 * canvas-arwen — validate skill layout + render-and-look checklist shape.
 * No network. --selftest for CI-style pass/fail.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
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
  { id: 'pipeline-ref', rel: 'references/pipeline.md' },
  { id: 'render-ref', rel: 'references/render-and-look.md' },
  { id: 'p5-readme', rel: 'vendor/p5/README.md' },
  { id: 'fonts-readme', rel: 'assets/fonts/README.md' },
  { id: 'viewer', rel: 'templates/viewer.html' },
  { id: 'p5-min', rel: 'vendor/p5/p5.min.js' },
  { id: 'p5-license', rel: 'vendor/p5/LICENSE.txt' },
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
  const renderRef = join(root, 'references/render-and-look.md');
  let checklistRows = 0;
  if (existsSync(renderRef)) {
    const text = readFileSync(renderRef, 'utf8');
    const m = text.match(/\|\s*1\s*\|/g);
    checklistRows = m ? 1 : 0;
    if (!text.includes('Render-to-file') && !text.includes('Render to a file')) {
      missing.push({ id: 'render-checklist', rel: 'references/render-and-look.md (checklist)' });
    }
  }
  const p5 = join(root, 'vendor/p5/p5.min.js');
  if (existsSync(p5) && statSync(p5).size < 100_000) {
    missing.push({ id: 'p5-size', rel: 'vendor/p5/p5.min.js' });
  }
  const fontsRoot = join(root, 'assets/fonts');
  let fontFamilies = 0;
  if (existsSync(fontsRoot)) {
    for (const entry of readdirSync(fontsRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = join(fontsRoot, entry.name);
      const files = readdirSync(dir);
      const hasFont = files.some(name => /\.(ttf|otf|woff2)$/i.test(name));
      const hasOfl = files.some(name => /^OFL\.txt$/i.test(name));
      if (hasFont && hasOfl) fontFamilies += 1;
    }
  }
  if (fontFamilies < 3) missing.push({ id: 'ofl-pack', rel: 'assets/fonts/' });
  const viewer = join(root, 'templates/viewer.html');
  if (existsSync(viewer)) {
    const v = readFileSync(viewer, 'utf8');
    if (v.includes('cdn.jsdelivr') || v.includes('unpkg.com')) {
      missing.push({ id: 'no-cdn', rel: 'templates/viewer.html must not use CDN p5' });
    }
    if (!v.includes('vendor/p5/p5.min.js')) {
      missing.push({ id: 'p5-path', rel: 'templates/viewer.html p5 path' });
    }
  }
  return {
    ok: missing.length === 0 && RENDER_LOOP_STEPS.length === 5,
    missing,
    stepCount: RENDER_LOOP_STEPS.length,
    checklistRows,
  };
}

function runSelftest() {
  const result = validateLayout();
  const out = {
    ok: result.ok,
    skillRoot,
    steps: RENDER_LOOP_STEPS,
    stepCount: result.stepCount,
    missing: result.missing,
  };
  console.log(JSON.stringify(out, null, 2));
  if (!result.ok) process.exit(1);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain && process.argv.includes('--selftest')) {
  runSelftest();
} else if (isMain) {
  runSelftest();
}