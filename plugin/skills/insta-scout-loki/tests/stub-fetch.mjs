// Loaded with `node --import`: the command line runs against this in place of the network.
// Every answer repeats the token, as Meta's paging links and error messages can.
globalThis.fetch = async (url, { headers }) => {
  const token = headers.authorization?.slice(7) ?? new URL(url).searchParams.get('access_token');
  if (process.env.STUB === 'throw') throw new Error(`failed: ${url} ${token}`);
  if (process.env.STUB === 'error') return Response.json({ error: { code: 1, message: `bad ${token}` } }, { status: 400 });
  if (process.env.STUB === 'html') return new Response(`<p>${token}</p>`);
  const { pathname } = new URL(url);
  if (pathname.endsWith('/insights')) return Response.json({ data: [{ name: 'views', values: [{ value: 5 }] }], paging: { next: `${url}?access_token=${token}` } });
  if (pathname.endsWith('/media')) return Response.json({ data: [{ id: '1', permalink: `https://www.instagram.com/p/a/?access_token=${token}` }], paging: { next: `${url}&access_token=${token}` } });
  if (pathname.endsWith('/stories')) return Response.json({ data: [] });
  return Response.json({ username: 'crane.yard' });
};
