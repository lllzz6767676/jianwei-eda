import type {AnalysisContext} from '../src/analysis';
import type {ModelChoice, Reply} from '../src/question-widget';

export function targetFor(provider:string, model?:string):{name:string; id:string}|undefined;
export function qwenBase(workspace?:string):string;
export function qwenWorkspace(base:string):string;
export const profiles:Record<string, [string,string,string?]>;
export function openDirect(input:{provider:string; base:string; key:string}, core:object,
  transport:(url:string, init:RequestInit)=>Promise<Response>, randomUUID:()=>string): {
  list():Promise<{models:ModelChoice[]; defaultModel?:string; skipped?:number}>;
  analyze(id:string, context:AnalysisContext, question:string, summary:boolean):Promise<Reply>;
};
