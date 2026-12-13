const { createServer } = require('node:http');
const { randomBytes, timingSafeEqual } = require('node:crypto');

function createBridge(service, token = randomBytes(16).toString('hex')) {
  const secret = Buffer.from('Bearer ' + token);
  let active;
  const server = createServer(async (req, res) => {
    if (service.viewer && req.url.startsWith('/start/')) return service.viewer(req, res, token);
    // File viewers and the EDA iframe have different origins. Only the paired holder may query.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const finish = (status, value) => res.writeHead(status).end(JSON.stringify(value));
    if (!['/models', '/analyze','/catalog','/handbook'].includes(req.url)) return finish(404, { error: '请用相同版本的点读页面和本机服务。' });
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
      const { context, question, model, product, materials, cardSummary } = JSON.parse(body);
      const validProduct=p=>p && typeof p.code==='string' && /^C[1-9]\d{0,12}$/.test(p.code) &&
        typeof p.model==='string' && p.model.length>0 && p.model.length<=160 &&
        (p.url===undefined || typeof p.url==='string' && p.url.length<700) &&
        (p.ref===undefined || typeof p.ref==='string' && p.ref.length<=80) &&
        (p.pin===undefined || typeof p.pin==='string' && p.pin.length<=100) &&
        (p.topic===undefined || ['led','driver','reset','resistor','capacitor','device'].includes(p.topic));
      if (req.url==='/catalog' || req.url==='/handbook') {
        if (!validProduct(product)) return finish(400,{error:'请提供正确的立创编号和制造商型号。'});
        try {return finish(200,await (req.url==='/catalog'?service.lookup(product):service.handbook(product)));}
        catch (e) {return finish(502,{error:e.message || '商城资料读取失败。'});}
      }
      if (materials!==undefined && (!Array.isArray(materials) || materials.length>6 || !materials.every(validProduct))) return finish(400,{error:'手册复核对象无效。'});
      if (!service.validate(context) || typeof model !== 'string' || !model || model.length > 480 ||
          typeof question !== 'string' || !question.trim() || question.length > 480) return finish(400, { error: '请选取原理图对象、模型，并填写 480 字以内的问题。' });
      // Coalesce identical in-flight reads for the paired connection only.
      // Different circuits or models keep the existing single-request guard.
      if (active) {
        if (active.body !== body || !active.share) return finish(429, { error: '模型正在回答另一个问题，请稍后再试。' });
        try { return finish(200, service.joined(await active.result)); }
        catch (error) { return finish(502, { error: error.message }); }
      }
      try {
        const share = service.share?.(model);
        const result = service.analyze(model, context, question.trim(),materials,cardSummary === true && context.scope === 'component');
        active = {body,share,result};
        return finish(200, await result);
      } catch (error) { return finish(502, { error: error.message }); }
      finally { active = undefined; }
    } catch { return finish(400, { error: '请求格式无效。' }); }
  });
  server.requestTimeout = 30000;
  return { server, token };
}

module.exports = { createBridge };
