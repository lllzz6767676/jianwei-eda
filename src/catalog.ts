import { itemUrl, mallLink, type ProductIdentity } from './pricing';

export interface CatalogItem {
  code: string;
  model: string;
  url: string;
  checkedAt: string;
  pdf?: string;
  price?: number;
  quantity?: number;
  packPrice?: number;
}
export type CatalogRead = (url: string) => Promise<string>;
const normalized = (s: unknown) => (typeof s === 'string' ? s.trim().normalize('NFKC').toUpperCase() : '');
export function pdfUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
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
  const offer = p.offers;
  if (
    offer?.['@type'] === 'Offer' &&
    offer.priceCurrency === 'CNY' &&
    Number.isFinite(Number(offer.price)) &&
    Number(offer.price) > 0
  ) {
    row.price = Number(offer.price);
    if (sameProduct(identity, { code: rec?.productCode, model: rec?.productModel })) {
      const qty = Number(rec.minWholeNumber),
        total = Number(rec.encaptionPrice);
      if (Number.isSafeInteger(qty) && qty > 0 && total > 0 && Math.abs(total - qty * row.price!) < 0.005) {
        row.quantity = qty;
        row.packPrice = total;
      }
    }
  }
  return row;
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
  return parseCatalog(await read(url), { code, model }, url);
}

export async function catalogFetch(url: string): Promise<string> {
  const signal = AbortSignal.timeout(14000);
  const response =
    typeof eda !== 'undefined' && eda.sys_ClientUrl
      ? await Promise.race([
          eda.sys_ClientUrl.request(url, 'GET'),
          new Promise<never>((_, reject) =>
            signal.addEventListener('abort', () => reject(new Error('商城连接超时。')), { once: true }),
          ),
        ])
      : await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (response.status !== 200) throw new Error('商城暂时没有返回商品资料。');
  const body = await response.text();
  if (body.length > 5_000_000) throw new Error('商品资料过大。');
  return body;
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
    if (!refresh && current && Date.now() - Date.parse(current.checkedAt) < 900000) return current;
    const running = this.pending.get(key);
    if (running) return running;
    const task = this.load(identity)
      .then((row) => {
        if (!sameProduct(identity, row)) throw new Error('返回的料号与当前器件不符。');
        this.rows.set(code, row);
        return row;
      })
      .finally(() => this.pending.delete(key));
    this.pending.set(key, task);
    return task;
  }
}
