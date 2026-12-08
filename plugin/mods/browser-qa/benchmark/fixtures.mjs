import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { createServer } from 'node:http'

const html = (body) => '<!doctype html><html lang="en"><meta charset="utf-8">'
  + '<title>Browser QA fixture</title><link rel="icon" href="data:,">' + body + '</html>'

const routes = {
  '/': ['text/html', html(
    '<h1>Browser QA fixture</h1><div id="app"></div><script type="module" src="/app.js"></script>'
    + '<form action="/submitted"><label>Name <input name="name"></label>'
    + '<button type="submit">Submit</button></form><iframe title="Fixture frame" src="/frame"></iframe>',
  )],
  '/app.js': ['text/javascript', `
    import { label } from '/label.js';
    const button = document.createElement('button');
    button.textContent = label;
    button.onclick = () => {
      document.querySelector('#app').textContent = 'Rendered after interaction';
    };
    document.querySelector('#app').appendChild(button);
  `],
  '/label.js': ['text/javascript', 'export const label = "Render view";'],
  '/frame': ['text/html', html('<p>Owned frame content</p>')],
  '/submitted': ['text/html', html('<h1>Fixture submitted</h1>')],
}

export async function startFixture() {
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://127.0.0.1')
    const route = Object.hasOwn(routes, pathname) && routes[pathname]
    if (!route) {
      response.writeHead(404).end()
      return
    }
    const [type, body] = route
    response.writeHead(200, {
      'Content-Type': type + '; charset=utf-8',
      'Content-Security-Policy': "default-src 'self'; img-src data:; form-action 'self'; base-uri 'none'",
      'Cache-Control': 'no-store',
    }).end(body)
  })
  const listening = once(server, 'listening')
  server.listen(0, '127.0.0.1')
  await listening
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => {
      server.close(resolve)
      server.closeAllConnections()
    }),
  }
}

export const firstAction = async (page, origin) => {
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  assert.equal(await page.locator('h1').textContent(), 'Browser QA fixture')
}

export const otherChecks = {
  javascript: async (page) => {
    await page.getByRole('button', { name: 'Render view' }).click()
    assert.equal(await page.locator('#app').textContent(), 'Rendered after interaction')
  },
  iframe: async (page) => {
    const frame = page.frameLocator('iframe[title="Fixture frame"]')
    assert.equal(await frame.locator('p').textContent(), 'Owned frame content')
  },
  screenshot: async (page) => {
    const png = await page.screenshot({ type: 'png' })
    assert.ok(png.length > 33, 'expected a PNG image')
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    assert.equal(png.subarray(12, 16).toString('ascii'), 'IHDR')
    assert.ok(png.readUInt32BE(16) > 0 && png.readUInt32BE(20) > 0)
  },
  form: async (page, origin) => {
    await page.getByLabel('Name').fill('fixture user')
    await Promise.all([
      page.waitForURL((url) => url.origin === origin && url.pathname === '/submitted'),
      page.getByRole('button', { name: 'Submit' }).click(),
    ])
    assert.equal(new URL(page.url()).searchParams.get('name'), 'fixture user')
    assert.equal(await page.locator('h1').textContent(), 'Fixture submitted')
  },
}
