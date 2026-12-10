const fs = require('node:fs/promises');
const path = require('node:path');
const { loadCore, readCircuit } = require('./model.cjs');
async function main() {
  const core = await loadCore(),
    index = await readCircuit();
  const parts = new Map([...index.components.values()].filter((p) => p.partNumber).map((p) => [p.partNumber, p]));
  const output = path.join(__dirname, '../examples/catalog-snapshot.json');
  const previous = await fs.readFile(output, 'utf8').then(text => JSON.parse(text).rows).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const rows = [],
    failures = [];
  for (const p of parts.values()) {
    const known = previous.find(row => row.code === p.partNumber && row.model === p.model);
    try {
      rows.push(
        await core.lookupCatalog({ code: p.partNumber, model: p.model, url: p.productUrl || known?.url }, core.catalogFetch),
      );
    } catch (e) {
      failures.push({ code: p.partNumber, model: p.model, reason: e.message });
      if (known?.minimum) rows.push(known);
    }
  }
  if (!rows.length) throw Error('未取得任何已匹配的商品资料。');
  rows.sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
  await fs.writeFile(output, JSON.stringify({ rows, failures }, null, 2) + '\n');
  console.log(
    '核对 ' +
      parts.size +
      ' 个立创料号，' +
      rows.length +
      ' 个商品匹配，' +
      rows.filter((p) => p.minimum?.unitPrice).length +
      ' 个有起购档人民币价格，' +
      rows.filter((p) => p.pdf).length +
      ' 个有手册。本次连接失败 ' + failures.length + ' 个。',
  );
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
