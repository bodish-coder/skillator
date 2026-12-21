#!/usr/bin/env node
/**
 * SB7 one-liner checklist scorer — X/7 binary criteria (copy-hermes).
 * No network. JSON fixture or --selftest.
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CRITERIA = [
  'character_named',
  'external_problem',
  'guide_positioned',
  'plan_stated',
  'cta_clear',
  'failure_stakes',
  'success_picture',
];

const LABELS = {
  character_named: 'Character',
  external_problem: 'Problem',
  guide_positioned: 'Guide',
  plan_stated: 'Plan',
  cta_clear: 'CTA',
  failure_stakes: 'Failure stakes',
  success_picture: 'Success picture',
};

/**
 * @param {Record<string, boolean|number>} criteria
 */
export function scoreSb7OneLiner(criteria) {
  const breakdown = {};
  let sum = 0;
  for (const key of CRITERIA) {
    const raw = criteria[key];
    const bit = raw === true || raw === 1 ? 1 : 0;
    breakdown[key] = bit;
    sum += bit;
  }
  return { score: sum, max: CRITERIA.length, breakdown, label: `${sum}/${CRITERIA.length}` };
}

/**
 * @param {unknown} body
 */
export function parseFixture(body) {
  const data = typeof body === 'string' ? JSON.parse(body) : body;
  if (!data || typeof data !== 'object' || !data.criteria) {
    throw new Error('fixture must be { "id"?: string, "one_liner"?: string, "criteria": { ... } }');
  }
  return /** @type {{ id?: string, one_liner?: string, criteria: Record<string, boolean|number> }} */ (
    data
  );
}

function selftest() {
  const low = scoreSb7OneLiner({
    character_named: true,
    external_problem: false,
    guide_positioned: false,
    plan_stated: true,
    cta_clear: false,
    failure_stakes: false,
    success_picture: true,
  });
  if (low.score !== 3) throw new Error(`selftest low: expected 3, got ${low.score}`);

  const high = scoreSb7OneLiner(Object.fromEntries(CRITERIA.map((k) => [k, true])));
  if (high.score !== 7) throw new Error(`selftest high: expected 7, got ${high.score}`);

  const parsed = parseFixture(
    JSON.stringify({
      id: 't',
      one_liner: 'example',
      criteria: { character_named: 1, external_problem: 1 },
    }),
  );
  if (parsed.id !== 't') throw new Error('selftest parse id');
  console.log('sb7-one-liner-score selftest ok');
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(`usage: sb7-one-liner-score.mjs <one-liner.json>
       sb7-one-liner-score.mjs --selftest

criteria keys: ${CRITERIA.join(', ')}`);
    process.exit(0);
  }

  if (argv.includes('--selftest')) {
    selftest();
    process.exit(0);
  }

  const positional = argv.filter((a) => !a.startsWith('-'));
  if (!positional[0]) {
    console.error('usage: sb7-one-liner-score.mjs <one-liner.json> | --selftest');
    process.exit(2);
  }

  const path = resolve(positional[0]);
  if (!existsSync(path)) {
    console.error(`fixture not found: ${path}`);
    process.exit(2);
  }

  const fixture = parseFixture(readFileSync(path, 'utf8'));
  const result = scoreSb7OneLiner(fixture.criteria);
  const ok = result.score >= 6;
  const out = {
    id: fixture.id ?? path,
    one_liner: fixture.one_liner,
    ok,
    ...result,
    breakdownLabels: Object.fromEntries(
      Object.entries(result.breakdown).map(([k, v]) => [LABELS[k] ?? k, v]),
    ),
  };
  console.log(JSON.stringify(out, null, 2));
  process.exit(ok ? 0 : 1);
}

const __filename = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === resolve(__filename)) {
  main(process.argv.slice(2));
}