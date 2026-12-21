#!/usr/bin/env node
// F289: skill folders must not ship dev artifacts at the skill root (no-dev-files layout).
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const DEFAULT_SKILLS = 'plugin/skills';

export const FORBIDDEN_ROOT_NAMES = new Set([
  'node_modules',
  '.git',
  '.env',
  '.env.local',
  '__pycache__',
  '.venv',
  'venv',
  '.DS_Store',
  'Thumbs.db',
]);

export function findLayoutViolations({ root = repo, skillsDir = DEFAULT_SKILLS } = {}) {
  const skillsRoot = resolve(root, skillsDir);
  const violations = [];
  if (!existsSync(skillsRoot)) return violations;
  for (const skill of readdirSync(skillsRoot, { withFileTypes: true })) {
    if (!skill.isDirectory()) continue;
    const skillRoot = join(skillsRoot, skill.name);
    const skillRel = relative(root, skillRoot).replace(/\\/g, '/');
    for (const entry of readdirSync(skillRoot, { withFileTypes: true })) {
      const name = entry.name;
      if (FORBIDDEN_ROOT_NAMES.has(name) || name.endsWith('.pyc')) {
        violations.push({
          skill: skillRel,
          path: join(skillRel, name).replace(/\\/g, '/'),
          reason: 'dev or environment artifact at skill root',
        });
      }
    }
  }
  violations.sort((a, b) => a.path.localeCompare(b.path));
  return violations;
}

function usage() {
  console.error(`usage: check-skill-layout [--skills-dir rel]
  flags forbidden names at the top level of each plugin/skills/*/ folder.`);
}

function main() {
  const args = process.argv.slice(2);
  let skillsDir = DEFAULT_SKILLS;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') { usage(); return 0; }
    if (a === '--skills-dir') { skillsDir = args[++i]; continue; }
    console.error('check-skill-layout: unknown argument: ' + a);
    usage();
    return 2;
  }
  const violations = findLayoutViolations({ root: repo, skillsDir });
  if (!violations.length) {
    console.log('check-skill-layout: ok');
    return 0;
  }
  for (const v of violations) console.error(`LAYOUT ${v.path}: ${v.reason}`);
  console.error(`check-skill-layout: ${violations.length} violation(s)`);
  return 1;
}

const entry = resolve(process.argv[1] || '');
if (entry && resolve(fileURLToPath(import.meta.url)) === entry) process.exitCode = main();