import type { Card } from './reader';

export const topics = ['FIT', 'PINS', 'FUNCTION', 'PRICE', 'UNKNOWN'] as const;
export type Topic = typeof topics[number];

export interface Answer { heading: string; text: string; evidence: string[] }

export function answerFromCard(card: Card, topic: Topic): Answer {
  switch (topic) {
    case 'FIT': return { heading: card.kind === 'component' ? '装配取舍' : '这根线的作用', text: card.beginner, evidence: card.evidence };
    case 'FUNCTION': return { heading: '工作原理', text: card.engineer, evidence: card.evidence };
    case 'PINS': return { heading: '实际接线', text: card.endpoints.length ? `图中共有 ${card.endpoints.length} 个引脚记录。` : '这份网表没有列出端点。', evidence: card.endpoints };
    case 'PRICE': {
      const price = card.price;
      if (card.kind === 'net') return { heading: '采购报价', text: '这是一条电气连接。请点选要查单价的元器件。', evidence: [] };
      if (!price?.tier || !price.quote) return { heading: '采购报价', text: '器件卡上的「查商城价格与手册」可查询公开单价和适用包装量。要核算自己这次的采购数量，也可导入立创商城报价单。', evidence: [] };
      const { tier, quote } = price;
      return { heading: '采购报价', text: `¥${tier.unitPrice}/颗，${tier.kind === 'order' ? '报价数量' : '适用数量'} ${tier.quantity} 颗。`,
        evidence: [`${quote.code} · ${quote.model}`, `${quote.quotedAt} · ${quote.source}`] };
    }
    case 'UNKNOWN': return { heading: '当前资料不足', text: '这张点读卡可查装配取舍、工作原理、引脚接线和已有报价。要回答这个问题，还需要其他资料。', evidence: [] };
  }
}
