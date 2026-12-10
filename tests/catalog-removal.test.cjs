const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCatalog, CatalogCache } = require('../build/test/src/catalog');
const { parseJlcNetlist, CircuitIndex } = require('../build/test/src/circuit');
const { assemblyPlan, assemblyVerdict } = require('../build/test/src/assembly');
const { handbookFor } = require('../build/test/src/handbook');
const { calculateFor, evaluateCalculation } = require('../build/test/src/calculations');
const { confirmRemoval, removalPreview } = require('../build/test/src/removal');
const { makeAnalysisContext, validAnalysisContext } = require('../build/test/src/analysis');
const { boardPages } = require('../build/test/src/board-pages');
const publicBoard = parseJlcNetlist(JSON.stringify(require('./fixtures/host-netlist.json')));
const sample = parseJlcNetlist(JSON.stringify(require('../examples/assembly-options.netlist.json')));

test('商城价格核对料号、型号、货币和包装总价；缺少起订档时保留数量未知', async () => {
  const url = 'https://item.szlcsc.com/123.html',
    id = { code: 'C123', model: 'EXAMPLE' };
  const page = (price, currency, packed = 10) =>
    '<script type="application/ld+json">' +
    JSON.stringify({
      '@graph': [
        {
          '@type': 'Product',
          sku: id.code,
          mpn: id.model,
          url,
          offers: { '@type': 'Offer', price, priceCurrency: currency },
        },
      ],
    }) +
    '</script>' +
    '<script id="__NEXT_DATA__">' +
    JSON.stringify({
      props: {
        pageProps: {
          webData: {
            productRecord: {
              productCode: id.code,
              productModel: id.model,
              minWholeNumber: 100,
              encaptionPrice: packed,
            },
          },
        },
      },
    }) +
    '</script>';
  assert.equal(parseCatalog(page(0.1, 'CNY'), id, url).quantity, 100);
  assert.equal(parseCatalog(page(0.1, 'CNY', 99), id, url).quantity, undefined);
  assert.equal(parseCatalog(page(0.1, 'USD'), id, url).price, undefined);
  assert.throws(() => parseCatalog(page(0.1, 'CNY'), { ...id, model: 'DIFFERENT' }, url));
  let count = 0;
  const cache = new CatalogCache(async () => {
    count++;
    return parseCatalog(page(0.1, 'CNY'), id, url);
  });
  await Promise.all([cache.read(id), cache.read(id)]);
  await cache.read(id);
  assert.equal(count, 1);
  assert.equal(cache.get({ ...id, model: 'DIFFERENT' }), undefined);
});

test('已核对手册区分 PC13 源电流限制、LED 的测试条件与 NRST 保证高电平', () => {
  const c = publicBoard.componentFor('', 'R14'),
    proof = handbookFor(publicBoard, { part: c });
  assert(proof.notes.some((n) => n.conflict && n.page === 33 && /电流源/.test(n.text)));
  assert(proof.notes.some((n) => n.page === 1 && /20 mA/.test(n.text) && /绝对最大/.test(n.text)));
  assert.equal(assemblyVerdict(assemblyPlan(publicBoard, c), { goal: 'keep' }).status, '待确认');
  const reset = handbookFor(publicBoard, { part: publicBoard.componentFor('', 'R15') });
  assert(reset.notes.some((n) => n.page === 66 && /2.0 V/.test(n.text)));
  const calculation = calculateFor(publicBoard, { part: publicBoard.componentFor('', 'R15') });
  assert.equal(calculation.internalPullup.typical, 40000);
  assert(evaluateCalculation(calculation, {}).some((s) => s.includes('典型 0.8 ms')));
  const other = structuredClone([...publicBoard.components.values()]);
  other.find((p) => p.ref === 'U1').model = 'OTHER';
  assert(
    !handbookFor(new CircuitIndex(other, [...publicBoard.nets.values()]), { part: c }).notes.some(
      (n) => n.conflict,
    ),
  );
});

test('删除必须再次明确确认，改线或切页使预览失效，单件和功能组分别核对结果', async () => {
  const p = sample.componentFor('', 'R2'),
    plan = assemblyPlan(sample, p);
  const live = [...sample.components.values()].map((c) => ({ id: 'host-' + c.id, unique: c.id, ref: c.ref }));
  const preview = (what, chosen) =>
    removalPreview(sample, 'sheet', 'project', p.id, plan.signature, what, live, chosen);
  assert.deepEqual(
    preview('part').targets.map((p) => p.ref),
    ['R2'],
  );
  assert.deepEqual(
    preview('feature').targets.map((p) => p.ref),
    ['R2', 'D1'],
  );
  assert.deepEqual(
    preview('custom', ['r8', 'j2']).targets.map((p) => p.ref),
    ['R8', 'J2'],
  );
  const confirm = preview('feature');
  let count = 0;
  const remove = async () => {
    count++;
    return true;
  };
  assert.match(
    await confirmRemoval(
      async () => confirm,
      async () => false,
      remove,
      async () => [],
    ),
    /取消/,
  );
  let n = 0;
  await assert.rejects(
    confirmRemoval(
      async () => ({ ...confirm, key: String(++n) }),
      async () => true,
      remove,
      async () => [],
    ),
    /变化/,
  );
  assert.equal(count, 0);
  assert.match(
    await confirmRemoval(
      async () => confirm,
      async () => true,
      remove,
      async () => ['host-d1'],
    ),
    /D1 仍在/,
  );
  assert.equal(count, 1);
});

test('大原理图分段覆盖高扇出网络的每个脚和未连网器件', () => {
  const parts = Array.from({ length: 230 }, (_, i) => ({ id: 'id' + i, ref: 'T' + i, model: 'test' }));
  const net = {
    id: 'n',
    name: 'shared',
    endpoints: parts.slice(0, -1).map((p) => ({ componentId: p.id, pin: '42' })),
  };
  const index = new CircuitIndex(parts, [net]),
    brief = makeAnalysisContext(index, 'board'),
    pages = boardPages(index, brief);
  assert(pages.length > 1 && pages.every(validAnalysisContext));
  const pins = pages
      .flatMap((p) => p.nets)
      .map((n) => n.line)
      .join(' '),
    components = pages.flatMap((p) => p.components).join(' ');
  for (const p of parts.slice(0, -1)) assert(pins.includes(p.ref + '.42'));
  assert(components.includes('T229'));
});
