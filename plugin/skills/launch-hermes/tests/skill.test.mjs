// F209: the rules of launch-hermes, each in its own step, and that a user can find the skill.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

const plugin = resolve(import.meta.dirname, '../../..')
const read = path => readFileSync(join(plugin, path), 'utf8').replaceAll('\r\n', '\n')
const skill = read('skills/launch-hermes/SKILL.md')
const steps = Object.fromEntries([...skill.matchAll(/^(\d)\. \*\*(.+?)\*\*([\s\S]*?)(?=^\d\. \*\*|^Inspired by|(?![\s\S]))/gm)].map(m => [m[1], m[2] + m[3].replace(/\s+/g, ' ')]))

test('F209: a frame is a real capture and its source is recorded', () => {
  assert.match(steps[2], /^Capture first\./)
  assert.match(steps[2], /Use authorized screenshots or the actual build/)
  assert.match(steps[2], /Record capture provenance by frame/)
  assert.match(steps[2], /If a needed capture is missing, list it\. Never substitute generated or recreated UI and call it a real capture/)
  assert.match(steps[5], /Name missing captures and unverified targets\./)
  // no other step may let a frame be something else than a capture
  for (const n of [1, 3, 4, 5]) assert.doesNotMatch(steps[n], /recreat|generated|mock-?up|placeholder/i, 'step ' + n)
  assert.match(steps[5], /manifest: store\/device\/locale, sequence, filename, dimensions, source capture and pass\/fail/)
})

test('F209: the export rules come from the target and each target is checked', () => {
  assert.match(steps[1], /Identify store, supported device classes, locales, orientation and release build/)
  assert.match(steps[1], /developer\.apple\.com\S*screenshot-specifications/)
  assert.match(steps[1], /support\.google\.com\/googleplay\S*/)
  assert.match(steps[1], /for the actual target, not memorized sizes\. Record source and date checked/)
  assert.match(steps[1], /rules or target classes are unknown, deliver a labeled concept, not an approved export/)
  assert.match(steps[4], /For every target, check exported file count, exact pixel dimensions, format\/color\/alpha requirements/)
})

test('F209: nothing is published', () => {
  assert.match(skill.split('\n1. **')[0].replace(/\s+/g, ' '), /the task does not authorize an upload/)
  assert.match(steps[5], /Do not sign in, upload or publish as part of this workflow/)
  // these two sentences are the only ones that speak of it
  const rest = skill.replace(/^---\n[\s\S]*?\n---/, '').replace(/https?:\S+/g, '').replace(/\s+/g, ' ')
    .replace('A storyboard or a render is not a submission, and the task does not authorize an upload.', '').replace('Do not sign in, upload or publish as part of this workflow.', '')
  assert.doesNotMatch(rest, /upload|publish|submi|sign in|App Store Connect|Play Console/i)
})

test('F209: the skill is in each place where a user or a host looks for it', () => {
  const front = /^---\n([\s\S]*?)\n---/.exec(skill)[1]
  assert.match(front, /^name: launch-hermes$/m)
  assert.match(front, /^user-invocable: true$/m)
  assert.doesNotMatch(front, /disable-model-invocation/)
  assert.match(front.replace(/\s+/g, ' '), /App Store and Google Play listing screenshots/)
  const rows = read('skills/grayskull-power/references/routing.md').split('\n').filter(l => l.startsWith('| ') && l.includes('`launch-hermes`'))
  assert.equal(rows.length, 1)
  assert.match(rows[0], /App Store \/ Google Play listing images.*never publishing/)
  const muse = JSON.parse(read('.muse-plugin/plugin.json'))
  const entry = JSON.stringify(muse).match(/\{"id":"launch-hermes","path":"([^"]+)"/)
  assert.ok(entry && existsSync(join(plugin, entry[1])))
  for (const manifest of ['.claude-plugin/plugin.json', '.muse-plugin/plugin.json']) assert.match(JSON.parse(read(manifest)).description, /launch-hermes/)
  for (const market of ['.muse-plugin/marketplace.json', '../.claude-plugin/marketplace.json']) assert.match(JSON.parse(read(market)).plugins[0].description, /launch-hermes/, market)
  assert.match(read('../README.md'), /^- \*\*launch-hermes\*\* — .*App Store and Google Play screenshot sets/m)
  assert.match(read('mods/ops-board/ops/state.ts'), /"id": "launch-hermes"/)   // the Help tab of the ops board
})
