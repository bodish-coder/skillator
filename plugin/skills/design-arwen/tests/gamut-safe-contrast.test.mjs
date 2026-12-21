import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseColor,
  oklchToSrgb,
  contrastRatio,
  checkPair,
} from '../scripts/gamut-safe-contrast.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('F293: color.md and script exist', () => {
  assert.ok(existsSync(join(ROOT, 'references', 'color.md')));
  assert.ok(existsSync(join(ROOT, 'scripts', 'gamut-safe-contrast.mjs')));
  assert.ok(existsSync(join(ROOT, 'scripts', 'gamut-safe-contrast.ps1')));
});

test('F293: parses oklch and hex', () => {
  const o = parseColor('oklch(0.5 0.1 250)');
  assert.equal(o.kind, 'oklch');
  assert.equal(o.L, 0.5);
  const h = parseColor('#ffffff');
  assert.deepEqual(h.rgb, [255, 255, 255]);
});

test('F293: saturated OKLCH may clip to sRGB', () => {
  const vivid = oklchToSrgb(0.7, 0.35, 142);
  assert.equal(vivid.clipped, true);
  const muted = oklchToSrgb(0.7, 0.05, 142);
  assert.equal(muted.clipped, false);
});

test('F293: ink on page passes WCAG body', () => {
  const r = checkPair('oklch(0.215 0.012 240)', 'oklch(0.985 0.003 240)');
  assert.ok(r.pass);
  assert.ok(r.ratio >= 7);
  assert.equal(r.gamutClipped, false);
});

test('F293: contrast ratio matches black on white', () => {
  assert.equal(contrastRatio([0, 0, 0], [255, 255, 255]), 21);
});