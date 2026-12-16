import { parseJlcNetlist } from './circuit';
import { componentCard, netCard } from './reader';
export * from './questions';
export * from './analysis';
export { cardSummaryInstruction } from './card-summary';
export { capabilityPrompt } from './cross-review';
export { translatorProtocol, translatorCheckIssues, translatorReference } from './translator-reference';
export { packageDiagram } from './package-diagram';
export { shuntConclusion } from './passive-evidence';
export { branchConflicts, branchJudgmentIssues, branchProtocol, circuitFindings, expectedBranchJudgment, presentBranchReview } from './answer-evidence';
export { parseJlcNetlist };
export { projectHtml } from './project-data';
export { netlistProject } from './netlist-project';
export { lookupCatalog, catalogFetch, CatalogCache, pdfUrl } from './catalog';

export function lookupCard(index: ReturnType<typeof parseJlcNetlist>, selector: string) {
  const split = selector.indexOf(':');
  const kind = selector.slice(0, split);
  const name = selector.slice(split + 1);
  if (kind === 'component') {
    const found = index.componentFor(name, undefined) ?? index.componentFor('', name);
    if (found) return componentCard(index, found);
  } else if (kind === 'net') {
    const found = index.nets.get(name) ?? index.netFor({ name });
    if (found) return netCard(index, found);
  }
  throw new Error('网表中无法唯一定位选中项。请用 component:位号、net:网名或对应的内部 ID。');
}
