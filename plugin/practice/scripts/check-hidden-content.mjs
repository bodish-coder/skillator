#!/usr/bin/env node
// F289: scan skill markdown for hidden or smuggled text (HTML comments, invisible characters, concealed elements).
// It reads only our own skill files and does not parse Markdown, HTML or CSS: it reports too much, and a true case goes
// on the ALLOWED list. It does not find:
// - other CSS that hides: a small opacity such as 0.01, a colour like the background, a place off the page, a class,
//   a <style> block, a CSS escape or comment;
// - a tag or a style that is written with HTML entities or backslash escapes;
// - a hidden attribute after a "<" that starts no tag, or after a blank line, in the same tag;
// - <details>, <template>, <script>, <!DOCTYPE ..>, <? .. ?>, or a link line that no one uses: [//]: # (text);
// - a change around a line on the ALLOWED list, such as a code fence that is removed.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const DEFAULT_SKILLS = 'plugin/skills';

/** The present lines that need an exception, whole and exact. A finding that starts on such a line in that file is not reported. */
export const ALLOWED = {
  'plugin/skills/a11y-toph/references/checks.md': [
    'with a `<title>` when it carries meaning. Background-image icons carrying',
  ],
  'plugin/skills/code-yoda/references/debt.md': [
    'git grep --untracked -nE \'(#|//|--|;|%|<!--|/\\*|^\\s*\\*).*\\b(shortcut|ponytail):\' -- \':(icase,exclude)*.md\' \':(icase,exclude)*.txt\' \':(icase,exclude)*.rst\' \':(icase,exclude)*.adoc\' \':(icase,exclude)*.jsonl\' \':(icase,exclude)*.log\'',
  ],
  'plugin/skills/design-arwen/references/craft.md': [
    '- Menus / tooltips / modals → **Popover API or native `<dialog>`** (light-dismiss, correct',
  ],
  'plugin/skills/insta-draw-loki/references/page.md': [
    '    src: url("file:///<canvas-arwen dir>/assets/fonts/LibreBaskerville/LibreBaskerville-Variable.ttf"); }',
  ],
  'plugin/skills/remote-cerebro/references/security.md': [
    '  `[redacted:<kind>]`. If the hidden password of a URL can have a character that ends',
    '    (alone in a list of arguments, or `Bearer <token>`) is hidden if the next line',
  ],
};

export const RULES = [
  { id: 'html-comment', re: /<!--/g, message: 'HTML comment' },
  { id: 'lone-cr', re: /\r(?!\n)/g, message: 'CR that is not a line end' },
  // The one exception is a single U+FE0F after an emoji.
  { id: 'invisible-character', re: /(?<!\p{Extended_Pictographic})\uFE0F|(?!\uFE0F)[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu, message: 'invisible character' },
  // From the start of a tag to the word hidden or a style that hides, before the next "<" or a blank line.
  { id: 'hidden-element', re: /<[a-z](?:(?!\n[ \t\r]*\n)[^<])*?(?:(?<![\w-])hidden(?![\w-])|display\s*:\s*none|(?:font-size|opacity)\s*:\s*0(?!\.?\d*[1-9]))/gi, message: 'concealed HTML element' },
];

export function listSkillMarkdown({ root = repo, skillsDir = DEFAULT_SKILLS } = {}) {
  const skillsRoot = resolve(root, skillsDir);
  const files = [];
  if (!existsSync(skillsRoot)) return files;
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '.git') continue;
        walk(path);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        files.push(path);
      }
    }
  }
  walk(skillsRoot);
  return files.sort();
}

export function scanText(text, allowed = []) {
  const lines = text.split('\n');
  return RULES.flatMap(rule => [...text.matchAll(rule.re)].map(match => ({
    id: rule.id, line: text.slice(0, match.index).split('\n').length, message: rule.message, sample: match[0].replace(/\s+/g, ' ').slice(0, 120),
  }))).filter(finding => !allowed.includes(lines[finding.line - 1].replace(/\r$/, '')));
}

export function checkHiddenContent({ root = repo, skillsDir = DEFAULT_SKILLS } = {}) {
  const violations = [];
  for (const file of listSkillMarkdown({ root, skillsDir })) {
    const path = relative(root, file).replace(/\\/g, '/');
    const findings = scanText(readFileSync(file, 'utf8'), ALLOWED[path]);
    if (findings.length) violations.push({ path, findings });
  }
  return violations;
}

function usage() {
  console.error(`usage: check-hidden-content [--skills-dir rel]
  scans plugin/skills/**/*.md for smuggled or invisible content.`);
}

function main() {
  const args = process.argv.slice(2);
  let skillsDir = DEFAULT_SKILLS;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') { usage(); return 0; }
    if (a === '--skills-dir') { skillsDir = args[++i]; continue; }
    console.error('check-hidden-content: unknown argument: ' + a);
    usage();
    return 2;
  }
  const violations = checkHiddenContent({ root: repo, skillsDir });
  if (!violations.length) {
    console.log('check-hidden-content: ok');
    return 0;
  }
  for (const v of violations) {
    for (const f of v.findings) {
      console.error(`HIDDEN ${v.path}:${f.line} [${f.id}] ${f.message} — ${f.sample}`);
    }
  }
  const count = violations.reduce((n, v) => n + v.findings.length, 0);
  console.error(`check-hidden-content: ${count} finding(s) in ${violations.length} file(s)`);
  return 1;
}

const entry = resolve(process.argv[1] || '');
if (entry && resolve(fileURLToPath(import.meta.url)) === entry) process.exitCode = main();
