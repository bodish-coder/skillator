#!/usr/bin/env node
/**
 * tune-reactor — regression verdict from baseline/after metrics + guard.
 * No network. JSON fixture or --selftest.
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * @param {number} baseline
 * @param {number} after
 * @param {'higher'|'lower'} direction
 */
export function metricImproved(baseline, after, direction) {
  if (direction === 'lower') return after < baseline;
  return after > baseline;
}

/**
 * @param {number} baseline
 * @param {number} after
 */
export function metricDelta(baseline, after) {
  const d = after - baseline;
  const rounded = Math.round(d * 1e6) / 1e6;
  return rounded;
}

/**
 * @param {{ baseline: number, after: number, direction?: string, guard?: string|null }} input
 */
export function regressionVerdict(input) {
  const baseline = Number(input.baseline);
  const after = Number(input.after);
  if (Number.isNaN(baseline) || Number.isNaN(after)) {
    throw new Error('baseline and after must be numbers');
  }
  const direction = input.direction === 'lower' ? 'lower' : 'higher';
  const guardRaw = input.guard;
  const guard =
    guardRaw === 'fail' || guardRaw === false || guardRaw === 0 ? 'fail' : guardRaw === null || guardRaw === undefined ? 'skip' : 'pass';

  const improved = metricImproved(baseline, after, direction);
  const delta = metricDelta(baseline, after);
  let verdict;
  let ok;

  if (guard === 'fail') {
    verdict = improved ? 'rework' : 'discard';
    ok = false;
  } else if (improved) {
    verdict = 'keep';
    ok = true;
  } else {
    verdict = 'discard';
    ok = true;
  }

  return {
    ok,
    verdict,
    baseline,
    after,
    direction,
    guard,
    delta,
    improved,
    label: `${verdict} (${direction} better, delta ${delta >= 0 ? '+' : ''}${delta})`,
  };
}

/**
 * @param {unknown} body
 */
export function parseIteration(body) {
  const data = typeof body === 'string' ? JSON.parse(body) : body;
  if (!data || typeof data !== 'object') {
    throw new Error('fixture must be { "id"?, "baseline", "after", "direction"?: "higher"|"lower", "guard"?: "pass"|"fail"|null }');
  }
  if (data.baseline === undefined || data.after === undefined) {
    throw new Error('fixture missing baseline or after');
  }
  return /** @type {{ id?: string, baseline: number, after: number, direction?: string, guard?: string|null }} */ (data);
}

function selftest() {
  const keep = regressionVerdict({ baseline: 72, after: 74, direction: 'higher', guard: 'pass' });
  if (keep.verdict !== 'keep') throw new Error(`selftest keep: got ${keep.verdict}`);

  const revert = regressionVerdict({ baseline: 200, after: 210, direction: 'lower', guard: 'pass' });
  if (revert.verdict !== 'discard') throw new Error(`selftest discard lower: got ${revert.verdict}`);

  const rework = regressionVerdict({ baseline: 100, after: 95, direction: 'lower', guard: 'fail' });
  if (rework.verdict !== 'rework') throw new Error(`selftest rework: got ${rework.verdict}`);

  const discardG = regressionVerdict({ baseline: 50, after: 55, direction: 'lower', guard: 'fail' });
  if (discardG.verdict !== 'discard') throw new Error(`selftest discard guard: got ${discardG.verdict}`);

  console.log('regression-verdict selftest ok');
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(`usage: regression-verdict.mjs <iteration.json> | --selftest`);
    process.exit(0);
  }
  if (argv.includes('--selftest')) {
    selftest();
    return;
  }
  const pathArg = argv.find((a) => !a.startsWith('-'));
  if (!pathArg) {
    console.error('usage: regression-verdict.mjs <iteration.json> | --selftest');
    process.exit(2);
  }
  const path = resolve(pathArg);
  if (!existsSync(path)) {
    console.error(`fixture not found: ${path}`);
    process.exit(2);
  }
  const raw = readFileSync(path, 'utf8');
  const out = regressionVerdict(parseIteration(raw));
  console.log(JSON.stringify(out, null, 2));
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main(process.argv.slice(2));
}