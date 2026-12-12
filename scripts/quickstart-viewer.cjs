const { randomBytes, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function createViewer(html, editor) {
  const page = fs.readFileSync(path.join(__dirname, 'quickstart.html'));
  const script = require('esbuild').buildSync({
    entryPoints: [path.join(__dirname, '../src/quickstart-ui.ts')],
    bundle: true, write: false, target: 'es2022', minify: true,
  }).outputFiles[0].contents;
  const drawingPath = '/start/drawing/' + randomBytes(24).toString('hex');
  let ticket, expires, origin;
  function entry(port) {
    origin = 'http://127.0.0.1:' + port;
    ticket = randomBytes(24).toString('hex');
    expires = Date.now() + 120000;
    return origin + '/start/#' + ticket;
  }
  async function handle(req, res, pair) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const finish = (code, body = '', type = 'text/plain; charset=utf-8') =>
      res.writeHead(code, { 'Content-Type': type }).end(body);
    if (!origin || 'http://' + req.headers.host !== origin) return finish(403);
    if (req.method === 'GET' && req.url === '/start/') {
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; img-src data: blob:; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'");
      return finish(200, page, 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && req.url === '/start/app.js') return finish(200, script, 'text/javascript; charset=utf-8');
    if (req.method === 'GET' && req.url === drawingPath) {
      res.setHeader('Content-Security-Policy', "frame-ancestors 'self'; base-uri 'none'");
      return finish(200, html, 'text/html; charset=utf-8');
    }
    const pairing = req.url === '/start/pair';
    const capture = /^\/start\/capture\/([a-f0-9]{32})$/.exec(req.url);
    if (req.method !== 'POST' || !(pairing || req.url === '/start/pages' || capture)) return finish(404);
    if (req.headers.origin !== origin || (pairing && (!ticket || Date.now() >= expires))) return finish(403);
    const candidate = Buffer.from(req.headers.authorization || '');
    const expected = Buffer.from('Bearer ' + (pairing ? ticket : pair));
    if (candidate.length !== expected.length || !timingSafeEqual(candidate, expected)) return finish(403);
    if (pairing) {
      ticket = undefined;
      return finish(200, JSON.stringify({ pair, drawingPath }), 'application/json');
    }
    if (!editor) return finish(503);
    try {
      const result = capture ? await editor.capture(capture[1]) : await editor.pages();
      if (!result) return finish(409);
      return finish(200, JSON.stringify(result), 'application/json');
    } catch { return finish(503); }
  }
  return { entry, handle };
}
module.exports = { createViewer };
