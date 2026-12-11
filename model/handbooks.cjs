const { createHash } = require('node:crypto');

// Only product IDs, model names and public catalog URLs leave this process for the mall.
const terms = {
  led: /forward voltage|forward current|正向电压|正向电流|光电参数/i,
  driver: /output driving current|current source|source current|sink current|output voltage|输出电流|驱动电流/i,
  reset: /NRST pin characteristics|reset threshold|reset input|weak pull.up|reset release|复位阈值|复位输入/i,
  resistor: /rated power|power rating|working voltage|resistance range|额定功率|工作电压|阻值范围/i,
  capacitor: /rated voltage|capacitance|bias characteristics|额定电压|电容量|直流偏压/i,
  device: /recommended operating|electrical characteristics|operating conditions|电气特性|工作条件|电学参数/i,
};
const pinTable = /pin (?:functions?|descriptions?|definitions?|configurations?|assignment)|pinout|terminal functions?|引脚(?:功能|定义|说明|配置)|管脚(?:功能|定义|排列)/i;
const pinFunction = /output enable|three.state|high.impedance|\b[AB][1-8]?Y\b|\b(?:base|collector|emitter|anode|cathode)\b|基极|集电极|发射极|阳极|阴极|使能|高阻/i;
function linesOf(items) {
  const rows = [];
  for (const t of items
    .filter((t) => t.str?.trim())
    .sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4])) {
    const y = t.transform[5],
      last = rows.at(-1);
    const row = last && Math.abs(last.y - y) < 2.4 ? last : { y, values: [] };
    if (row !== last) rows.push(row);
    row.values.push([t.transform[4], t.str]);
  }
  return rows.map((r) =>
    r.values
      .sort((a, b) => a[0] - b[0])
      .map((v) => v[1])
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}
function passages(pages, part) {
  const term = terms[part.topic] || terms.device,
    pin = typeof part.pin === 'string' ? part.pin.split(/[^A-Za-z0-9_]/)[0].toUpperCase() : '';
  const matches = [];
  for (const [i, lines] of pages.entries()) {
    if (lines.some((l) => /^contents$|^list of tables$|^revision history$|^目录$/i.test(l.trim()))) continue;
    const candidates = [];
    for (let j = 0; j < lines.length; j++) {
      const at = lines[j];
      const devicePin = part.topic === 'device' && (pinTable.test(at) || pinFunction.test(at));
      if (/\.{5}/.test(at) || (!devicePin && !term.test(at) && !(pin && at.toUpperCase().includes(pin)))) continue;
      const context = lines.slice(Math.max(0, j - 2), j + 7).join(' | ');
      if (!/\d/.test(context)) continue;
      const score =
        (term.test(at) ? 4 : 0) +
        (devicePin && pinFunction.test(context) ? 8 : 0) +
        (pin && context.toUpperCase().includes(pin) ? 6 : 0) +
        (/\b(?:mA|mV|V|kΩ|kΩ|MHz|°C|mW)\b|电压|电流|μA/i.test(context) ? 3 : 0) +
        (/maximum|minimum|typical|极限|Min\b|Max\b|IF\s*=|must not/i.test(context) ? 2 : 0) +
        (part.topic === 'led' && /forward voltage|正向电压/i.test(at) ? 5 : 0);
      candidates.push({ page: i + 1, score, text: context.slice(0, 620), line: j });
    }
    candidates.sort((a, b) => b.score - a.score);
    if (candidates[0]) {
      matches.push(candidates[0]);
      const other = candidates.find((p) => Math.abs(p.line - candidates[0].line) > 7);
      if (other) matches.push(other);
    }
  }
  return matches
    .sort((a, b) => b.score - a.score || a.page - b.page)
    .slice(0, 3)
    .map(({ page, text }) => ({ page, text }));
}
async function extract(bytes) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const doc = await task.promise,
      pages = [];
    for (let n = 1; n <= Math.min(doc.numPages, 220); n++) {
      const page = await doc.getPage(n);
      const data = await page.getTextContent();
      pages.push(linesOf(data.items));
      page.cleanup();
    }
    return { pages, total: doc.numPages };
  } finally {
    await task.destroy();
  }
}
function createHandbooks(core) {
  async function retryRead(fetchResource) {
    try {
      return await fetchResource();
    } catch (error) {
      if (!(error instanceof TypeError || ['TimeoutError', 'AbortError'].includes(error.name))) throw error;
      try {
        return await fetchResource();
      } catch {
        throw Error('连接商城超时或中断，可稍后重试。');
      }
    }
  }
  const catalog = new core.CatalogCache((p) =>
    core.lookupCatalog(p, (url) => retryRead(() => core.catalogFetch(url))),
  );
  const files = new Map();
  async function documentAt(url) {
    let pending = files.get(url);
    if (pending) return pending;
    pending = (async () => {
      const r = await retryRead(() => fetch(url, { signal: AbortSignal.timeout(22000), redirect: 'error' }));
      if (!r.ok) throw Error('原厂手册下载失败。');
      const chunks = [];
      let size = 0;
      for await (const chunk of r.body) {
        size += chunk.length;
        if (size > 20_000_000) throw Error('此手册超过 20 MB，请打开原页核对。');
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks);
      if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw Error('商城返回的文件不是 PDF。');
      return { ...(await extract(bytes)), sha256: createHash('sha256').update(bytes).digest('hex') };
    })();
    if (files.size >= 12) files.delete(files.keys().next().value);
    files.set(url, pending);
    try {
      return await pending;
    } catch (e) {
      files.delete(url);
      throw e;
    }
  }
  async function read(p) {
    const item = await catalog.read(p);
    const reference = core.translatorReference(item.model);
    const url = core.pdfUrl(item.pdf) || reference?.pdf;
    if (!url) throw Error('商城商品页没有原厂 PDF 链接。');
    const doc = await documentAt(url);
    const diagram = core.packageDiagram(item);
    const pages = passages(doc.pages, p);
    if (diagram && diagram.sha256 === doc.sha256)
      pages.unshift({page:diagram.page,text:diagram.section + '（人工核读图中标注）· ' + diagram.text});
    return {
      code: item.code,
      model: item.model,
      ref: p.ref,
      pdf: url,
      sha256: doc.sha256,
      total: doc.total,
      scanned: doc.pages.length,
      pages,
    };
  }
  return { lookup: (p) => catalog.read(p, true), read };
}
module.exports = { createHandbooks, passages, extract };
