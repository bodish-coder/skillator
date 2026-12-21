#!/usr/bin/env node
/**
 * upgrade-reactor — dry-run commit plan from a taze-like survey fixture.
 * No network. JSON fixture or --selftest.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * @param {string} from
 * @param {string} to
 */
export function isSemverMajor(from, to) {
  const parse = (v) => {
    const m = String(v).trim().match(/^(\d+)\.(\d+)\.(\d+)/);
    if (!m) return null;
    return { maj: Number(m[1]), min: Number(m[2]), patch: Number(m[3]) };
  };
  const a = parse(from);
  const b = parse(to);
  if (!a || !b) return false;
  if (a.maj !== b.maj) return true;
  if (a.maj === 0 && a.min !== b.min) return true;
  return false;
}

/**
 * @param {{ name: string, from?: string, to?: string, kind?: string }} pkg
 */
export function classifyBump(pkg) {
  if (pkg.kind === 'major' || pkg.kind === 'minor' || pkg.kind === 'patch') {
    return pkg.kind === 'major' ? 'major' : 'non-major';
  }
  if (pkg.from && pkg.to && isSemverMajor(pkg.from, pkg.to)) return 'major';
  return 'non-major';
}

/**
 * @param {unknown} body
 */
export function parseSurvey(body) {
  const data = typeof body === 'string' ? JSON.parse(body) : body;
  if (!data || typeof data !== 'object' || !Array.isArray(data.packages)) {
    throw new Error('fixture must be { "id"?: string, "packages": [ { "name", "from", "to", "kind"? } ], "peerCandidates"?: [] }');
  }
  return /** @type {{ id?: string, packages: Array<Record<string, string>>, peerCandidates?: Array<Record<string, string>> }} */ (
    data
  );
}

/**
 * @param {ReturnType<typeof parseSurvey>} survey
 */
export function buildUpgradePlan(survey) {
  const majors = [];
  const nonMajor = [];
  for (const pkg of survey.packages) {
    const name = pkg.name;
    if (!name) throw new Error('package missing name');
    const bucket = classifyBump(pkg) === 'major' ? majors : nonMajor;
    bucket.push(pkg);
  }

  const commits = [];
  if (nonMajor.length > 0) {
    commits.push({
      kind: 'batch',
      message: 'chore(deps): update dependencies',
      packages: nonMajor.map((p) => p.name),
    });
  }
  for (const pkg of majors) {
    const toVer = pkg.to || '?';
    const majorLabel = String(toVer).replace(/^(\d+).*/, 'v$1');
    commits.push({
      kind: 'major',
      message: `chore(deps): update ${pkg.name} to ${majorLabel}`,
      packages: [pkg.name],
      changelogResearch: {
        package: pkg.name,
        from: pkg.from ?? '?',
        to: pkg.to ?? '?',
        sources: pkg.changelogUrl ? [pkg.changelogUrl] : ['CHANGELOG.md', 'GitHub Releases', 'migration guide'],
        breakingItems: [
          { id: 'stub-1', status: 'pending', note: 'List breaking changes from changelog; mark affects-us / not' },
        ],
      },
    });
  }

  const peerWidening = (survey.peerCandidates ?? []).map((peer) => ({
    name: peer.name,
    declared: peer.declared,
    satisfiedBy: peer.satisfiedBy,
    widenTo: peer.widenTo ?? peer.declared,
    note: 'Widen peerDependencies when install warns after dep bump',
  }));

  return {
    id: survey.id ?? 'plan',
    ok: true,
    summary: {
      majorCount: majors.length,
      nonMajorCount: nonMajor.length,
      commitCount: commits.length,
      peerWidenCount: peerWidening.length,
    },
    commits,
    peerWidening,
  };
}

function selftest() {
  const major = isSemverMajor('1.2.3', '2.0.0');
  if (!major) throw new Error('selftest: 1→2 should be major');
  const zeroMinor = isSemverMajor('0.3.1', '0.4.0');
  if (!zeroMinor) throw new Error('selftest: 0.3→0.4 should be major');

  const plan = buildUpgradePlan(
    parseSurvey({
      id: 't',
      packages: [
        { name: 'lodash', from: '4.17.20', to: '4.17.21' },
        { name: 'vite', from: '7.0.0', to: '8.0.0' },
      ],
      peerCandidates: [{ name: 'react', declared: '^18.0.0', satisfiedBy: '19.0.0', widenTo: '^18.0.0 || ^19.0.0' }],
    }),
  );
  if (plan.commits.length !== 2) throw new Error(`selftest: expected 2 commits, got ${plan.commits.length}`);
  if (plan.commits[1].kind !== 'major') throw new Error('selftest: second commit should be major');
  if (plan.peerWidening.length !== 1) throw new Error('selftest: peer widen');
  console.log('upgrade-plan selftest ok');
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('usage: upgrade-plan.mjs <survey.json> | --selftest');
    process.exit(0);
  }
  if (argv.includes('--selftest')) {
    selftest();
    return;
  }
  const pathArg = argv.find((a) => !a.startsWith('-'));
  if (!pathArg) {
    console.error('usage: upgrade-plan.mjs <survey.json> | --selftest');
    process.exit(1);
  }
  const raw = readFileSync(resolve(pathArg), 'utf8');
  const plan = buildUpgradePlan(parseSurvey(raw));
  console.log(JSON.stringify(plan, null, 2));
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main(process.argv.slice(2));
}