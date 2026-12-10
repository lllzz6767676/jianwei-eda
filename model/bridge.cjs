const { createServer } = require('node:http');
const { randomBytes, timingSafeEqual } = require('node:crypto');

function createBridge(service, token = randomBytes(16).toString('hex')) {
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
    if (!['/models', '/analyze'].includes(req.url)) return finish(404, { error: '请用相同版本的点读页面和本机服务。' });
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    if (req.method !== 'POST') return finish(405, {});
    const auth = Buffer.from(req.headers.authorization || '');
    if (auth.length !== secret.length || !timingSafeEqual(auth, secret)) return finish(401, { error: '配对码已失效或输入有误。请使用当前终端显示的配对码。' });
    let body = '';
    let bytes = 0;
    try {
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        bytes += Buffer.byteLength(chunk);
        if (bytes > 160000) return finish(413, { error: '接线数据过大，请选择具体元件或线路。' });
      }
      if (req.url === '/models') {
        try { return finish(200, await service.list()); }
        catch (error) { return finish(502, { error: error.message.startsWith('读取云端模型失败') ? error.message : '读取模型失败，请检查已配置的模型服务。' }); }
      }
      const { context, question, model } = JSON.parse(body);
      if (!service.validate(context) || typeof model !== 'string' || !model || model.length > 480 ||
          typeof question !== 'string' || !question.trim() || question.length > 480) return finish(400, { error: '请选取原理图对象、模型，并填写 480 字以内的问题。' });
      if (active) return finish(429, { error: '模型正在回答另一个问题，请稍后再试。' });
      active = true;
      try { return finish(200, await service.analyze(model, context, question.trim())); }
      catch (error) { return finish(502, { error: error.message }); }
      finally { active = false; }
    } catch { return finish(400, { error: '请求格式无效。' }); }
  });
  server.requestTimeout = 30000;
  return { server, token };
}

module.exports = { createBridge };
