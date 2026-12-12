import { itemUrl, mallLink, type ProductIdentity } from './pricing';
import { trustedTranslatorPdfs } from './translator-reference';

export interface CatalogItem {
  code: string;
  model: string;
  url: string;
  checkedAt: string;
  pdf?: string;
  minimum?: { quantity: number; increment: number; unit: string; unitPrice?: number; available?: boolean };
  breaks?: { from: number; through?: number; price: number }[];
  stock?: number;
}
export type CatalogRead = (url: string) => Promise<string>;
const normalized = (s: unknown) => (typeof s === 'string' ? s.trim().normalize('NFKC').toUpperCase() : '');
export function pdfUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  if (trustedTranslatorPdfs.includes(value)) return value;
  return /^https:\/\/atta\.szlcsc\.com\/upload\/public\/pdf\/[\w./%-]+\.pdf$/i.test(value) ? value : undefined;
}
export function sameProduct(identity: ProductIdentity, row: { code?: string; model?: string }) {
  return Boolean(
    identity.code &&
      identity.model &&
      normalized(row.code) === normalized(identity.code) &&
      normalized(row.model) === normalized(identity.model),
  );
}
export function parseCatalog(html: string, identity: ProductIdentity, url: string, date = new Date()): CatalogItem {
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  const json = (s?: RegExpMatchArray) => {
    try {
      return s && JSON.parse(s[2]);
    } catch {
      return undefined;
    }
  };
  const records = scripts
    .filter((s) => /type=["']application\/ld\+json["']/i.test(s[1]))
    .flatMap((s) => {
      const node = json(s);
      return Array.isArray(node) ? node : (node?.['@graph'] ?? [node]);
    });
  const p = records.find((p) => p?.['@type'] === 'Product' && sameProduct(identity, { code: p.sku, model: p.mpn }));
  if (!p || !itemUrl(url) || (p.url && itemUrl(p.url) !== itemUrl(url)))
    throw new Error('商城商品编号或制造商型号与图纸不一致。');
  const web = json(scripts.find((s) => /id=["']__NEXT_DATA__["']/i.test(s[1])))?.props?.pageProps?.webData;
  const rec = web?.productRecord;
  const row: CatalogItem = {
    code: normalized(p.sku),
    model: p.mpn,
    url: itemUrl(url)!,
    checkedAt: date.toISOString(),
    pdf: pdfUrl(p.subjectOf?.url),
  };
  if (sameProduct(identity, { code: rec?.productCode, model: rec?.productModel })) {
    // The domestic storefront expresses its order minimum and price breaks in selling lots.
    // For selfProductCode items only the minimum itself is already in individual units.
    const increment = Number(rec.theRatio), minLots = Number(rec.minBuyNumber);
    const quantity = rec.selfProductCode ? minLots : minLots * increment;
    const unit = rec.productUnit || rec.unit;
    if ([minLots, increment, quantity].every(n => Number.isSafeInteger(n) && n > 0) &&
        typeof unit === 'string' && /^[\u4e00-\u9fffA-Za-z]{1,8}$/.test(unit)) {
      row.minimum = { quantity, increment, unit };
    }
  }
  return row;
}

function itemId(row: CatalogItem) {
  return itemUrl(row.url)?.match(/\/(\d+)\.html$/)?.[1];
}

interface StoreTier { startPurchasedNumber: number; endPurchasedNumber: number; productPrice: number }
interface StorePrices {
  productId: number; productCode: string; productModel: string; productUnit: string; convesionRatio: number;
  productPriceList?: StoreTier[]; currency?: string; status?: number; isGuidePrice?: boolean; validStockNumber?: number;
}

export function withMinimumPrice(row: CatalogItem, response: { code?: number; result?: StorePrices } | null): CatalogItem {
  const m = row.minimum, data = response?.result;
  if (!m || response?.code !== 200 || !data || String(data.productId) !== itemId(row) ||
      !sameProduct(row, { code: data.productCode, model: data.productModel }) ||
      data.productUnit !== m.unit || Number(data.convesionRatio) !== m.increment) return row;
  if ((data.status != null && [0, 1, 2, 4].includes(Number(data.status))) ||
      (typeof data.validStockNumber === 'number' && data.validStockNumber < m.quantity))
    return { ...row, minimum: { ...m, available: false } };
  if (data.isGuidePrice || (data.currency && !['CNY', 'RMB'].includes(data.currency)) ||
      !Array.isArray(data.productPriceList)) return row;
  // productPriceList is the mainland RMB list. Its bounds are lots, its price is per individual unit.
  const lots = m.quantity / m.increment;
  const matches = data.productPriceList.filter(t => t && Number.isSafeInteger(t.startPurchasedNumber) &&
    t.startPurchasedNumber >= 1 && t.startPurchasedNumber <= lots && Number.isSafeInteger(t.endPurchasedNumber) &&
    (t.endPurchasedNumber === -1 || t.endPurchasedNumber >= lots));
  if (matches.length !== 1 || purchaseTotal(m.quantity, matches[0].productPrice) === undefined) return row;
  const breaks = data.productPriceList.filter(t=>t && Number.isSafeInteger(t.startPurchasedNumber) &&
    t.startPurchasedNumber>=1 && Number.isSafeInteger(t.endPurchasedNumber) &&
    (t.endPurchasedNumber===-1 || t.endPurchasedNumber>=t.startPurchasedNumber) &&
    purchaseTotal(1,t.productPrice)!==undefined).map(t=>({
      from:t.startPurchasedNumber*m.increment,
      ...(t.endPurchasedNumber===-1 ? {} : {through:t.endPurchasedNumber*m.increment}),
      price:t.productPrice
    }));
  return { ...row, minimum: { ...m, unitPrice: matches[0].productPrice },
    ...(breaks.length===data.productPriceList.length ? {breaks} : {}),
    ...(Number.isSafeInteger(data.validStockNumber) ? {stock:data.validStockNumber} : {}) };
}

// Round once on the merchandise total, including prices smaller than one fen.
export function purchaseTotal(quantity: number, unitPrice?: number): string | undefined {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || typeof unitPrice !== 'number' || !(unitPrice > 0)) return;
  const decimal = /^(\d{1,9})(?:\.(\d{1,8}))?$/.exec(String(unitPrice));
  if (!decimal) return;
  const fraction = decimal[2] || '', scale = 10n ** BigInt(fraction.length);
  const raw = BigInt(decimal[1] + fraction) * BigInt(quantity) * 100n;
  const cents = (raw * 2n + scale) / (2n * scale);
  return String(cents / 100n) + '.' + String(cents % 100n).padStart(2, '0');
}

export function minimumPurchaseText(row?: CatalogItem): string {
  const m = row?.minimum;
  if (!m || !Number.isSafeInteger(m.quantity) || m.quantity < 1 || !m.unit) return '起购数量和金额待商城确认';
  if (m.available === false) return '当前无法按起购数量购买';
  const total = purchaseTotal(m.quantity, m.unitPrice);
  return '最少买 ' + m.quantity + ' ' + m.unit + (total === undefined ? '，金额待商城确认' : '，合计 ¥' + total);
}

export async function lookupCatalog(identity: ProductIdentity, read: CatalogRead): Promise<CatalogItem> {
  const code = normalized(identity.code),
    model = identity.model?.trim();
  if (!/^C[1-9]\d{0,12}$/.test(code) || !model || model.length > 160)
    throw new Error('图纸需要提供立创 C 编号和制造商型号。');
  let url = itemUrl(identity.url) || itemUrl(mallLink(identity));
  if (!url) {
    // JLCPCB publishes the link between its component code and the domestic mall item ID.
    const page = await read('https://jlcpcb.com/partdetail/' + encodeURIComponent(model) + '/' + code);
    const ids = new Set<string>();
    for (const script of page.matchAll(/self\.__next_f\.push\((\[1,"[^]*?"\])\)\s*;?\s*<\/script>/g)) {
      let data: string;
      try {
        data = JSON.parse(script[1])[1];
      } catch {
        continue;
      }
      for (const raw of data.matchAll(/"componentCode":"(C\d+)"([^{}]{0,2200}?)"lcscComponentId":\s*"?(\d+)"?/g)) {
        if (raw[1] === code) ids.add(raw[3]);
      }
    }
    if (ids.size !== 1) throw new Error('未找到可核对的商城商品页。可在元件属性填写商城商品链接。');
    url = 'https://item.szlcsc.com/' + [...ids][0] + '.html';
  }
  const row = parseCatalog(await read(url), { code, model }, url);
  const id = itemId(row);
  if (row.minimum && id) {
    try {
      const prices = await read('https://cart-api.szlcsc.com/check/status?productId=' + id);
      return withMinimumPrice(row, JSON.parse(prices));
    } catch { /* A price outage does not invalidate the product match, order minimum or datasheet. */ }
  }
  return row;
}

export async function catalogFetch(url: string): Promise<string> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = async () => {
    const response = typeof eda !== 'undefined' && eda.sys_ClientUrl
      ? await eda.sys_ClientUrl.request(url, 'GET')
      : await fetch(url, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (response.status !== 200) throw new Error('商城暂时没有返回商品资料。');
    const body = await response.text();
    if (body.length > 5_000_000) throw new Error('商品资料过大。');
    return body;
  };
  try {
    return await Promise.race([read(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => { reject(new Error('商城连接超时。')); controller.abort(); }, 14000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

export class CatalogCache {
  private pending = new Map<string, Promise<CatalogItem>>();
  private rows = new Map<string, CatalogItem>();
  constructor(
    private load: (p: ProductIdentity) => Promise<CatalogItem>,
    initial: CatalogItem[] = [],
  ) {
    for (const row of initial)
      if (row && itemUrl(row.url) && row.checkedAt) this.rows.set(normalized(row.code), row);
  }
  get(identity: ProductIdentity) {
    const row = this.rows.get(normalized(identity.code));
    return row && sameProduct(identity, row) ? row : undefined;
  }
  async read(identity: ProductIdentity, refresh = false) {
    const current = this.get(identity),
      code = normalized(identity.code),
      key = JSON.stringify([code, normalized(identity.model)]);
    if (!refresh && current?.minimum && (current.minimum.unitPrice || current.minimum.available === false) &&
        Date.now() - Date.parse(current.checkedAt) < 900000) return current;
    const running = this.pending.get(key);
    if (running) return running;
    const task = this.load(current && !itemUrl(identity.url) ? { ...identity, url: current.url } : identity)
      .then((row) => {
        if (!sameProduct(identity, row)) throw new Error('返回的料号与当前器件不符。');
        const old = current?.minimum, fresh = row.minimum;
        if (old && !fresh && ('price' in row || 'packPrice' in row))
          throw new Error('本机服务返回的是旧版报价，沿用上次核实的起购信息。');
        if (old?.unitPrice && fresh && fresh.available !== false && !fresh.unitPrice &&
            old.quantity === fresh.quantity && old.unit === fresh.unit && old.increment === fresh.increment)
          throw new Error('商城暂未返回这个数量的单价，显示上次核实的金额。');
        this.rows.set(code, row);
        return row;
      })
      .finally(() => this.pending.delete(key));
    this.pending.set(key, task);
    return task;
  }
}
