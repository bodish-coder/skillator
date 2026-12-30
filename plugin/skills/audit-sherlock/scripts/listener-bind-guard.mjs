#!/usr/bin/env node
/**
 * Obscura pattern: loopback bind by default; non-loopback needs a bearer/HMAC secret >= 32 bytes.
 * Shared by teams-uhura and audit-sherlock listener checks.
 */
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export function isLoopbackHost(host) {
  const h = String(host ?? '').trim().toLowerCase();
  if (!h) return false;
  if (LOOPBACK.has(h)) return true;
  if (h === '::ffff:127.0.0.1') return true;
  return false;
}

/** Decoded byte length of a hex, base64 or base64url secret. Plain strings count as UTF-8 bytes. */
export function secretByteLength(secret) {
  if (secret == null || secret === '') return 0;
  const s = String(secret);
  if (/^(?:[0-9a-f]{2})+$/i.test(s)) return s.length / 2;
  try {
    const b = Buffer.from(s, 'base64');
    if (b.length && /^[A-Za-z0-9+/_-]+=*$/.test(s.replace(/\s/g, ''))) return b.length;
  } catch {
    /* fall through */
  }
  return Buffer.byteLength(s, 'utf8');
}

const MIN_NON_LOOPBACK_BYTES = 32;

/**
 * @param {{ host?: string, token?: string }} o
 * @throws {Error} when bind would be unsafe
 */
export function assertListenAllowed({ host = '127.0.0.1', token }) {
  const h = String(host).trim();
  if (!isLoopbackHost(h)) {
    const n = secretByteLength(token);
    if (n < MIN_NON_LOOPBACK_BYTES) {
      throw new Error(
        `refused: bind ${h} needs a secret of at least ${MIN_NON_LOOPBACK_BYTES} bytes (got ${n}) — use 127.0.0.1 or a longer token`,
      );
    }
  }
  return h;
}

function selftest() {
  assertListenAllowed({ host: '127.0.0.1', token: 'short' });
  const tok32 = Buffer.from('a-32-byte-security-token-for-tst').toString('base64');
  assertListenAllowed({ host: '127.0.0.1', token: tok32 });
  assertListenAllowed({ host: '0.0.0.0', token: tok32 });
  try {
    assertListenAllowed({ host: '0.0.0.0', token: Buffer.from('tooshort').toString('base64') });
    console.error('selftest fail: expected refuse on short token + non-loopback');
    process.exit(1);
  } catch (e) {
    if (!/refused:/.test(String(e.message))) {
      console.error('selftest fail: wrong error', e);
      process.exit(1);
    }
  }
  assertListenAllowed({ host: '192.168.1.1', token: tok32 });
  for (const token of [undefined, '', Buffer.alloc(31, 1).toString('base64'), 'x-'.repeat(15) + 'x',
    Buffer.alloc(24, 0xfb).toString('base64url'), Buffer.alloc(31, 0xfb).toString('base64url'), Buffer.alloc(24, 0xfb).toString('hex')]) {
    for (const host of ['0.0.0.0', '::', '192.168.1.1', '']) {
      let refused = false;
      try { assertListenAllowed({ host, token }); } catch { refused = true; }
      if (!refused) { console.error(`selftest fail: ${host} allowed with ${token}`); process.exit(1); }
    }
  }
  for (const encoding of ['base64', 'base64url', 'hex']) assertListenAllowed({ host: '0.0.0.0', token: Buffer.alloc(32, 0xfb).toString(encoding) });
  assertListenAllowed({ host: '0.0.0.0', token: 'plain text with spaces, 32 bytes' });
  console.log('selftest ok: listener-bind-guard');
}

if (process.argv[2] === '--selftest') {
  selftest();
}
