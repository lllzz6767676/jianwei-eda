import type { CircuitIndex } from './circuit';
import { assemblyPlan, savedAssembly, validAssembly, type AssemblyPlan, type AssemblyIntent, type SavedAssembly } from './assembly';

export function assemblyScope(project: string, schematic: string): string {
  return JSON.stringify([project, schematic]);
}

interface Storage {
  read(key: string): unknown;
  write(key: string, value: SavedAssembly | null): Promise<boolean>;
}

export class AssemblyStore {
  private pending = new Map<string, SavedAssembly | null>();
  private writes: Promise<unknown> = Promise.resolve();
  constructor(private storage: Storage) {}

  private key(scope: string, group: string) {
    return 'assembly-v1-' + encodeURIComponent(JSON.stringify([scope, group]));
  }

  read(scope: string, plan: AssemblyPlan): SavedAssembly | undefined {
    const key = this.key(scope, plan.key);
    return validAssembly(plan, this.pending.has(key) ? this.pending.get(key) : this.storage.read(key));
  }

  put(scope: string, plan: AssemblyPlan, partId: string, intent: AssemblyIntent): Promise<boolean> {
    const key = this.key(scope, plan.key);
    const next = savedAssembly(plan, partId, intent) ?? null;
    this.pending.set(key, next);
    const written = this.writes.then(() => this.storage.write(key, next)).catch(() => false);
    this.writes = written;
    return written.then(ok => {
      if (ok && this.pending.get(key) === next) this.pending.delete(key);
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
