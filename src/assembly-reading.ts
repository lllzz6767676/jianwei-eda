import type { AnalysisContext } from './analysis';
import { signalLimit, wiringConflicts } from './wiring-review';
import {unsupportedObservation} from '../pcb/src/unsupported';
import { branchConflicts, circuitFindings, presentBranchReview, withCircuitEvidence } from './answer-evidence';
import { shuntConclusion, shuntIssues } from './passive-evidence';
import { i2cBusFinding, sharedOutputFinding, translatorTextIssues } from './translator-reference';

interface ModelReading { answer: string; branchReview?: unknown; shuntReview?: {status?:string}; warnings?: string[] }
type ReadingStatus = 'verified' | 'reviewed' | 'local-review' | 'needs-confirmation' | 'package-review' | 'shared-output' | 'i2c-bus';

export function assemblyReviewFindings(ctx: AnalysisContext): string[] {
  return [...circuitFindings(ctx), ...(ctx.shunt ? [shuntConclusion(ctx.shunt)] : []), ...(ctx.packageSummary ? [ctx.packageSummary] : [])];
}

/** Only include local conclusions in a model request when the user selects that option. */
export function withAssemblyReview(ctx: AnalysisContext): AnalysisContext {
  const base = withCircuitEvidence(ctx);
  const extra: string[] = [];
  if (ctx.shunt) extra.push('本机根据当前网表复核 · ' + shuntConclusion(ctx.shunt));
  if (ctx.packageSummary) {
    extra.push('本机按同一封装的实际引脚复核 · ' + ctx.packageSummary);
    extra.push('复核装配建议时请分别列出整颗物料和封装内部通道。对每节查两端实际网名，辨别信号间的串联电阻和通往电源的上拉。区分 PCB 测试焊盘与需购买的器件。涉及灯的亮度时，考虑同网上其他驱动和负载，并说明缺少的条件。');
  }
  if (!extra.length) return base;
  return { ...base, anchors: [...base.anchors.slice(0, 16 - extra.length), ...extra.map(line => line.slice(0, 900))] };
}

/** The card's actionable conclusion is generated from the selected circuit. Free text is quoted separately. */
export function assemblyReading(ctx: AnalysisContext, reply: ModelReading) {
  const branch = presentBranchReview(ctx, reply.branchReview, reply.answer);
  const issues = [...(reply.warnings ?? []), ...(branch?.issues ?? branchConflicts(ctx, reply.answer)),
    ...translatorTextIssues(ctx,reply.answer), ...wiringConflicts(ctx,reply.answer)];
  const observation=unsupportedObservation(reply.answer);
  if(observation)issues.push(observation);
  const sentences = reply.answer.split(/[。；;！？!?\n]/);
  if (branch?.evidence.topology === 'supply' && branch.evidence.path) {
    const path = branch.evidence.path;
    // Shorting only the series resistor still leaves the diode in the path.
    if (sentences.some(s => /(?:电源|供电)(?:因此|被|会被|直接|发生了?)*短路/.test(s) &&
      !/可能|风险|若|如果|击穿|失效|并非|不(?:是|会|代表|等于|等同于)/.test(s.slice(0, s.search(/(?:电源|供电)(?:因此|被|会被|直接|发生了?)*短路/)).split(/[，,]/).pop() ?? ''))) {
      issues.push('短接 ' + branch.evidence.resistor + ' 后，通路中仍有 ' + branch.evidence.led + '。可以确认限流电阻被绕过，实际电流取决于灯和电源。');
    }
    if (sentences.some(s => {
      const atAnode = /阳极|正极/.test(s) || path.junctionAtAnode && s.includes(path.junction.name);
      const low = /(?:拉|压|降|置|保持)(?:到|至|成|在|为)?(?:足够|较|更|很|尽可能)?低/.test(s);
      const needsLow = /须|需|要求|才(?:能|会)|用来点亮|就(?:能|会)亮/.test(s);
      return atAnode && low && needsLow && !/不(?:需要|必|要求|会亮)|无需|熄灭|更难|不能点亮|反而|压差减小/.test(s);
    })) issues.push('这条支路两端接供电和地。点亮需要阳极电位高于阴极，并产生足够的正向电流。');
  }
  if (ctx.shunt) {
    issues.push(...shuntIssues(ctx.shunt,reply.answer));
    if (ctx.shunt.kind === 'bus-capacitor' && (ctx.shunt.capacitancePf ?? 0) > 550 &&
        /滤波|稳定信号|信号稳定/.test(reply.answer) && !/上升|拖慢|变慢|边沿|沿速|负载电容|容性负载|总线电容|波形验证/.test(reply.answer)) {
      issues.push('电容接在总线与地之间。需要核对增加的电容和上升时间，单凭滤波用途不能建议在这个位置保留。');
    }
  }
  const warnings = [...new Set(issues)];
  const limit=signalLimit(ctx);
  if(limit)return {status:'needs-confirmation' as const,warnings,conclusion:limit};
  const bus = i2cBusFinding(ctx);
  if (bus) return {status:'i2c-bus' as const,warnings,conclusion:bus};
  const shared = sharedOutputFinding(ctx);
  if (shared) return {status:'shared-output' as const, warnings, conclusion:shared};
  if (ctx.packageSummary) return {status: 'package-review' as const, warnings, conclusion: ctx.packageSummary};
  let status: ReadingStatus | undefined;
  if (branch?.status === 'needs-confirmation') status = 'needs-confirmation';
  else if (branch || ctx.shunt) {
    const uncertain = warnings.length > 0 || !reply.answer.trim() || branch?.status === 'local-review' || reply.shuntReview?.status === 'local-review';
    status = uncertain ? 'local-review' : branch ? 'verified' : 'reviewed';
  }
  return { status, warnings, conclusion: branch?.conclusion ?? (ctx.shunt ? shuntConclusion(ctx.shunt) : undefined) };
}
