import type { CircuitIndex } from './circuit';
import { assemblyPlan, assemblyVerdict, savedAssembly, validAssembly, type AssemblyPlan, type AssemblyIntent, type SavedAssembly } from './assembly';

export function assemblyScope(project: string, schematic: string): string {
  return JSON.stringify([project, schematic]);
}

interface Storage {
  read(key: string): unknown;
  write(key: string, value: SavedAssembly | null): Promise<boolean>;
}

export class AssemblyStore {
  private pending = new Map<string, {value:SavedAssembly|null}>();
  private writes: Promise<unknown> = Promise.resolve();
  constructor(private storage: Storage) {}

  private key(scope: string, group: string) {
    return 'assembly-v1-' + encodeURIComponent(JSON.stringify([scope, group]));
  }

  private latest(scope:string,group:string){
    const key=this.key(scope,group);
    const pending=this.pending.get(key);
    return pending?pending.value:this.storage.read(key);
  }

  read(scope: string, plan: AssemblyPlan): SavedAssembly | undefined {
    return validAssembly(plan,this.latest(scope,plan.key));
  }

  block(scope:string,plan:AssemblyPlan):string|undefined {
    const old=this.latest(scope,plan.key);
    const choice=validAssembly(plan,old);
    if ((plan.role==='bus-pullup'||plan.role==='parallel-port')&&assemblyVerdict(plan,choice).status!=='省装候选')
      return '请在装配取舍中确认替代上拉或保留接口，复核完成前暂停删除。';
    if (old==null) return;
    if (!choice) return '接线、规格或功能条件有变化，旧装配决定已暂停。请重新核对并保存。';
    if (choice.goal==='keep'||choice.goal==='review') return plan.parts.map(p=>p.ref).join('、')+' 已标为保留或待复核。请先核对装配选择。';
  }

  put(scope: string, plan: AssemblyPlan, partId: string, intent: AssemblyIntent): Promise<boolean> {
    const key = this.key(scope, plan.key);
    const next = savedAssembly(plan, partId, intent) ?? null;
    // Resets all write null. Identify the operation, not the stored value.
    const pending={value:next};
    this.pending.set(key,pending);
    const written = this.writes.then(() => this.storage.write(key, next)).catch(() => false);
    this.writes = written;
    return written.then(ok => {
      if (ok && this.pending.get(key) === pending) this.pending.delete(key);
      return ok;
    });
  }

  collect(scope: string, index: CircuitIndex): SavedAssembly[] {
    const result: SavedAssembly[] = [];
    const seen = new Set<string>();
    for (const part of index.components.values()) {
      const plan = assemblyPlan(index, part);
      if (seen.has(plan.key)) continue;
      seen.add(plan.key);
      const entry = this.read(scope, plan);
      if (entry) result.push(entry);
    }
    return result;
  }
}
