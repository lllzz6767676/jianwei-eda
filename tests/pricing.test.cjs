const assert = require('node:assert/strict');
const test = require('node:test');
const { mallLink, parseQuoteSheet, PriceBook } = require('../build/test/src/pricing.js');

const product = { code: 'C999999999', model: 'MFR-TEST' };
const metadata = { quotedAt: '2026-12-07', source: '自动测试报价数据' };
const header = '商品编号,商品型号,阶梯数量,人民币单价,商品链接';
const sheet = [
  header,
  'C999999999,MFR-TEST,1000,0.002985,',
  'C999999999,MFR-TEST,20,￥0.0438,',
].join('\r\n');

test('quote import uses the lowest purchase quantity and keeps date and source', async () => {
  const memory = [];
  const storage = {
    read: async () => memory,
    write: async (rows) => memory.splice(0, memory.length, ...structuredClone(rows)),
  };
  const first = new PriceBook(storage);
  assert.equal(await first.importSheet('\uFEFF' + sheet, metadata), 1);
  assert.equal(await first.importSheet(sheet, { ...metadata, quotedAt: '2026-12-06' }), 0);

  const reloaded = new PriceBook(storage);
  const result = await reloaded.resolve(product, { online: false });
  assert.equal(result.status, 'cached');
  assert.equal(result.reason, 'offline');
  assert.equal(result.tier.quantity, 20);
  assert.equal(result.tier.unitPrice, 0.0438);
  assert.equal(result.tier.kind, 'tier');
  assert.equal(result.quote.quotedAt, '2026-12-07');
  assert.equal(result.quote.source, '自动测试报价数据');
  assert.deepEqual(result.quote.tiers.map((tier) => tier.quantity), [20, 1000]);
});

test('tab-delimited cart quote retains the quoted quantity as a purchase quantity', () => {
  const cart = [
    '立创商城购物车详情',
    '购买类型\t商品编号\t名称\t商品型号\t购买数量\t商品单价\t币种\t商品链接',
    '常规\tC999999999\t说明\tMFR-TEST\t1,000个\t¥ 0.0101元/个\t人民币\thttps://item.szlcsc.com/999999999.html?tracking=1',
    '合计\t\t\t\t\t10.10\t人民币',
  ].join('\n');
  const [entry] = parseQuoteSheet(cart, metadata);
  assert.deepEqual(entry.tiers, [{ quantity: 1000, unitPrice: 0.0101, kind: 'order' }]);
  assert.equal(entry.url, 'https://item.szlcsc.com/999999999.html');
});

test('quote sheets reject ambiguous tiers, incomplete model, invalid dates and foreign currency', async () => {
  assert.throws(() => parseQuoteSheet(sheet + '\nC999999999,MFR-TEST,20,1,', metadata), /两条不同/);
  assert.throws(() => parseQuoteSheet(sheet + '\nC999999999,WRONG,20,1,', metadata), /冲突/);
  assert.throws(() => parseQuoteSheet(header + '\nC999999999,,20,1,', metadata), /缺少有效/);
  assert.throws(() => parseQuoteSheet(sheet, { ...metadata, quotedAt: '2026-02-31' }), /报价日期/);
  assert.throws(() => parseQuoteSheet(header + '\nC999999999,MFR-TEST,20,$1,', metadata), /人民币单价/);
  assert.throws(() => parseQuoteSheet(header + ',币种\nC999999999,MFR-TEST,20,1,,USD', metadata), /须为人民币/);
  const priceBook = new PriceBook();
  await assert.rejects(priceBook.importSheet('商品编号,商品型号\nC999999999,MFR-TEST', metadata), /报价表头/);
  assert.equal((await priceBook.resolve(product)).status, 'no-quote');
});

test('verified vendor links and exact C-code search stay separate from pricing data', async () => {
  assert.equal(mallLink({ code: 'c8734' }), 'https://item.szlcsc.com/9243.html');
  assert.equal(mallLink({ code: 'C11702' }), 'https://item.szlcsc.com/12256.html');
  assert.equal(mallLink({ code: 'C82942' }), 'https://item.szlcsc.com/84106.html');
  assert.equal(mallLink({ code: product.code, url: 'https://item.szlcsc.com.example/1.html' }), 'https://so.szlcsc.com/global.html?k=C999999999');
  assert.equal(mallLink({ code: 'non-LCSC-id' }), undefined);
  const priceBook = new PriceBook();
  assert.equal((await priceBook.resolve({ code: 'C8734', model: 'STM32F103C8T6' })).quote, undefined);
});

test('missing code, absent or mismatched model, unavailable and offline remain distinct', async () => {
  const priceBook = new PriceBook();
  assert.equal((await priceBook.resolve({ model: product.model })).status, 'missing-code');
  const missing = await priceBook.resolve(product);
  assert.equal(missing.status, 'no-quote');
  assert.equal(missing.reason, 'unavailable');
  assert.equal((await priceBook.resolve(product, { online: false })).status, 'offline');
  await priceBook.importSheet(sheet, metadata);
  assert.equal((await priceBook.resolve({ code: product.code })).reason, 'missing-model');
  const result = await priceBook.resolve({ ...product, model: 'UNRELATED' });
  assert.equal(result.status, 'model-mismatch');
  assert.equal(result.quote, undefined);
});

test('injected online adapter checks matching SKU/model, CNY and actual minimum purchase quantity', async () => {
  let calls = 0;
  let respond = (code) => ({
    code,
    model: product.model,
    currency: 'CNY',
    minimumQuantity: 5,
    tiers: [{ quantity: 500, unitPrice: 0.001 }, { quantity: 5, unitPrice: 0.12 }],
  });
  const book = new PriceBook(undefined, async (code) => {
    assert.equal(code, product.code);
    calls += 1;
    return respond(code);
  }, () => new Date('2026-12-09T12:30:00+08:00'));

  const [left, right] = await Promise.all([book.resolve(product), book.resolve({ ...product })]);
  assert.equal(calls, 1);
  assert.equal(left.status, 'live');
  assert.equal(right.status, 'live');
  assert.equal(left.tier.quantity, 5);
  assert.equal(left.quote.quotedAt, '2026-12-09T04:30:00.000Z');
  assert.equal((await book.resolve(product)).status, 'cached');
  assert.equal(calls, 1);

  respond = () => null;
  assert.equal((await book.resolve(product, { refresh: true })).reason, 'no-quote');

  respond = () => { throw Error('disconnected'); };
  assert.equal((await book.resolve(product, { refresh: true })).reason, 'unavailable');

  respond = (code) => ({
    code, model: product.model, currency: 'CNY', minimumQuantity: 5,
    tiers: [{ quantity: 500, unitPrice: 0.001 }],
  });
  assert.equal((await book.resolve(product, { refresh: true })).reason, 'no-quote');

  respond = (code) => ({
    code, model: 'WRONG', currency: 'CNY', minimumQuantity: 5,
    tiers: [{ quantity: 5, unitPrice: 0.12 }],
  });
  assert.equal((await book.resolve(product, { refresh: true })).reason, 'different-model');
});

test('online lookup with no quote does not return a price without cache', async () => {
  const book = new PriceBook(undefined, async () => null);
  const result = await book.resolve(product);
  assert.equal(result.status, 'no-quote');
  assert.equal(result.quote, undefined);
});

test('serialized quote import leaves cache consistent when persistence fails or recovers', async () => {
  let fail = true;
  const storage = {
    read: async () => [],
    write: async () => {
      if (fail) {
        fail = false;
        throw new Error('storage temporarily unavailable');
      }
    },
  };
  const book = new PriceBook(storage);
  await assert.rejects(book.importSheet(sheet, metadata), /storage temporarily unavailable/);
  assert.equal((await book.resolve(product)).quote, undefined);

  const another = header + '\nC999999998,SECOND-TEST,10,1.2,';
  const [first, second] = await Promise.all([book.importSheet(sheet, metadata), book.importSheet(another, metadata)]);
  assert.deepEqual([first, second], [1, 1]);
  assert.equal((await book.resolve(product)).status, 'cached');
  assert.equal((await book.resolve({ code: 'C999999998', model: 'SECOND-TEST' })).status, 'cached');
});
