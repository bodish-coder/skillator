// A293: each installer puts PLATFORMS.md, PRACTICE.md and practice/ beside the skill folders, one
// level nearer than in the repo. A link in a skill must lead to a file in both places.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrokenLinks } from './check-skill-layout.mjs';

const plugin = fileURLToPath(new URL('../../', import.meta.url));
// By full path, as in muse-installer.test.mjs: a PowerShell window often has no sh on PATH.
const windows = process.platform === 'win32';
const sh = windows ? join(process.env.ProgramFiles, 'Git/usr/bin/sh.exe') : '/bin/sh';
const powershell = join(process.env.SystemRoot ?? '', 'System32/WindowsPowerShell/v1.0/powershell.exe');
const installers = {
  'install.sh': { command: sh, args: [join(plugin, 'install.sh'), '--force', '--target-host', 'gemini', '--target-profile'] },
  'install.ps1': { command: powershell, args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(plugin, 'install.ps1'), '-Force', '-TargetHost', 'gemini', '-TargetProfile'], onlyWindows: true },
};

for (const [name, { command, args, onlyWindows }] of Object.entries(installers)) {
  test(`${name}: each link of an installed skill leads to a file`, { skip: onlyWindows && !windows }, () => {
    // Only this temporary home and profile are written, never the real ones.
    const home = mkdtempSync(join(tmpdir(), 'skillator-links-'));
    try {
      const profile = join(home, 'profile');
      mkdirSync(profile);
      const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, '.codex') };
      const run = spawnSync(command, [...args, profile], { env, encoding: 'utf8' });
      assert.equal(run.status, 0, run.error?.message ?? run.stdout + run.stderr);
      const skills = readdirSync(join(profile, 'skills')).filter(skill => existsSync(join(profile, 'skills', skill, 'SKILL.md')));
      assert.ok(skills.includes('tasks-sentinels') && skills.includes('relay-morpheus'), skills.join(' '));
      const inSkill = ({ path }) => skills.includes(path.split('/')[1]);
      assert.deepEqual(findBrokenLinks({ root: profile, skillsDir: 'skills' }).filter(inSkill), []);
    } finally {
      rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });
}
