// F330: each promise of studio-loki stands in the place where the agent reads it, and the old name still works.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

const plugin = resolve(import.meta.dirname, '../../..')
const read = path => readFileSync(join(plugin, path), 'utf8').replaceAll('\r\n', '\n')
const flat = text => text.replace(/\s+/g, ' ')
const raw = read('skills/studio-loki/SKILL.md')
const sections = text => Object.fromEntries(text.split(/^## /m).slice(1).map(s => [s.split('\n')[0], flat(s)]))
const skill = sections(raw)
const stage = n => skill[Object.keys(skill).find(k => k.startsWith(`Stage ${n}:`))]
const ref = name => flat(read(`skills/studio-loki/references/${name}.md`))
const has = (text, ...wanted) => { for (const w of wanted) w instanceof RegExp ? assert.match(text, w) : assert.ok(text.includes(w), 'missing: ' + w) }

test('F330: one platform question, and the cases without it', () => {
  const s = skill['First question: YouTube, Instagram or both']
  has(s, '**"YouTube, Instagram or both?"**', 'one question', 'The user already said it', 'A scheduled run', '`Versions`', '`Platforms:`')
})

test('F330: each stage names its skills, what it takes and its own rule without them', () => {
  const wanted = {
    1: ['tube-scout-loki', 'insta-scout-loki'], 3: ['tube-write-loki', 'insta-write-loki'], 4: ['insta-draw-loki', 'reel-arwen'],
    5: ['tube-cut-loki', 'insta-cut-loki'], 6: ['tube-write-loki', 'insta-write-loki', 'insta-reply-loki'], 7: ['tube-cut-loki', 'insta-cut-loki'],
  }
  for (const [n, names] of Object.entries(wanted)) {
    const body = raw.split(/^## /m).find(s => s.startsWith(`Stage ${n}:`))
    has(body, '| Skill | Take from it | Not installed |')
    for (const name of names) {
      const cells = body.split('\n').find(l => l.startsWith(`| \`${name}\` |`))?.split('|').map(c => c.trim())
      assert.ok(cells?.[2] && cells?.[3], `stage ${n}: ${name} needs a row with both cells`)
    }
    for (const name of names) if (name !== 'insta-reply-loki') assert.ok(existsSync(join(plugin, 'skills', name, 'SKILL.md')), name)
  }
  has(skill['How the special skills work here'], 'tell the user in one line which skill is missing')
})

test('F330: the commands that the text names are in the skills', () => {
  const usage = { 'tube-scout-loki/scripts/tube.mjs': ['trends', '--channels', '--find'], 'tube-cut-loki/scripts/tube-lists.mjs': ['cuts', 'chapters', '--check', 'retention'], 'insta-scout-loki/scripts/insta.mjs': ['stats'], 'insta-draw-loki/scripts/insta-draw.mjs': ['--size', '--out', '1080x1920'] }
  for (const [file, words] of Object.entries(usage)) for (const w of words) { has(read('skills/' + file), w); has(flat(raw), w) }
})

test('F330: the rules of the special skills that do not fit this run are settled', () => {
  has(skill['How the special skills work here'], 'never posts', 'after Decision 3', 'never changes media', '`research.md` is that source', 'choose yourself', 'estimate', '20 to 55 seconds')
})

test('F330: both means one research and two real versions', () => {
  has(ref('platforms'), 'One research', '16:9', '9:16', '20 to 90 seconds', 'own hook', 'Never crop the long video', 'planned one time', 'made for both frames', 'two columns', 'cost of each version')
  has(ref('platforms'), /checked 2026-12-31/, 'https://support.google.com/youtube/answer/15424877', 'https://help.instagram.com/225190788256708')
  has(stage(3), '[references/platforms.md](references/platforms.md)', 'two columns')
})

test('F330: each platform has its own end, and no empty keyword promise', () => {
  const p = ref('platforms')
  has(p, 'subscribe', 'the next video', 'in the description', 'Comment GUIDE', 'Different for each video', 'by accident')
  has(p, 'No promise without a sender', 'answer by hand', 'token')
  has(stage(3), 'insta-reply-loki', 'before you write the Instagram end')
})

test('F330: the PDF is made with the graphics and is public only after Decision 3', () => {
  has(stage(4), 'same time as the graphics', '[references/give-away.md](references/give-away.md)')
  has(stage(3), 'outline of the give-away')
  has(ref('give-away'), '1 to 4 pages', 'source', 'no more than `research.md`', 'Look at each page', 'before Decision 3', 'only after Decision 3', 'channel.md')
  has(skill['First run: setup'], 'Where the give-away files are public')
})

test('F330: three decisions, and the third shows everything that goes out', () => {
  has(flat(raw), 'The user decides three things')
  assert.deepEqual([...raw.matchAll(/^\*\*Decision (\d): /gm)].map(m => m[1]), ['1', '2', '3'])
  assert.deepEqual([...raw.matchAll(/^## Stage \d: .*\((Decision \d)\)$/gm)].map(m => m[1]), ['Decision 1', 'Decision 2', 'Decision 3'])
  for (const file of ['platforms', 'give-away', 'services', 'publish', 'setup']) assert.doesNotMatch(ref(file), /Decision [4-9]|(?<!repair, not a )fourth decision/i, file)
  has(stage(6), 'Ask for publishing and for this message together', 'the PDF', 'the keyword', 'exact private message with its link', '[references/publish.md](references/publish.md)')
  has(ref('publish'), 'run --dry-run', 'after the Reel is live', 'word for word', 'All the same: run `yes', 'never run `yes`', 'a repair, not a fourth decision')
})

test('F330: a folder from before works on', () => {
  has(skill['A folder from before studio-loki'], 'Do not ask the platform question', 'one version', 'no keyword', 'not have to change')
})

test('F330: the old name points here, and every list has the new one', () => {
  const old = read('skills/video-magic-loki/SKILL.md')
  assert.match(old, /^---\nname: video-magic-loki\n/)
  has(flat(old), '`skillator:studio-loki` - invoke that now', 'one release')
  assert.ok(old.length < 1500, 'a pointer only')
  assert.match(raw, /^---\nname: studio-loki\n/)
  const muse = read('.muse-plugin/plugin.json')
  for (const id of ['studio-loki', 'video-magic-loki']) has(muse, `"path": "skills/${id}/SKILL.md"`)
  has(read('../README.md'), '- **studio-loki**')
  const rows = read('skills/grayskull-power/references/routing.md').split('\n').filter(l => l.startsWith('| ') && l.includes('`studio-loki`'))
  assert.equal(rows.length, 1)
  has(rows[0], "make this week's video")
  has(read('skills/grayskull-power/SKILL.md'), '`studio-loki`')
})

test('F332: the first run sets the Instagram account, the Meta app and the public place, and each can wait', () => {
  has(skill['First run: setup'], '[references/setup.md](references/setup.md)', 'Instagram account', 'Meta app', 'Where the give-away files are public', 'change my studio settings')
  const s = ref('setup')
  has(s, '`Instagram account`', '`Instagram reply`', '`Give-away place`', 'Set it up now', 'Later', 'I answer by hand', 'No keyword')
  has(s, 'only for Instagram', 'one step at a time', 'skillator:insta-reply-loki', 'never in `channel.md`', 'their own terminal', 'without a login', 'business or creator')
  has(skill['A folder from before studio-loki'], 'references/setup.md')
  has(read('skills/insta-reply-loki/scripts/insta-reply.mjs'), "'none stored'")   // the words that setup.md looks for
})

test('A318: nothing is public before the yes, nothing goes out two times, and no empty promise goes live', () => {
  const p = ref('publish')
  has(p, 'Upload as private only', 'An unlisted link is already publishing')
  assert.doesNotMatch(p, /private or unlisted|publish without the rule/)
  has(p, 'hold the Reel', 'or change its end')
  has(p, 'Before each step, read `status.md`', 'Write each link to `status.md` at once', 'never publish it again', 'look at the account first')
})

test('A318: what was approved is a number, also for one stage, and other platforms have a step', () => {
  has(flat(raw), 'The approved limit is the bill of Decision 2', 'not the larger limit in `channel.md`')
  has(flat(raw), 'One stage alone changes no rule', 'no paid job without an approved bill', 'nothing is published without Decision 3')
  has(ref('publish'), '**Another platform**', 'LinkedIn')
})

test('F330: each reference is named in SKILL.md', () => {
  for (const file of ['platforms', 'give-away', 'services', 'publish', 'setup']) has(raw, `(references/${file}.md)`)
})
