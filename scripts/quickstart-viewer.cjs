const { randomBytes, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function createViewer(html) {
  const page = fs.readFileSync(path.join(__dirname, 'quickstart.html'));
  const drawingPath = '/start/drawing/' + randomBytes(24).toString('hex');
  let ticket, expires, origin;
  function entry(port) {
    origin = 'http://127.0.0.1:' + port;
    ticket = randomBytes(24).toString('hex');
    expires = Date.now() + 120000;
    return origin + '/start/#' + ticket;
  }
  function handle(req, res, pair) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const finish = (code, body = '', type = 'text/plain; charset=utf-8') =>
      res.writeHead(code, { 'Content-Type': type }).end(body);
    if (!origin || 'http://' + req.headers.host !== origin) return finish(403);
    if (req.method === 'GET' && req.url === '/start/') {
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'");
      return finish(200, page, 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && req.url === drawingPath) {
      res.setHeader('Content-Security-Policy', "frame-ancestors 'self'; base-uri 'none'");
      return finish(200, html, 'text/html; charset=utf-8');
    }
    if (req.method !== 'POST' || req.url !== '/start/pair') return finish(404);
    if (req.headers.origin !== origin || !ticket || Date.now() >= expires) return finish(403);
    const candidate = Buffer.from(req.headers.authorization || '');
    const expected = Buffer.from('Bearer ' + ticket);
    if (candidate.length !== expected.length || !timingSafeEqual(candidate, expected)) return finish(403);
    ticket = undefined;
    return finish(200, JSON.stringify({ pair, drawingPath }), 'application/json');
  }
  return { entry, handle };
}
module.exports = { createViewer };
