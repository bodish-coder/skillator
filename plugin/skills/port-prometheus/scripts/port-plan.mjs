#!/usr/bin/env node
/**
 * F292 — dry-run port planner for port-prometheus (no network, no writes).
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ALLOWED_LICENCES = new Set([
  'MIT',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  'CC0-1.0',
  'Unlicense',
  'ISC',
]);

const VERDICTS = new Set(['adopt', 'adapt', 'reject', 'already held', 'retarget', 'unchanged']);

export function triageLicence(licence) {
  const norm = `${licence ?? ''}`.trim();
  if (!norm) return { ok: false, reason: 'missing licence' };
  if (norm.toLowerCase() === 'unknown') return { ok: false, reason: 'unknown licence' };
  const upper = norm.toUpperCase().replace(/\s+/g, '-');
  if (ALLOWED_LICENCES.has(upper) || ALLOWED_LICENCES.has(norm)) {
    return { ok: true, licence: upper === norm ? upper : norm };
  }
  if (/^(MIT|Apache|BSD|ISC|CC0)/i.test(norm)) {
    return { ok: true, licence: norm };
  }
  return { ok: false, reason: `licence not on allow list: ${norm}` };
}

export function validateVerdicts(verdicts) {
  if (!Array.isArray(verdicts) || verdicts.length === 0) {
    return { ok: false, reason: 'verdicts array required' };
  }
  for (const row of verdicts) {
    if (!row.change || !row.verdict || !row.local) {
      return { ok: false, reason: 'each verdict needs change, verdict, local' };
    }
    if (!VERDICTS.has(row.verdict)) {
      return { ok: false, reason: `invalid verdict: ${row.verdict}` };
    }
  }
  return { ok: true };
}

export function formatUpstreamRow({ upstream, targetSkill, lands }) {
  const paths = upstream.paths ?? [];
  const watched = paths.map((p) => `\`${p}\``).join('<br>');
  const local = (lands ?? []).join('; ') || (upstream.localSummary ?? '');
  const date = upstream.absorbedDate ?? 'YYYY-MM-DD';
  return (
    `| ${upstream.name} | \`${upstream.repo}\` | ${watched} | \`${upstream.absorbedCommit}\` | ${date} | ${local} |`
  );
}

export function buildPlan(fixture) {
  const upstream = fixture.upstream ?? {};
  const steps = ['pack', 'map', 'licence', 'port', 'upstream-row', 'watch'];
  const licence = triageLicence(upstream.licence);
  const mapping = validateVerdicts(fixture.verdicts);
  const ok = licence.ok && mapping.ok;
  const upstreamRow = formatUpstreamRow({
    upstream,
    targetSkill: fixture.targetSkill,
    lands: fixture.lands,
  });
  const manifest =
    fixture.targetSkill === 'practice'
      ? 'practice/UPSTREAM.md'
      : `skills/${fixture.targetSkill}/UPSTREAM.md`;
  const watchCmd = `sh practice/scripts/upstream-check.sh ${manifest}`;
  return {
    ok,
    id: fixture.id,
    targetSkill: fixture.targetSkill,
    steps,
    licence,
    mapping,
    upstreamRow,
    watchCmd,
    dryRun: true,
  };
}

export function loadFixture(path) {
  const abs = resolve(path);
  if (!existsSync(abs)) throw new Error(`fixture not found: ${abs}`);
  return JSON.parse(readFileSync(abs, 'utf8'));
}

function main(argv) {
  const dryRun = argv.includes('--dry-run') || argv.includes('-n');
  const positional = argv.filter((a) => !a.startsWith('-'));
  const selftest = argv.includes('--selftest') || positional[0] === 'selftest';

  if (selftest) {
    const lic = triageLicence('MIT');
    const bad = triageLicence('unknown');
    const plan = buildPlan({
      id: 'selftest',
      targetSkill: 'practice',
      upstream: {
        name: 't',
        repo: 'o/r',
        paths: ['a.md'],
        absorbedCommit: 'a'.repeat(40),
        licence: 'MIT',
      },
      lands: ['practice/a.md'],
      verdicts: [{ change: 'x', verdict: 'adapt', local: 'practice/a.md' }],
    });
    if (!lic.ok || bad.ok || !plan.ok) {
      console.error('port-plan selftest failed');
      process.exit(2);
    }
    console.log('port-plan selftest ok');
    process.exit(0);
  }

  if (!positional[0]) {
    console.error('usage: port-plan.mjs --dry-run <fixture.json>');
    console.error('       port-plan.mjs --selftest');
    process.exit(2);
  }

  const fixture = loadFixture(positional[0]);
  const plan = buildPlan(fixture);
  plan.dryRun = dryRun;

  if (process.stdout.isTTY || process.env.PORT_PLAN_JSON !== '1') {
    const lines = [
      `port-plan: ${plan.id} target=${plan.targetSkill} ok=${plan.ok}`,
      `steps: ${plan.steps.join(' → ')}`,
      `licence: ${plan.licence.ok ? 'ok' : plan.licence.reason}`,
      `mapping: ${plan.mapping.ok ? 'ok' : plan.mapping.reason}`,
      `upstream-row: ${plan.upstreamRow}`,
      `watch: ${plan.watchCmd}`,
    ];
    console.log(lines.join('\n'));
  }

  if (process.env.PORT_PLAN_JSON === '1') {
    console.log(JSON.stringify(plan, null, 2));
  }

  process.exit(plan.ok ? 0 : 1);
}

const isMain =
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isMain) {
  main(process.argv.slice(2));
}