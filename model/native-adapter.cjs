'use strict';
// Browser-safe adapter. No OS environment, localhost broker or CLI dependency.
const { config, profiles } = require('./providers.cjs');
const { catalogFor } = require('./available.cjs');
const {targetFor}=require('./current-models.cjs');
const { runAnalysis } = require('./analysis-run.cjs');

function openDirect(input, core, transport, randomUUID) {
  const { provider, base, key } = input;
  const target=targetFor(provider);
  const currentOnly=input.currentOnly!==false;
  const cfg=config({provider,base,model:target?.id||'pending',currentOnly},{READER_API_KEY:key});
  if(provider==='siliconflow'&&cfg.base===profiles.siliconflow[1])cfg.boardReader=true;
  const preferred=target?[target.id,...(!currentOnly&&provider==='siliconflow'?require('./board-focus.cjs').ids:[])]:[];
  // Remember explicit parameter rejections for this connection and model only.
  const rejected = new Map();
  const catalog = catalogFor(cfg, new Map(), preferred, transport, true);
  return {
    list: async () => { rejected.clear(); return catalog.list(); },
    async analyze(id, context, question, summary) {
      const selected = catalog.resolve(id);
      // One click should not trigger a second paid generation after an
      // invalid or uncertain answer. Explicit retry remains available.
      if(!rejected.has(id))rejected.set(id,new Set());
      return runAnalysis(core, { randomUUID, retry:false, rejected:rejected.get(id) }, selected, context, question, transport, [], summary);
    },
  };
}
module.exports = { profiles, openDirect, ...require('./current-models.cjs') };
