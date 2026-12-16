import { CatalogCache, catalogFetch, lookupCatalog, minimumPurchaseText, pdfUrl, type CatalogItem } from './catalog';
import { itemUrl, mallLink, type ProductIdentity } from './pricing';
import { pairedCatalog } from './question-widget';
import type { Card } from './reader';
import type { ManualPart } from './handbook';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
};
function source(label: string, url: string) {
  const a = el('a', label);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  if (typeof eda !== 'undefined')
    a.addEventListener('click', (event) => {
      event.preventDefault();
      eda.sys_Window.open(url);
    });
  return a;
}
export function catalogWidgets(initial: CatalogItem[] = [], onRecord?: (record: CatalogItem) => void) {
  const native = typeof eda !== 'undefined' && !!eda.sys_ClientUrl;
  const cache = new CatalogCache(async (p) => {
    let row: CatalogItem;
    if (native) row = await lookupCatalog(p, catalogFetch);
    else {
      try {
        row = await pairedCatalog('/catalog', { product: p });
        if (!row?.minimum) {
          // Older paired services only return full-reel pricing.
          try { row = await lookupCatalog(p, catalogFetch); } catch { /* Keep the matched datasheet. */ }
        }
      } catch {
        row = await lookupCatalog(p, catalogFetch);
      }
    }
    return row;
  }, initial);
  function render(card: Card) {
    const block = el('section');
    block.className = 'market-panel';
    const manuals = el('section');
    manuals.className = 'market-panel manual-panel';
    const identity = card.identity;
    if (identity?.code && identity.model) {
      const line = el('p'),
        links = el('p'),
        state = el('small'),
        button = el('button', '查商城价格与手册');
      button.type = 'button';
      function display(row?: CatalogItem) {
        line.textContent = minimumPurchaseText(row);
        line.title = row?.minimum?.unitPrice
          ? '起购档单价 ¥' + row.minimum.unitPrice + '/' + row.minimum.unit + '。商品小计，未含运费和订单优惠。'
          : '';
        links.replaceChildren(source('商城商品页', itemUrl(row?.url) || mallLink(identity!)!));
        manualLink.replaceChildren();
        if (pdfUrl(row?.pdf)) manualLink.append(source('原厂数据手册 PDF', row!.pdf!));
        if (row)
          state.textContent = '查询时间 ' + new Date(row.checkedAt).toLocaleString('zh-CN', { hour12: false });
      }
      async function update(refresh: boolean) {
        button.disabled = true;
        state.textContent = '正在按料号和型号核对商城商品…';
        try {
          const row = await cache.read(identity!, refresh);
          display(row);
          onRecord?.(row);
        } catch (error) {
          const known = cache.get(identity!);
          display(known);
          if (known) onRecord?.(known);
          state.textContent =
            (known
              ? '上次查询 ' + new Date(known.checkedAt).toLocaleString('zh-CN', { hour12: false }) + '。'
              : '') +
            (error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)
              ? error.message
              : '浏览器无法直连商城。可打开商品页，或在分析设置中连接本机服务后重试。');
        } finally {
          button.disabled = false;
        }
      }
      const manualLink = el('div');
      manuals.append(manualLink);
      display(cache.get(identity));
      button.addEventListener('click', () => void update(true));
      block.append(line, links, state, button);
      if (native && navigator.onLine) void update(false);
    } else if (identity) block.append(el('small', '图纸缺少可匹配的立创编号或制造商型号，无法核对单价。'));
    if (card.chip) {
      const {title,job,basis,doc,verify}=card.chip;
      const p=el('p',basis+' · '+title+'。'+job+'。'+verify+' ');
      p.className='manual-note';
      if (doc) p.append(source(doc.brand+' '+doc.name+' 原厂资料',doc.url));
      manuals.append(p);
    }
    for (const n of card.handbook?.notes ?? []) {
      const p = el('p', n.ref + ' · ' + n.text + ' ');
      p.className = n.conflict ? 'manual-conflict' : 'manual-note';
      p.append(source('手册第 ' + n.page + ' 页 · ' + n.section, n.url + '#page=' + n.page));
      manuals.append(p);
    }
    const materials = card.handbook?.materials ?? [];
    if (materials.length) {
      const controls = el('details'),
        picks = el('select'),
        fetchPages = el('button', '读取手册并复核'),
        output = el('div');
      controls.append(el('summary', '查阅此支路的原厂手册'));
      picks.setAttribute('aria-label', '待复核器件');
      for (const [i, p] of materials.entries()) picks.append(new Option(p.ref + ' · ' + p.model, String(i)));
      fetchPages.type = 'button';
      controls.append(picks, fetchPages, output);
      manuals.append(controls);
      const check = async (p: ManualPart) => {
        fetchPages.disabled = true;
        picks.disabled = true;
        output.textContent = '正在读取原厂 PDF…';
        try {
          const data = await pairedCatalog('/handbook', { product: p });
          if (!pdfUrl(data.pdf)) throw new Error('商城未提供可核对的原厂 PDF。');
          output.replaceChildren(source('打开原厂 PDF', data.pdf));
          if (data.scanned < data.total)
            output.append(el('small', '本次检索前 ' + data.scanned + ' 页，手册共 ' + data.total + ' 页。'));
          for (const page of data.pages) {
            const line = el('p', page.text + ' ');
            line.append(source('第 ' + page.page + ' 页', data.pdf + '#page=' + page.page));
            output.append(line);
          }
          if (!data.pages.length)
            output.append(el('p', '已核对商品型号。PDF 中未提取到有测试条件的相关参数，请打开原页核读。'));
        } catch (error) {
          output.textContent = error instanceof Error ? error.message : '原厂手册读取失败。';
          let row = cache.get(p);
          if (!row && navigator.onLine) {
            try {
              row = await cache.read(p);
            } catch {
              /* Keep the matched product link available. */
            }
          }
          const href = pdfUrl(row?.pdf) || itemUrl(p.url) || mallLink(p);
          if (href) output.append(' ', source('查看商城原始资料', href));
        } finally {
          fetchPages.disabled = false;
          picks.disabled = false;
        }
      };
      fetchPages.addEventListener('click', () => void check(materials[Number(picks.value)]));
      picks.addEventListener('change', () => output.replaceChildren());
    }
    return { price: block, manuals };
  }
  return { render, get: (identity: ProductIdentity) => cache.get(identity),
    async lookup(identity:ProductIdentity) {
      const row=await cache.read(identity,true);
      onRecord?.(row);
      return row;
    } };
}
