const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const port = Number(process.env.READER_PREVIEW_PORT || 4173);
const routes = new Map([
  ['/', ['iframe/index.html', 'text/html']],
  ['/iframe/panel.js', ['dist/panel.js', 'text/javascript']],
  ['/iframe/theme.css', ['iframe/theme.css', 'text/css']],
  ['/iframe/panel.css', ['iframe/panel.css', 'text/css']],
  ['/iframe/assembly.css', ['iframe/assembly.css', 'text/css']],
  ['/iframe/questions.css', ['iframe/questions.css', 'text/css']],
  ['/sample.json', ['tests/fixtures/sample.json', 'application/json']],
]);

createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  const route = routes.get(pathname);
  if (!route) {
    response.writeHead(404).end();
    return;
  }
  try {
    const [source, type] = route;
    let body = await readFile(path.join(root, source), 'utf8');
    if (pathname === '/') body = body.replace('<body>', '<body data-preview="true">');
    response.writeHead(200, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' }).end(body);
  } catch (error) {
    response.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' }).end('请先运行 npm run build。');
    console.error(error.message);
  }
}).listen(port, '127.0.0.1', () => console.log(`样板预览 http://127.0.0.1:${port}`));
