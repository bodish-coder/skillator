import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { bumpProduct, checkProduct, bumpSemver } from './bump-version.mjs';

function writeJson(path, obj) {
  writeFileSync(path, `${JSON.stringify(obj, null, 2)}\n`, 'utf8');
}

function miniRepo(t) {
  const root = mkdtempSync(join(tmpdir(), 'bump-version-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'plugin/.claude-plugin'), { recursive: true });
  mkdirSync(join(root, 'plugin/.muse-plugin'), { recursive: true });
  mkdirSync(join(root, '.claude-plugin'), { recursive: true });
  const v = '1.0.0';
  writeJson(join(root, 'plugin/.claude-plugin/plugin.json'), { name: 'skillator', version: v });
  writeJson(join(root, 'plugin/.muse-plugin/plugin.json'), { name: 'skillator', version: v });
  writeJson(join(root, 'plugin/.muse-plugin/marketplace.json'), {
    plugins: [{ name: 'skillator', version: v }],
  });
  writeJson(join(root, '.claude-plugin/marketplace.json'), {
    plugins: [{ name: 'skillator', version: v }, { name: 'ops-board', version: '0.1.0' }],
  });
  const manifest = {
    products: {
      skillator: {
        targets: [
          { file: 'plugin/.claude-plugin/plugin.json', field: 'version' },
          { file: 'plugin/.muse-plugin/plugin.json', field: 'version' },
          { file: 'plugin/.muse-plugin/marketplace.json', plugin: 'skillator', field: 'version' },
          { file: '.claude-plugin/marketplace.json', plugin: 'skillator', field: 'version' },
        ],
      },
    },
  };
  const manifestPath = join(root, 'version-bump.json');
  writeFileSync(manifestPath, JSON.stringify(manifest), 'utf8');
  return { root, manifestPath };
}

test('bumpSemver patch minor major', () => {
  assert.equal(bumpSemver('4.57.0', 'patch'), '4.57.1');
  assert.equal(bumpSemver('4.57.1', 'minor'), '4.58.0');
  assert.equal(bumpSemver('4.57.1', 'major'), '5.0.0');
});

test('check fails when manifests diverge', (t) => {
  const { root, manifestPath } = miniRepo(t);
  writeJson(join(root, 'plugin/.muse-plugin/plugin.json'), { name: 'skillator', version: '9.9.9' });
  const r = checkProduct('skillator', { root, manifestPath });
  assert.equal(r.ok, false);
});

test('bump patch updates all skillator targets', (t) => {
  const { root, manifestPath } = miniRepo(t);
  const r = bumpProduct('skillator', 'patch', { root, manifestPath });
  assert.equal(r.from, '1.0.0');
  assert.equal(r.to, '1.0.1');
  const again = checkProduct('skillator', { root, manifestPath });
  assert.equal(again.ok, true);
  assert.equal(again.version, '1.0.1');
  const mp = JSON.parse(readFileSync(join(root, '.claude-plugin/marketplace.json'), 'utf8'));
  assert.equal(mp.plugins[1].version, '0.1.0', 'ops-board entry untouched');
});