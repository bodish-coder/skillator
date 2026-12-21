#!/usr/bin/env node
// F305 — JSON reference index stub (Skill_Seekers / repomix pattern).
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const INDEX_NAME = '.skillator/reference-index.json';

function listMarkdownFiles(root) {
  const refs = join(root, 'references');
  if (!existsSync(refs)) return [];
  const out = [];
  for (const name of readdirSync(refs)) {
    if (!name.endsWith('.md')) continue;
    const path = join(refs, name);
    if (statSync(path).isFile()) out.push(path);
  }
  out.sort();
  return out;
}

function firstHeading(text) {
  const m = text.match(/^#\s+(.+)$/m);
  return m ? m[1].trim() : basename(text, '.md');
}

function sectionHeadings(text) {
  return [...text.matchAll(/^##\s+(.+)$/gm)].map(m => m[1].trim()).slice(0, 12);
}

function excerpt(text, max = 240) {
  const body = text.replace(/^#.+$/gm, '').replace(/\s+/g, ' ').trim();
  return body.length <= max ? body : `${body.slice(0, max - 1)}…`;
}

/** @param {string} skillRoot */
export function buildReferenceIndex(skillRoot) {
  const root = resolve(skillRoot);
  const files = listMarkdownFiles(root);
  const entries = files.map(abs => {
    const text = readFileSync(abs, 'utf8');
    const rel = join('references', basename(abs));
    return {
      path: rel,
      title: firstHeading(text),
      sections: sectionHeadings(text),
      excerpt: excerpt(text),
    };
  });
  return {
    version: 1,
    skill: basename(root),
    builtAt: new Date().toISOString(),
    entries,
  };
}

export function searchIndex(index, query) {
  const q = query.toLowerCase();
  return index.entries.filter(e => {
    const hay = `${e.path} ${e.title} ${e.sections.join(' ')} ${e.excerpt}`.toLowerCase();
    return hay.includes(q);
  });
}

function main() {
  const [cmd, skillArg, ...rest] = process.argv.slice(2);
  if (cmd === 'selftest') {
    const skillRoot = dirname(fileURLToPath(import.meta.url)) + '/..';
    const index = buildReferenceIndex(skillRoot);
    if (!index.entries.length) throw new Error('selftest: no references/*.md');
    const hits = searchIndex(index, 'trigger');
    if (!hits.length) throw new Error('selftest: search missed trigger');
    process.stdout.write(`reference-index: selftest ok (${index.entries.length} entries)\n`);
    return;
  }
  if (!skillArg) {
    process.stderr.write('usage: reference-index.mjs build|search <skill-root> [query]\n');
    process.exit(1);
  }
  const root = resolve(skillArg);
  if (cmd === 'build') {
    const index = buildReferenceIndex(root);
    const outPath = join(root, INDEX_NAME);
    writeFileSync(outPath, `${JSON.stringify(index, null, 2)}\n`, 'utf8');
    process.stdout.write(`wrote ${INDEX_NAME} (${index.entries.length} entries)\n`);
    return;
  }
  if (cmd === 'search') {
    const query = rest.join(' ').trim();
    if (!query) {
      process.stderr.write('search needs a query string\n');
      process.exit(1);
    }
    const indexPath = join(root, INDEX_NAME);
    const index = existsSync(indexPath)
      ? JSON.parse(readFileSync(indexPath, 'utf8'))
      : buildReferenceIndex(root);
    for (const row of searchIndex(index, query)) {
      process.stdout.write(`${row.path}\t${row.title}\n`);
    }
    return;
  }
  process.stderr.write('usage: reference-index.mjs build|search <skill-root> [query]|selftest\n');
  process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    main();
  } catch (e) {
    console.error(e.message ?? e);
    process.exit(1);
  }
}