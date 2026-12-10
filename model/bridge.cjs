const { createServer } = require('node:http');
const { randomBytes, timingSafeEqual } = require('node:crypto');

function createBridge(classify, token = randomBytes(16).toString('hex')) {
  const secret = Buffer.from('Bearer ' + token);
  let active = false;
  const server = createServer(async (req, res) => {
    // File viewers and the EDA iframe have different origins. Only the paired holder may query.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const finish = (status, value) => res.writeHead(status).end(JSON.stringify(value));
    if (req.url !== '/route') return finish(404, {});
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    if (req.method !== 'POST') return finish(405, {});
    const auth = Buffer.from(req.headers.authorization || '');
    if (auth.length !== secret.length || !timingSafeEqual(auth, secret)) return finish(401, { error: '配对码已失效或输入有误。请使用当前终端显示的配对码。' });
    if (active) return finish(429, { error: '模型正在回答另一个问题，请稍后再试。' });
    let body = '';
    try {
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        if (Buffer.byteLength(body) > 4096) return finish(413, { error: '问题过长。' });
      }
      const { kind, question } = JSON.parse(body);
      if (!['component', 'net'].includes(kind) || typeof question !== 'string' || !question.trim() || question.length > 480) return finish(400, { error: '请填写 480 字以内的问题。' });
      if (active) return finish(429, { error: '模型正在回答另一个问题，请稍后再试。' });
      active = true;
      try { return finish(200, await classify(kind, question.trim())); }
      catch (error) { return finish(502, { error: error.message }); }
      finally { active = false; }
    } catch { return finish(400, { error: '请求格式无效。' }); }
  });
  server.requestTimeout = 30000;
  return { server, token };
}

module.exports = { createBridge };
