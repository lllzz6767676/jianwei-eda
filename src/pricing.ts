export interface ProductIdentity {
  code?: string;
  model?: string;
  url?: string;
}

export interface QuoteTier {
  quantity: number;
  unitPrice: number;
  kind?: 'tier' | 'order';
}

export interface Quote {
  code: string;
  model: string;
  quotedAt: string;
  source: string;
  url?: string;
  tiers: QuoteTier[];
  minimum?: number;
  increment?: number;
}

export interface OnlineQuote {
  code: string;
  model: string;
  currency: 'CNY';
  minimumQuantity: number;
  url?: string;
  tiers: QuoteTier[];
}

export interface QuoteStorage {
  read(): Promise<unknown>;
  write(quotes: Quote[]): Promise<void>;
}

export interface ImportMetadata {
  quotedAt: string;
  source: string;
}

export interface PriceOptions {
  online?: boolean;
  refresh?: boolean;
}

type Failure = 'no-quote' | 'offline' | 'unavailable';
export type PriceStatus = 'live' | 'cached' | 'missing-code' | 'model-mismatch' | Failure;

export interface PriceResult {
  status: PriceStatus;
  code?: string;
  url?: string;
  quote?: Quote;
  tier?: QuoteTier;
  reason?: Failure | 'missing-model' | 'different-model';
}

export type QuoteLookup = (code: string) => Promise<OnlineQuote | null>;

const verifiedProductPages: Readonly<Record<string, string>> = {
  C8734: 'https://item.szlcsc.com/9243.html',
  C11702: 'https://item.szlcsc.com/12256.html',
  C82942: 'https://item.szlcsc.com/84106.html',
};

function clean(value: unknown): string {
  return typeof value === 'string' ? value.normalize('NFKC').trim() : '';
}

function productCode(value: unknown): string {
  const code = clean(value).toUpperCase();
  return /^C[1-9]\d*$/.test(code) ? code : '';
}

function productModel(value: unknown): string {
  return clean(value).toUpperCase();
}

export function itemUrl(value: unknown): string | undefined {
  const url = clean(value);
  const match = /^https?:\/\/item\.szlcsc\.com\/(?:datasheet\/[^/?#]+\/)?((?:mro\/)?\d+)\.html(?:[?#].*)?$/i.exec(url);
  return match && 'https://item.szlcsc.com/' + match[1] + '.html' || undefined;
}

export function mallLink(product: ProductIdentity): string | undefined {
  const code = productCode(product.code);
  if (!code) return undefined;
  return verifiedProductPages[code] || itemUrl(product.url) || `https://so.szlcsc.com/global.html?k=${code}`;
}

function quoteDate(value: unknown): string {
  const date = clean(value);
  const isoDate = /^\d{4}-\d{2}-\d{2}/.exec(date)?.[0];
  if (!isoDate) return '';
  const calendar = new Date(isoDate);
  if (!Number.isFinite(calendar.valueOf()) || calendar.toISOString().slice(0, 10) !== isoDate) return '';
  if (date === isoDate) return date;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(date)) return '';
  const timestamp = Date.parse(date);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : '';
}

function numericText(value: string): string {
  return value.replace(/^(\d{1,3}(?:,\d{3})+)(?=\.|$)/, (whole) => whole.replace(/,/g, ''));
}

function parseTier(quantity: unknown, unitPrice: unknown, kind: QuoteTier['kind']): QuoteTier | undefined {
  if (typeof quantity === 'number' && typeof unitPrice === 'number') {
    return Number.isSafeInteger(quantity) && quantity >= 1 && Number.isFinite(unitPrice) && unitPrice > 0
      ? { quantity, unitPrice, kind }
      : undefined;
  }
  const qty = numericText((typeof quantity === 'number' ? String(quantity) : clean(quantity))
    .replace(/\s*\+?\s*(?:件|个|颗|pcs?)?\s*$/i, ''));
  const price = numericText((typeof unitPrice === 'number' ? String(unitPrice) : clean(unitPrice))
    .replace(/^\s*(?:¥|CNY|RMB)\s*/i, '')
    .replace(/\s*(?:元)?\s*(?:\/(?:件|个|颗|pcs?))?\s*$/i, ''));
  const count = Number(qty);
  const amount = Number(price);
  if (!/^\d+$/.test(qty) || !Number.isSafeInteger(count) || count < 1) return undefined;
  if (!/^\d+(?:\.\d+)?$/.test(price) || !Number.isFinite(amount) || amount <= 0) return undefined;
  return { quantity: count, unitPrice: amount, kind };
}

function quoteFromStorage(value: unknown): Quote | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const entry = value as Partial<Quote>;
  const code = productCode(entry.code);
  const model = clean(entry.model);
  const quotedAt = quoteDate(entry.quotedAt);
  const source = clean(entry.source);
  if (!code || !model || !quotedAt || !source || !Array.isArray(entry.tiers)) return undefined;
  const tiers: QuoteTier[] = [];
  for (const row of entry.tiers) {
    const tier = row && parseTier(row.quantity, row.unitPrice, row.kind === 'order' ? 'order' : 'tier');
    if (!tier) return undefined;
    tiers.push(tier);
  }
  if (!tiers.length || new Set(tiers.map((tier) => tier.quantity)).size !== tiers.length) return undefined;
  if ([entry.minimum,entry.increment].some(n=>n!==undefined && (!Number.isSafeInteger(n)||n<1))) return;
  return { code, model, quotedAt, source, url: itemUrl(entry.url), tiers: tiers.sort((a, b) => a.quantity - b.quantity),
    ...(entry.minimum?{minimum:entry.minimum}:{}),...(entry.increment?{increment:entry.increment}:{}) };
}

export function tabularRows(text: string, delimiter: string, strict = false): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let inQuote = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"') {
      if (inQuote && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (inQuote || !field.length) {
        if (strict && inQuote && index+1<text.length && ![delimiter,'\n','\r'].includes(text[index+1])) {
          throw new Error('BOM 引号后有多余字符，请从原表重新导出。');
        }
        inQuote = !inQuote;
      } else {
        if (strict) throw new Error('BOM 引号位置有误，请从原表重新导出。');
        field += character;
      }
    } else if (inQuote) {
      field += character;
    } else if (character === delimiter) {
      record.push(field);
      field = '';
    } else if (character === '\r' || character === '\n') {
      record.push(field);
      records.push(record);
      record = [];
      field = '';
      if (character === '\r' && text[index + 1] === '\n') index += 1;
    } else {
      field += character;
    }
  }

  if (inQuote) throw new Error(strict ? 'BOM 里存在未闭合的引号。' : '报价单里存在未闭合的引号。');
  record.push(field);
  records.push(record);
  return records;
}

const columns = {
  code: ['商品编号', '商品编码', '立创商品编号', '立创商城编号', '立创商城商品编号', '立创商城商品编码', '立创编号', '立创料号', 'C编号', '商城编号', '供应商编号', 'Supplier Part'],
  model: ['商品型号', '匹配型号', '商城型号', '制造商型号', '制造商料号', '厂家型号', '厂家料号', 'Manufacturer Part', '型号', 'MPN'],
  tier: ['阶梯数量', '数量档', '起订量', '起购数量', '最小起订量', 'MOQ'],
  order: ['购买数量', '报价数量', '数量'],
  minimum: ['起购数量','最小起订量','最少购买量','MOQ','起订量'],
  increment: ['购买倍数','订购倍数','起购倍数','包装倍数','采购步长'],
  price: ['人民币单价', '商品单价', '商品单价(元)', '含税单价', '单价(含税)', '单价(元)', '单价(人民币)', '价格(元)', '报价单价', '单价'],
  currency: ['币种', '货币', 'Currency'],
  url: ['商品链接', '商品网址', '商品详情链接'],
};

function headerName(value: string): string {
  return clean(value).replace(/\s+/g, '').toLowerCase();
}

function columnIndex(row: string[], names: string[]): number {
  const columnsPresent = row.map(headerName);
  for (const name of names) {
    const index = columnsPresent.indexOf(headerName(name));
    if (index >= 0) return index;
  }
  return -1;
}

function sheetHeader(records: string[][]) {
  for (const [row, record] of records.entries()) {
    const code = columnIndex(record, columns.code);
    const model = columnIndex(record, columns.model);
    const order = columnIndex(record, columns.order);
    // A separate MOQ does not turn a one-off purchase price into an open tier.
    const tier = columnIndex(record, order>=0?['阶梯数量','数量档']:columns.tier);
    const price = columnIndex(record, columns.price);
    if (code >= 0 && model >= 0 && price >= 0 && (tier >= 0 || order >= 0)) {
      return { row, code, model, tier, order, price, minimum: columnIndex(record,columns.minimum),
        increment:columnIndex(record,columns.increment), currency: columnIndex(record, columns.currency), url: columnIndex(record, columns.url) };
    }
  }
  return undefined;
}

function detectTable(content: string) {
  let parseError: unknown;
  for (const delimiter of [',', '\t']) {
    try {
      const records = tabularRows(content, delimiter);
      const header = sheetHeader(records);
      if (header) return { records, header };
    } catch (error) {
      parseError = error;
    }
  }
  if (parseError) throw parseError;
  throw new Error('未找到报价表头。需要商品编号、商品型号、阶梯数量或购买数量、人民币单价。');
}

export function parseQuoteSheet(text: string, metadata: ImportMetadata): Quote[] {
  const quotedAt = quoteDate(metadata.quotedAt);
  const source = clean(metadata.source);
  if (!quotedAt || !source) throw new Error('请填写报价日期和来源。日期格式为 YYYY-MM-DD。');
  if (text.includes('\0')) throw new Error('请将工作簿另存为 UTF-8 CSV 或制表符文本。');
  const { records, header } = detectTable(text.replace(/^\uFEFF/, ''));

  const quotes = new Map<string, Quote>();
  for (const [index, row] of records.entries()) {
    if (index <= header.row || row.every((value) => !clean(value))) continue;
    const code = productCode(row[header.code]);
    const model = clean(row[header.model]);
    const url = itemUrl(row[header.url]);
    const currency = clean(row[header.currency]).toUpperCase();
    const tier = clean(row[header.tier])
      ? parseTier(row[header.tier], row[header.price], 'tier')
      : parseTier(row[header.order], row[header.price], 'order');
    if (!code && !model && /^合计[:：]?$/.test(clean(row[0]))) continue;
    if (currency && !['CNY', 'RMB', '人民币', '¥', '元'].includes(currency)) {
      throw new Error(`报价单第 ${index + 1} 行的币种须为人民币。`);
    }
    if (!code || !model || !tier) {
      throw new Error(`报价单第 ${index + 1} 行缺少有效的商品编号、型号、数量或人民币单价。`);
    }

    const readCount=(i:number)=>{
      if(i<0||!clean(row[i]))return undefined;
      const n=parseTier(row[i],'1','tier')?.quantity;
      if(!n)throw new Error('报价单第 '+(index+1)+' 行起购数量或购买倍数无效。');
      return n;
    };
    const minimum=header.minimum===header.tier ? undefined : readCount(header.minimum);
    const increment=readCount(header.increment);
    const quote = quotes.get(code);
    if (!quote) {
      quotes.set(code, { code, model, quotedAt, source, url, tiers: [tier],
        ...(minimum?{minimum}:{}),...(increment?{increment}:{}) });
      continue;
    }
    if (productModel(quote.model) !== productModel(model) || (quote.url && url && quote.url !== url) ||
        (minimum && quote.minimum && minimum!==quote.minimum) || (increment && quote.increment && increment!==quote.increment)) {
      throw new Error(`报价单第 ${index + 1} 行的 ${code} 型号或商品链接与同一料号之前的记录冲突。`);
    }
    const existingTier = quote.tiers.find((item) => item.quantity === tier.quantity);
    if (existingTier && (existingTier.unitPrice !== tier.unitPrice || existingTier.kind !== tier.kind)) {
      throw new Error(`报价单第 ${index + 1} 行的 ${code} 数量档有两条不同的报价记录。`);
    }
    if (!existingTier) quote.tiers.push(tier);
    quote.url ||= url;
    if(minimum)quote.minimum=minimum;
    if(increment)quote.increment=increment;
  }
  if (!quotes.size) throw new Error('报价单没有可导入的商品行。');
  return [...quotes.values()].map((quote) => ({ ...quote, tiers: quote.tiers.sort((a, b) => a.quantity - b.quantity) }));
}

export class PriceBook {
  private cache = new Map<string, Quote>();
  private load?: Promise<void>;
  private writes: Promise<unknown> = Promise.resolve();
  private readonly pending = new Map<string, Promise<OnlineQuote | null>>();

  constructor(
    private readonly storage?: QuoteStorage,
    private readonly lookup?: QuoteLookup,
    private readonly now = () => new Date(),
  ) {}

  private initialize(): Promise<void> {
    this.load ??= (async () => {
      const restored = await this.storage?.read();
      if (!Array.isArray(restored)) return;
      for (const row of restored) {
        const quote = quoteFromStorage(row);
        if (quote) this.cache.set(quote.code, quote);
      }
    })().catch((error: unknown) => {
      this.load = undefined;
      throw error;
    });
    return this.load;
  }

  async importSheet(text: string, metadata: ImportMetadata): Promise<number> {
    return this.save(parseQuoteSheet(text, metadata));
  }

  async forCodes(codes:Set<string>):Promise<Quote[]> {
    await this.initialize();
    return [...this.cache.values()].filter(q=>codes.has(q.code));
  }

  private save(quotes: Quote[]): Promise<number> {
    const commit = this.writes.then(async () => {
      await this.initialize();
      const next = new Map(this.cache);
      let changed = 0;
      for (const quote of quotes) {
        const existing = next.get(quote.code);
        if (!existing || Date.parse(quote.quotedAt) >= Date.parse(existing.quotedAt)) {
          next.set(quote.code, quote);
          changed += 1;
        }
      }
      if (changed) {
        await this.storage?.write([...next.values()]);
        this.cache = next;
      }
      return changed;
    });
    this.writes = commit.catch(() => undefined);
    return commit;
  }

  private request(code: string, lookup: QuoteLookup): Promise<OnlineQuote | null> {
    const pending = this.pending.get(code);
    if (pending) return pending;
    const request = Promise.resolve().then(() => lookup(code));
    const tracked = request.finally(() => this.pending.delete(code));
    this.pending.set(code, tracked);
    return tracked;
  }

  async resolve(product: ProductIdentity, options: PriceOptions = {}): Promise<PriceResult> {
    const code = productCode(product.code);
    if (!code) return { status: 'missing-code' };
    const url = mallLink(product);
    const model = productModel(product.model);
    const base = { code, url };
    if (!model) return { ...base, status: 'model-mismatch', reason: 'missing-model' };

    await this.initialize().catch(() => undefined);
    const result = (failure: Failure): PriceResult => {
      const cached = this.cache.get(code);
      if (!cached) return { ...base, status: failure };
      if (productModel(cached.model) !== model) return { ...base, status: 'model-mismatch', reason: 'different-model' };
      return {
        ...base,
        status: 'cached',
        reason: failure,
        url: mallLink({ ...product, url: cached.url || product.url }),
        quote: cached,
        tier: cached.tiers[0],
      };
    };

    if (options.online === false) return result('offline');
    if (!this.lookup) {
      const local = result('unavailable');
      return local.status === 'unavailable' ? { ...local, status: 'no-quote', reason: 'unavailable' } : local;
    }
    if (!options.refresh && productModel(this.cache.get(code)?.model) === model) {
      const { reason: _reason, ...cached } = result('unavailable');
      return cached;
    }

    let online: OnlineQuote | null;
    try {
      online = await this.request(code, this.lookup);
    } catch {
      return result('unavailable');
    }
    if (online === null) return result('no-quote');
    if (productCode(online.code) !== code || online.currency !== 'CNY') return result('unavailable');
    if (productModel(online.model) !== model) return { ...base, status: 'model-mismatch', reason: 'different-model' };

    const quote = quoteFromStorage({
      ...online,
      quotedAt: this.now().toISOString(),
      source: '立创商城在线报价',
    });
    if (!quote || quote.tiers[0].quantity !== online.minimumQuantity || quote.tiers.some((tier) => tier.kind === 'order')) {
      return result('no-quote');
    }
    await this.save([quote]).catch(() => undefined);
    return { ...base, status: 'live', url: mallLink({ ...product, url: quote.url || product.url }), quote, tier: quote.tiers[0] };
  }
}
