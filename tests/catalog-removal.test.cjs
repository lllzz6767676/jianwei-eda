const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCatalog, lookupCatalog, withMinimumPrice, minimumPurchaseText, CatalogCache } = require('../build/test/src/catalog');
const { parseJlcNetlist, CircuitIndex } = require('../build/test/src/circuit');
const { assemblyPlan, assemblyVerdict } = require('../build/test/src/assembly');
const { handbookFor } = require('../build/test/src/handbook');
const { calculateFor, evaluateCalculation } = require('../build/test/src/calculations');
const { confirmRemoval, removalPreview } = require('../build/test/src/removal');
const { makeAnalysisContext, validAnalysisContext } = require('../build/test/src/analysis');
const { boardPages } = require('../build/test/src/board-pages');
const publicBoard = parseJlcNetlist(JSON.stringify(require('./fixtures/host-netlist.json')));
const sample = parseJlcNetlist(JSON.stringify(require('../examples/assembly-options.netlist.json')));

const crystal = { code: 'C2973805', model: 'XL2EL89COI-111YLC-8M', url: 'https://item.szlcsc.com/3371202.html' };
function catalogPage(overrides = {}) {
  return (
    '<script type="application/ld+json">' +
    JSON.stringify({ '@type': 'Product', sku: crystal.code, mpn: crystal.model, url: crystal.url,
      offers: { '@type': 'Offer', price: 0.5229, priceCurrency: 'CNY' } }) +
    '</script>' +
    '<script id="__NEXT_DATA__">' +
    JSON.stringify({ props: { pageProps: { webData: { productRecord: {
      productCode: crystal.code, productModel: crystal.model, minBuyNumber: 1, theRatio: 5, productUnit: '个',
      minWholeNumber: 3000, encaptionPrice: 1568.7, ...overrides,
    } } } } }) + '</script>');
}
const retail = { productId: 3371202, productCode: crystal.code, productModel: crystal.model,
  productUnit: '个', convesionRatio: 5, validStockNumber: 10000,
  productPriceList: [{ startPurchasedNumber: 10, endPurchasedNumber: -1, productPrice: 0.8123 },
                     { startPurchasedNumber: 1, endPurchasedNumber: 9, productPrice: 1.0602 }] };
const catalog = (fields = {}) => parseCatalog(catalogPage(fields), crystal, crystal.url);
const priced = (record, response = {}) => withMinimumPrice(record, { code: 200, result: { ...retail, ...response } });

test('起购价按销售单位和覆盖起订量的人民币阶梯计算，小计最后取分', async () => {
  const calls = [];
  const row = await lookupCatalog(crystal, async url => {
    calls.push(url);
    return url === crystal.url ? catalogPage() : JSON.stringify({ code: 200, result: retail });
  });
  assert.deepEqual(calls, [crystal.url, 'https://cart-api.szlcsc.com/check/status?productId=3371202']);
  assert.equal(minimumPurchaseText(row), '最少买 5 个，合计 ¥5.30');
  assert.equal(minimumPurchaseText(priced(catalog({ minBuyNumber: 10 }))), '最少买 50 个，合计 ¥40.62');
  assert.equal(priced(catalog({ selfProductCode: 'C1', minBuyNumber: 5 })).minimum.quantity, 5);
  assert.equal(minimumPurchaseText({ minimum: { quantity: 100, unit: '个', unitPrice: 0.0058 } }), '最少买 100 个，合计 ¥0.58');
  assert.equal(minimumPurchaseText({ minimum: { quantity: 3, unit: '件', unitPrice: 0.335 } }), '最少买 3 件，合计 ¥1.01');
});

test('缺档、包装价、其他货币、错配型号和库存限制不会产生伪起购价', async () => {
  for (const bad of [{ productId: 999 }, { productCode: 'C1' }, { productModel: 'OTHER' }, { convesionRatio: 1 },
    { productUnit: '盘' }, { currency: 'USD' }, { isGuidePrice: true }, { productPriceList: [] },
    { productPriceList: [retail.productPriceList[0]] }, { productPriceList: [retail.productPriceList[1], retail.productPriceList[1]] }]) {
    assert.equal(minimumPurchaseText(priced(catalog(), bad)), '最少买 5 个，金额待商城确认');
  }
  for (const bad of [{ validStockNumber: 4 }, { status: 2 }])
    assert.equal(minimumPurchaseText(priced(catalog(), bad)), '当前无法按起购数量购买');
  assert.equal(minimumPurchaseText({ price: 0.5229, quantity: 3000, packPrice: 1568.7 }), '起购数量和金额待商城确认');
  assert.equal(catalog({ theRatio: null }).minimum, undefined);
  assert.throws(() => parseCatalog(catalogPage(), { ...crystal, model: 'OTHER' }, crystal.url));
  const partial = await lookupCatalog(crystal, async url => {
    if (url === crystal.url) return catalogPage();
    throw Error('offline');
  });
  assert.equal(minimumPurchaseText(partial), '最少买 5 个，金额待商城确认');
});

test('重复查询合并，缓存按料号和型号匹配，旧整包装快照会重新取价', async () => {
  let count = 0;
  const cache = new CatalogCache(async () => {
    count++;
    return priced(catalog());
  }, [{ ...crystal, checkedAt: new Date().toISOString(), price: 0.5229, quantity: 3000 }]);
  await Promise.all([cache.read(crystal), cache.read(crystal)]);
  await cache.read(crystal);
  assert.equal(count, 1);
  assert.equal(cache.get({ ...crystal, model: 'DIFFERENT' }), undefined);
  const verified = cache.get(crystal);
  for (const partial of [{ ...crystal, price: 0.5229, packPrice: 1568.7 }, catalog()]) {
    const saved = new CatalogCache(async () => partial, [verified]);
    await assert.rejects(saved.read(crystal, true), /上次核实/);
    assert.equal(saved.get(crystal), verified);
  }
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
