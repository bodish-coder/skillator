import { test, expect } from 'claude-code/testing'
import { meOf, parseGitConfigEmail, parseTeam, sessionCode, sessionTag } from '../hooks/lib/team'

// team.md as ticket-meta `team add` writes it: the member line, then an indented
// `  name:` line straight under it (T2b). The old shape, with no name, still reads.
test('team: the name line under a member is read', () => {
  const team = parseTeam('# Team\n\n- @asha: asha@x.com\n  name: Asha Rao\n- @vidul: Vidul@ikran.in, V2@X.com\n  name: Vidul Ikran\n')
  expect(team).toEqual([
    { handle: '@asha', emails: ['asha@x.com'], name: 'Asha Rao' },
    { handle: '@vidul', emails: ['vidul@ikran.in', 'v2@x.com'], name: 'Vidul Ikran' },
  ])
  expect(meOf(team, 'v2@x.com')).toBe('@vidul')
})

test('team: a member with no name line has no name; a stray name line names nobody', () => {
  const team = parseTeam('  name: Nobody\n- @asha: a@b\n\n  name: Too Late\n- @neo: n@x\r\n  name: Neo\r\n')
  expect(team).toEqual([{ handle: '@asha', emails: ['a@b'] }, { handle: '@neo', emails: ['n@x'], name: 'Neo' }])
  expect('name' in team[0]!).toBe(false)
})

test('team: the old shape still reads', () => {
  expect(parseTeam('- @vidul: vidul@ikran.in\n- @asha: asha@example.com\n'))
    .toEqual([{ handle: '@vidul', emails: ['vidul@ikran.in'] }, { handle: '@asha', emails: ['asha@example.com'] }])
})

// Review fix: the member line is ticket-meta's (`^[ \t]*[-*][ \t]*@[A-Za-z0-9_.-]+[ \t]*:`),
// the handle kept as written (ticket-meta assign / team remove match it exactly).
test('team: member lines as ticket-meta reads them - case kept, dots, * bullets, no space after the bullet', () => {
  const team = parseTeam('- @Asha: A@x.com\n- @j.doe: j@x.com\n* @neo: n@x.com\n-@kai : k@x.com\n\t- @sub: s@x.com\n  name: Sub\n  name: Sub Two\n')
  expect(team.map(m => m.handle)).toEqual(['@Asha', '@j.doe', '@neo', '@kai', '@sub'])
  expect(team[0]!.emails).toEqual(['a@x.com'])
  expect(team[4]!.name).toBe('Sub Two')                 // ticket-meta: the last name line under it
  expect(meOf(team, 'a@x.com')).toBe('@Asha')
})

// F80: one `lead: @handle` line under `# Team` marks that member the lead; a second
// lead line (hand-written) is ignored, as ticket-meta reads the first.
test('team: F80 the one lead line marks its member', () => {
  const team = parseTeam('# Team\nlead: @neo\nlead: @asha\n\n- @asha: a@x\n- @neo: n@x\r\n  name: Neo\r\n')
  expect(team).toEqual([{ handle: '@asha', emails: ['a@x'] }, { handle: '@neo', emails: ['n@x'], name: 'Neo', lead: true }])
  expect(parseTeam('- @asha: a@x\n').some(m => m.lead)).toBe(false)
})

// F80 review: me as ticket-meta whoami finds it - SKILLATOR_ME (a member, @ optional)
// overrides the email; one not on the team is nobody, never a fall back to the email.
test('team: F80 SKILLATOR_ME overrides the email for me', () => {
  const team = parseTeam('- @asha: a@x\n- @neo: n@x\n')
  expect(meOf(team, 'a@x', 'neo')).toBe('@neo')
  expect(meOf(team, '', '@neo')).toBe('@neo')
  expect(meOf(team, 'a@x', '@ghost')).toBe(null)
  expect(meOf(team, 'a@x', null)).toBe('@asha')
})

// F97: the session tag as ticket-meta session_tag - SKILLATOR_SESSION (one leading @ off,
// lower-cased), else cc-<F109 4-char code of the raw id>; must be [a-z0-9_-]+.
test('team: F97 sessionTag as ticket-meta session_tag', () => {
  expect(sessionTag('@Sher-1', 'x')).toBe('sher-1')
  expect(sessionTag('@@bad', 'x')).toBe(null)                         // one @ stripped; '@bad' fails the charset
  expect(sessionTag('', '982c2a-ab12-cd34-EF56')).toBe('cc-baru')
  expect(sessionTag(null, 'sid-1')).toBe('cc-icym')
  expect(sessionTag(undefined, 'ab')).toBe('cc-02jn')
  // F109: the vectors ticket-meta.sh and .ps1 pin too
  expect(['0a1b-4c5d-AB12CD', 'x-ab12cd', 'x-ffffff', '147ee797-591f-4b4f-98fa-687ea69de7d9', '000000000000000000000000000000000000'].map(sessionCode)).toEqual(['o0kb', 'nzua', '5qtl', 'im79', 'bglc'])
  // review: a dashless SKILLATOR_SESSION is refused - the dash tells a tag from a title's (@handle)
  expect(() => sessionTag('@sher', 'x')).toThrow("SKILLATOR_SESSION must be @<agent>-<id>, not '@sher'")
  expect(sessionTag('', '')).toBe(null)
  expect(sessionTag('a b', 'sid-1')).toBe(null)                       // a space: not a file name
})

// F97: me as ticket-meta me_of - the F92 session owner file first, no fall-through.
test('team: F97 the session owner file wins over SKILLATOR_ME and the email, and never falls through', () => {
  const team = parseTeam('- @asha: a@x\n- @sher: s@x\n')
  expect(meOf(team, 'a@x', 'asha', '@sher')).toBe('@sher')
  expect(meOf(team, 'a@x', 'asha', '@ghost')).toBe(null)
  expect(meOf(team, 'a@x', 'asha', '')).toBe(null)                    // the file is there, its line empty
  expect(meOf(team, 'a@x', 'asha', null)).toBe('@asha')
  expect(meOf(team, 'a@x', null, undefined)).toBe('@asha')
  expect(meOf(team, 'a@x', null, '@Sher')).toBe(null)                 // exact, case kept, as grep -qxF
})

// F162: when no session owner file, SKILLATOR_ME, or email is present, meOf falls back to the team lead;
// parseGitConfigEmail reads [user] email from .git/config or ~/.gitconfig.
test('team: F162 meOf falls back to team lead when email is empty and parseGitConfigEmail reads [user] email', () => {
  const team = parseTeam('# Team\nlead: @sher\n\n- @sher: shamsherr@ikran.in, admin@ikran.in\n  name: shamsher\n- @asha: a@x\n')
  expect(meOf(team, '')).toBe('@sher')
  expect(meOf(team, '', null, null)).toBe('@sher')
  expect(meOf(team, 'admin@ikran.in')).toBe('@sher')
  expect(parseGitConfigEmail('[core]\n\trepositoryformatversion = 0\n[user]\n\tname = Sher\n\temail = Admin@Ikran.in # comment\n')).toBe('admin@ikran.in')
  expect(parseGitConfigEmail('[core]\n\tbare = false\n')).toBe(null)
})

// F207: an indented `role:` line beside `name:` keeps the member's block open, either order
test('F207 parseTeam: role lines keep the name and record the roles', () => {
  const team = parseTeam('- @asha: a@x.com\n  role: live-tester\n  name: Asha Rao\n- @neo: n@x\n  name: Neo\n  role: lead, live-tester\n- @bo: b@x\n')
  expect(team.map(m => [m.handle, m.name ?? null, m.roles ?? null])).toEqual([['@asha', 'Asha Rao', ['live-tester']], ['@neo', 'Neo', ['lead', 'live-tester']], ['@bo', null, null]])
})
