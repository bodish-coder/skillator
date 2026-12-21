import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RENDER_LOOP_STEPS, validateLayout } from '../scripts/render-loop-selftest.mjs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const skillRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('render-and-look steps are five named phases', () => {
  assert.equal(RENDER_LOOP_STEPS.length, 5);
  assert.equal(RENDER_LOOP_STEPS[0], 'render-to-file');
});

test('canvas-arwen layout passes validateLayout', () => {
  const r = validateLayout(skillRoot);
  assert.equal(r.ok, true, JSON.stringify(r.missing));
});