// Loaded with `node --import`: the command line runs against this in place of the network. No test reaches Instagram.
// STUB says what happens at the one call that sends. Every POST is written to STUB_LOG first, as Instagram would have it.
import { appendFileSync } from 'node:fs';

const at = new Date(Date.now() - 3_600_000).toISOString();
globalThis.fetch = async (href, init) => {
  const { pathname, origin } = new URL(href), token = init.headers.authorization?.slice(7), unified = process.env.STUB_LOGIN === 'unified-login';
  if (origin !== (unified ? 'https://graph.facebook.com' : 'https://graph.instagram.com')) process.exit(8);
  if (init.method === 'POST') {
    if (process.env.STUB === 'die-before') process.exit(9);
    appendFileSync(process.env.STUB_LOG, init.body + '\n');
    if (process.env.STUB === 'die-after') process.exit(9);
    return Response.json({ recipient_id: '9', message_id: `m-${token}` });
  }
  if (pathname.endsWith('/comments')) {
    await new Promise((yes) => setTimeout(yes, 1500));   // two programs meet here
    return Response.json({ data: ['31', '32'].map((id) => ({ id, text: `GUIDE please, private words ${token}`, timestamp: at, username: `person${id}` })) });
  }
  if (/\/\d+$/.test(pathname)) return Response.json({ id: pathname.split('/').pop(), permalink: 'https://www.instagram.com/reel/Abc_1/' });
  return Response.json(unified ? { data: [{ id: '700', username: 'crane.yard' }] } : { user_id: '700', username: 'crane.yard' });
};
