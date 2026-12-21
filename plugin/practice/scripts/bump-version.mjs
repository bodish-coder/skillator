#!/usr/bin/env node
// F303: declarative release version bumps (see version-bump.json).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const defaultManifest = join(here, 'version-bump.json');

export function loadManifest(manifestPath = defaultManifest) {
  const raw = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (!raw?.products || typeof raw.products !== 'object') {
    throw new Error('version-bump.json must have a products object');
  }
  return raw;
}

function readVersion(target, root) {
  const path = resolve(root, target.file);
  if (!existsSync(path)) throw new Error(`missing: ${target.file}`);
  const obj = JSON.parse(readFileSync(path, 'utf8'));
  if (target.plugin) {
    const plug = obj.plugins?.find((p) => p.name === target.plugin);
    if (!plug) throw new Error(`${target.file}: no plugin named ${target.plugin}`);
    return { path, obj, value: plug.version };
  }
  if (typeof obj[target.field] !== 'string') {
    throw new Error(`${target.file}: missing string field ${target.field}`);
  }
  return { path, obj, value: obj[target.field] };
}

export function getProductVersions(product, { root, manifestPath } = {}) {
  const manifest = loadManifest(manifestPath);
  const spec = manifest.products[product];
  if (!spec) throw new Error(`unknown product: ${product}`);
  const versions = [];
  for (const target of spec.targets) {
    const { value } = readVersion(target, root);
    versions.push(value);
  }
  return versions;
}

export function checkProduct(product, { root = resolve(here, '../../..'), manifestPath } = {}) {
  const versions = getProductVersions(product, { root, manifestPath });
  const first = versions[0];
  const mismatches = versions.map((v, i) => ({ i, v })).filter((x) => x.v !== first);
  return { ok: mismatches.length === 0, version: first, mismatches, versions };
}

function parseSemver(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
  if (!m) throw new Error(`not semver a.b.c: ${v}`);
  return { maj: +m[1], min: +m[2], pat: +m[3] };
}

function formatSemver({ maj, min, pat }) {
  return `${maj}.${min}.${pat}`;
}

export function bumpSemver(version, kind) {
  const parts = parseSemver(version);
  if (kind === 'patch') parts.pat += 1;
  else if (kind === 'minor') { parts.min += 1; parts.pat = 0; }
  else if (kind === 'major') { parts.maj += 1; parts.min = 0; parts.pat = 0; }
  else throw new Error(`kind must be patch, minor, or major, not ${kind}`);
  return formatSemver(parts);
}

function writeVersion(target, root, version) {
  const path = resolve(root, target.file);
  const obj = JSON.parse(readFileSync(path, 'utf8'));
  if (target.plugin) {
    const plug = obj.plugins.find((p) => p.name === target.plugin);
    plug.version = version;
  } else {
    obj[target.field] = version;
  }
  writeFileSync(path, `${JSON.stringify(obj, null, 2)}\n`, 'utf8');
}

export function bumpProduct(product, kind, { root = resolve(here, '../../..'), manifestPath, dryRun = false } = {}) {
  const manifest = loadManifest(manifestPath);
  const spec = manifest.products[product];
  if (!spec) throw new Error(`unknown product: ${product}`);
  const check = checkProduct(product, { root, manifestPath });
  if (!check.ok) {
    throw new Error(`${product} manifests disagree: ${check.versions.join(', ')}`);
  }
  const next = bumpSemver(check.version, kind);
  const written = [];
  if (!dryRun) {
    for (const target of spec.targets) {
      writeVersion(target, root, next);
      written.push(target.file);
    }
  }
  return { product, from: check.version, to: next, kind, written, dryRun };
}

function usage() {
  console.error(`usage: bump-version.mjs check <product> [--root path] [--manifest path]
       bump-version.mjs bump <product> <patch|minor|major> [--root path] [--dry-run]`);
}

function main() {
  const args = process.argv.slice(2);
  let root = resolve(here, '../../..');
  let manifestPath = defaultManifest;
  let dryRun = false;
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--root') { root = resolve(args[++i]); continue; }
    if (a === '--manifest') { manifestPath = resolve(args[++i]); continue; }
    if (a === '--dry-run') { dryRun = true; continue; }
    if (a === '-h' || a === '--help') { usage(); return 0; }
    positional.push(a);
  }
  const cmd = positional[0];
  const product = positional[1];
  if (cmd === 'check') {
    if (!product) { usage(); return 2; }
    const r = checkProduct(product, { root, manifestPath });
    if (!r.ok) {
      console.error(`FAIL ${product}: ${r.versions.join(' != ')}`);
      return 1;
    }
    console.log(`ok ${product} ${r.version}`);
    return 0;
  }
  if (cmd === 'bump') {
    const kind = positional[2];
    if (!product || !kind) { usage(); return 2; }
    const r = bumpProduct(product, kind, { root, manifestPath, dryRun });
    console.log(dryRun ? `dry-run ${r.product} ${r.from} -> ${r.to} (${r.kind})` : `bumped ${r.product} ${r.from} -> ${r.to} (${r.kind})`);
    return 0;
  }
  usage();
  return 2;
}

const entry = process.argv[1] ? resolve(process.argv[1]) : '';
if (entry && resolve(fileURLToPath(import.meta.url)) === entry) process.exit(main());