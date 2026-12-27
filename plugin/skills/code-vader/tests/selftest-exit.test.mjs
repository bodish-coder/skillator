// The selftest of code-vader.ps1 must fail as a process when one of its assertions fails.
// It has a check for this inside, but a selftest with broken counters cannot report on itself:
// that check prints FAIL and the process still exits 0. So this program looks from the outside.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/code-vader.ps1', import.meta.url));
const skip = process.platform !== 'win32' && 'code-vader.ps1 starts powershell.exe';
const selftest = (...args) => {
  const run = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Selftest', ...args],
    { encoding: 'utf8', timeout: 300_000, windowsHide: true, env: { ...process.env, CODE_VADER_FAIL_ASSERTION: '' } });
  assert.ifError(run.error);
  return { code: run.status, out: `${run.stdout}\n${run.stderr}` };
};

test('one false assertion makes the selftest print FAIL and exit nonzero, with no ok line', { skip }, () => {
  const { code, out } = selftest('-DeliberateFail');
  assert.match(out, /^FAIL: deliberate assertion failure/m);
  assert.equal(out.match(/^FAIL: /gm).length, 1, `only the deliberate assertion may fail:\n${out}`);
  assert.notEqual(code, 0, `a false assertion gave exit 0:\n${out}`);
  assert.doesNotMatch(out, /^ok - /m);
});

test('without a false assertion the selftest counts its checks and exits 0', { skip }, () => {
  const { code, out } = selftest();
  assert.equal(code, 0, out);
  assert.doesNotMatch(out, /^FAIL: /m);
  const [, passed, total] = out.match(/^ok - code-vader\.ps1 selftest \((\d+)\/(\d+) passed\)/m) ?? assert.fail(out);
  assert.ok(Number(passed) > 1 && passed === total, `counted ${passed} of ${total}`);
});
