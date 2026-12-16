'use strict';
// Browser-safe adapter. No OS environment, localhost broker or CLI dependency.
const { config, profiles } = require('./providers.cjs');
const { catalogFor } = require('./available.cjs');
const { runAnalysis } = require('./analysis-run.cjs');

function openDirect(input, core, transport, randomUUID) {
  const { provider, base, key } = input;
  const cfg = config({ provider, base, model: 'pending' }, { READER_API_KEY: key });
  const preferred = provider === 'deepseek' ? ['deepseek-flash','deepseek-v4.1-flash','deepseek-v4-flash','deepseek-chat']
    : provider === 'siliconflow' ? ['deepseek-ai/DeepSeek-V4.1-Flash','deepseek-ai/DeepSeek-V4-Flash'] : [];
  const catalog = catalogFor(cfg, new Map(), preferred, transport, true);
  return {
    list: catalog.list,
    async analyze(id, context, question, summary) {
      const selected = catalog.resolve(id);
      // One click should not trigger a second paid generation after an
      // invalid or uncertain answer. Explicit retry remains available.
      return runAnalysis(core, { randomUUID, retry:false }, selected, context, question, transport, [], summary);
    },
  };
}
module.exports = { profiles, openDirect };
