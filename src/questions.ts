import type { Card } from './reader';

export const topics = ['FIT', 'PINS', 'FUNCTION', 'PRICE', 'UNKNOWN'] as const;
export type Topic = typeof topics[number];

export const routeInstruction = [
  'Classify the question by what the user wants to look up. You do not need the circuit to classify it.',
  'FIT: assemble, install, omit or leave a part off the board. 装配取舍。',
  'PINS: connected pins, pin numbers or endpoints of a wire. 引脚接线。',
  'FUNCTION: purpose, electrical behavior or how something works. 工作原理。',
  'PRICE: cost per unit or a purchase quotation. 采购报价。',
  'UNKNOWN: unrelated to any of these four reference sections. 其他。',
  'Examples: "Can we leave this connector off?" -> FIT. "Which pads are wired together?" -> PINS.',
  '"Why does the coil store energy?" -> FUNCTION. "How much for 100 pieces?" -> PRICE. "What is the weather?" -> UNKNOWN.',
  'Select by the intent of the whole question. Output one section ID only.',
].join('\n');

export function readTopic(text: string): Topic | undefined {
  // Some GGUF chat templates leave an end-of-message token after a valid JSON string.
  const visible = text.trim().replace(/^<think>[\s\S]*?<\/think>\s*/i, '')
    .replace(/(?:\s*(?:\[UNUSED_TOKEN_145\]|<\|(?:im_end|eot_id|endoftext)\|>|<\/s>))+$/g, '');
  const answer = visible.replace(/^`{3}(?:text|json)?\s*([\s\S]*?)\s*`{3}$/i, '$1').trim();
  const label = answer.replace(/^["'`]|["'`.。]$/g, '').toUpperCase();
  return topics.find(topic => topic === label);
}

export function routeQuery(kind: Card['kind'], question: string): string {
  // Short electronics glosses help multilingual and English-first local models read workshop vocabulary.
  // They describe phrases, never choose a section or answer a question.
  const glossary: [RegExp, string][] = [
    [/不焊|免焊|不装|不安[装裝]|省掉|省下|省去|少装|不贴|拿掉|去掉|不接/, 'leave off / omit'],
    [/留空|空着|空焊|空贴/, 'leave unpopulated'],
    [/必[须需]|要不要|有必要|得装|要装/, 'needed?'],
    [/装上|安装|焊接|焊上|贴装/, 'fit / solder'],
    [/引脚|管脚|端点|[几哪号]脚|几号脚|几号腿/, 'pin numbers / endpoints'],
    [/连[着到的哪]|接[着到在]|通向|相连|连线/, 'wired to'],
    [/如何|怎样|怎么[样工起]|原理|为什么|为何/, 'how / why'],
    [/作用|做什么|干什么|用来干/, 'purpose'],
    [/稳定|稳压|供电|电压|电流/, 'electrical behavior'],
    [/单价|报价|多少钱|价格|采购价|几块钱/, 'purchase price'],
  ];
  const glosses = glossary.filter(([pattern]) => pattern.test(question)).map(([, meaning]) => meaning);
  return JSON.stringify({ object: kind === 'net' ? 'wire' : 'component', question, ...(glosses.length ? { vocabulary: glosses } : {}) });
}

export interface Answer { heading: string; text: string; evidence: string[] }

export function answerFromCard(card: Card, topic: Topic): Answer {
  switch (topic) {
    case 'FIT': return { heading: card.kind === 'component' ? '装配取舍' : '这根线的作用', text: card.beginner, evidence: card.evidence };
    case 'FUNCTION': return { heading: '工作原理', text: card.engineer, evidence: card.evidence };
    case 'PINS': return { heading: '实际接线', text: card.endpoints.length ? `图中共有 ${card.endpoints.length} 个引脚记录。` : '这份网表没有列出端点。', evidence: card.endpoints };
    case 'PRICE': {
      const price = card.price;
      if (card.kind === 'net') return { heading: '采购报价', text: '这是一条电气连接。请点选要查单价的元器件。', evidence: [] };
      if (!price?.tier || !price.quote) return { heading: '采购报价', text: '当前没有可核对的单价。可在 EDA 点读面板导入立创商城报价单后再查。', evidence: [] };
      const { tier, quote } = price;
      return { heading: '采购报价', text: `¥${tier.unitPrice}/颗，${tier.kind === 'order' ? '报价数量' : '适用数量'} ${tier.quantity} 颗。`,
        evidence: [`${quote.code} · ${quote.model}`, `${quote.quotedAt} · ${quote.source}`] };
    }
    case 'UNKNOWN': return { heading: '当前资料不足', text: '这张点读卡可查装配取舍、工作原理、引脚接线和已有报价。要回答这个问题，还需要其他资料。', evidence: [] };
  }
}
