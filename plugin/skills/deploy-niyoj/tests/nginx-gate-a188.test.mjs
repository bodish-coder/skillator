// A188: the real deploy.sh template, run by real bash with stub commands on
// PATH. A failing `nginx -t` (or reload) must fail the deploy and never print
// Live. `nginx -t && systemctl reload nginx` did not: under set -e a failure in
// a non-final AND-list does not abort, so the script went on to "✓ Live", exit 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, chmodSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname, delimiter } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const TEMPLATES_PATH = join(HERE, '..', 'references', 'templates.md');

function extractDeployScript(markdown) {
  const section = markdown.match(/## 3\.\s*`deploy\/deploy\.sh`([\s\S]*?)(?=\n## [0-9]|$)/);
  assert.ok(section, 'deploy.sh section in templates.md');
  const block = section[1].match(/```bash\n([\s\S]*?)```/);
  assert.ok(block, 'bash block in deploy.sh section');
  return block[1];
}

function findBash() {
  const candidates = process.platform === 'win32'
    ? [join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'usr', 'bin', 'bash.exe'), 'bash']
    : ['bash', '/bin/bash', '/usr/bin/bash'];
  for (const bin of candidates) {
    const r = spawnSync(bin, ['-c', 'echo ok'], { encoding: 'utf8' });
    if (!r.error && r.status === 0 && (r.stdout || '').trim() === 'ok') return bin;
  }
  return null;
}

const BASH = findBash();

function runDeploy({ nginxTest = 0, reload = 0 }) {
  const tmp = mkdtempSync(join(tmpdir(), 'a188-deploy-'));
  try {
    const bin = join(tmp, 'bin');
    const app = join(tmp, 'app');
    const avail = join(tmp, 'sites-available');
    const enabled = join(tmp, 'sites-enabled');
    const trace = join(tmp, 'trace.log');
    for (const d of [bin, join(app, 'deploy'), join(app, 'frontend'), avail, enabled]) mkdirSync(d, { recursive: true });
    writeFileSync(join(app, 'deploy', 'maintenance.html'), '<html></html>\n');
    writeFileSync(join(app, 'deploy', 'nginx.conf.template'), 'server { server_name $SUBDOMAIN; }\n');
    writeFileSync(trace, '');
    const stub = (name, body) => {
      const p = join(bin, name);
      writeFileSync(p, `#!/usr/bin/env bash\necho "${name} $*" >> "$TRACE_FILE"\n${body}\n`);
      chmodSync(p, 0o755);
    };
    for (const n of ['apt-get', 'ufw', 'curl', 'ln', 'certbot', 'sleep', 'npm', 'docker', 'df']) stub(n, 'exit 0');
    stub('envsubst', 'cat');
    stub('nginx', `[ "$1" = "-t" ] && exit ${nginxTest}\nexit 0`);
    stub('systemctl', `exit ${reload}`);
    const script = extractDeployScript(readFileSync(TEMPLATES_PATH, 'utf8'))
      .replace('APP_DIR=/opt/<app>', `APP_DIR="${app.replace(/\\/g, '/')}"`)
      .replaceAll('/etc/nginx/sites-available/<app>', `${avail.replace(/\\/g, '/')}/app`)
      .replaceAll('/etc/nginx/sites-enabled/<app>', `${enabled.replace(/\\/g, '/')}/app`);
    const scriptPath = join(app, 'deploy', 'deploy.sh');
    writeFileSync(scriptPath, script);
    const res = spawnSync(BASH, [scriptPath], {
      cwd: app,
      encoding: 'utf8',
      env: { ...process.env, PATH: [bin, dirname(BASH), process.env.PATH].join(delimiter), TRACE_FILE: trace.replace(/\\/g, '/') },
    });
    return {
      status: res.status,
      stdout: res.stdout || '',
      stderr: res.stderr || '',
      trace: readFileSync(trace, 'utf8').split(/\r?\n/).filter(Boolean),
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

test('A188: stub nginx -t exit 1 fails the deploy, no Live, no reload, no certbot', { skip: !BASH && 'no bash' }, () => {
  const r = runDeploy({ nginxTest: 1 });
  assert.notEqual(r.status, 0, `deploy must exit non-zero, stdout: ${r.stdout}`);
  assert.doesNotMatch(r.stdout, /Live/, 'Live must not be printed');
  assert.match(r.stderr, /nginx config test failed/);
  assert.ok(r.trace.includes('nginx -t'), 'nginx -t ran');
  assert.ok(!r.trace.some((t) => t.startsWith('systemctl reload')), 'no reload after a failed test');
  assert.ok(!r.trace.some((t) => t.startsWith('certbot')), 'no certbot after a failed test');
});

test('A188: stub systemctl reload exit 1 fails the deploy, no Live', { skip: !BASH && 'no bash' }, () => {
  const r = runDeploy({ reload: 1 });
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.stdout, /Live/);
  assert.match(r.stderr, /nginx reload failed/);
});

test('A188: all stubs succeed - exit 0 and Live is the last line', { skip: !BASH && 'no bash' }, () => {
  const r = runDeploy({});
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout.trimEnd().split('\n').at(-1), /✓ Live$/);
});
