#!/usr/bin/env node
// F289: skill folders must not ship dev artifacts at the skill root (no-dev-files layout).
// A284: a link in a skill's Markdown must lead to a file, seen from the file that has the link.
// A293: and it must stay in the skills folder. An install puts PLATFORMS.md, PRACTICE.md and practice/
// one level nearer than the repo has them, so no such link is right in both places.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';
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

const LINK_SKIP = new Set(['node_modules', 'vendor', 'fixtures', 'baselines']);

export function findBrokenLinks({ root = repo, skillsDir = DEFAULT_SKILLS } = {}) {
  const broken = [];
  const skillsRoot = resolve(root, skillsDir);
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, entry.name);
      if (entry.isDirectory()) { if (!LINK_SKIP.has(entry.name)) walk(file); continue; }
      if (!entry.name.endsWith('.md')) continue;
      const text = readFileSync(file, 'utf8').replace(/^[ \t]*```[\s\S]*?^[ \t]*```/gm, '').replace(/`[^`\n]*`/g, '');
      for (const [, link] of text.matchAll(/\]\(([^)\s#]+)(?:#[^)\s]*)?(?:\s+["'][^)]*)?\)/g)) {
        // Not a file of the skill: a web address, an absolute path or a placeholder.
        if (/^[a-z][a-z+.-]*:|^[/<{$]/i.test(link)) continue;
        let target = link;
        try { target = decodeURI(link); } catch { /* a stray % is part of the name */ }
        if (relative(skillsRoot, join(dirname(file), target)).startsWith('..')) {
          broken.push({ path: relative(root, file).replace(/\\/g, '/'), reason: `link out of the skills folder: ${link}. An install puts that file in another place, so write its path as code` });
        } else if (!existsSync(join(dirname(file), target))) {
          broken.push({ path: relative(root, file).replace(/\\/g, '/'), reason: `link to a missing file: ${link}` });
        }
      }
    }
  };
  if (existsSync(skillsRoot)) walk(skillsRoot);
  return broken.sort((a, b) => a.path.localeCompare(b.path));
}

function usage() {
  console.error(`usage: check-skill-layout [--skills-dir rel]
  flags forbidden names at the top level of each plugin/skills/*/ folder,
  and links in skill Markdown that lead to no file.`);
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
  const violations = [...findLayoutViolations({ root: repo, skillsDir }), ...findBrokenLinks({ root: repo, skillsDir })];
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