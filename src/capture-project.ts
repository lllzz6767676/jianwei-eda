import type { CircuitIndex } from './circuit';
import { parseNativeJlcNetlist } from './native-netlist';
import type { ProjectData, ProjectPage } from './project-data';

export async function readSchematicNetlist(): Promise<CircuitIndex> {
  // The CLI and the installed extension both accept the wire-format enum value.
  const format = 'JLCEDA' as ESYS_NetlistType;
  let text: string | undefined;
  try { text = await (await eda.sch_ManufactureData.getNetlistFile('Jianwei', format))?.text(); } catch { /* Text API on older editors. */ }
  text ||= await eda.sch_Netlist.getNetlist(format);
  if (!text) throw new Error('当前原理图未返回网表。');
  return parseNativeJlcNetlist(text);
}

export async function capturePage(page: IDMT_SchematicPageItem, index: CircuitIndex): Promise<ProjectPage> {
  const result: ProjectPage = { id: page.uuid, name: page.name };
  try { result.svg = await (await eda.sch_ManufactureData.getSvgFile('Jianwei'))?.text(); } catch { /* Connection view is always available. */ }
  if (!result.svg) return result;
  const [parts, wires] = await Promise.allSettled([eda.sch_PrimitiveComponent.getAll(), eda.sch_PrimitiveWire.getAll()]);
  const matchedParts = new Map<ISCH_PrimitiveComponent, string>();
  if (parts.status === 'fulfilled') {
    const ids = new Map<string, string>();
    for (const part of parts.value) {
      const primitive = part.getState_PrimitiveId();
      const matched = index.componentFor(part.getState_UniqueId() || primitive, part.getState_Designator(), page.uuid);
      if (matched) { ids.set(primitive, matched.id); matchedParts.set(part, matched.id); }
    }
    result.componentIds = Object.fromEntries(ids);
  }
  if (wires.status === 'fulfilled') {
    const ids = new Map<string, string>();
    const unnamed: ISCH_PrimitiveWire[] = [];
    for (const wire of wires.value) {
      const name = wire.getState_Net();
      const net = name && index.netFor({ name, sheetId: page.uuid });
      if (net) ids.set(wire.getState_PrimitiveId(), net.id);
      else if (!name) unnamed.push(wire);
    }
    if (unnamed.length) await matchUnnamedWires(unnamed, matchedParts, index, ids);
    result.wireIds = Object.fromEntries(ids);
  }
  return result;
}

const coordinateKey = (x: number, y: number) => x.toFixed(6) + ',' + y.toFixed(6);

/** A wire ending on a pin inherits that pin's exported electrical net. Drawing crossings are ignored. */
async function matchUnnamedWires(wires: ISCH_PrimitiveWire[], parts: Map<ISCH_PrimitiveComponent, string>,
  index: CircuitIndex, ids: Map<string, string>): Promise<void> {
  const known = new Set(ids.values());
  const coordinates = new Map<string, Set<string>>();
  const candidates = [...parts].filter(([, id]) => index.netsFor(id).some(net => !known.has(net.id)));
  for (let i = 0; i < candidates.length; i += 8) {
    await Promise.all(candidates.slice(i, i + 8).map(async ([part, id]) => {
      let pins: ISCH_PrimitiveComponentPin[] | undefined;
      try { pins = await part.getAllPins(); } catch { return; }
      for (const pin of pins ?? []) {
        const nets = index.netsFor(id).filter(net => net.endpoints.some(p => p.componentId === id && p.pin === pin.getState_PinNumber()));
        const key = coordinateKey(pin.getState_X(), pin.getState_Y());
        const names = coordinates.get(key) ?? new Set<string>();
        for (const net of nets) names.add(net.id);
        coordinates.set(key, names);
      }
    }));
  }
  for (const wire of wires) {
    const lines = wire.getState_Line();
    const segments = (Array.isArray(lines[0]) ? lines : [lines]) as number[][];
    const matches = new Set<string>();
    for (const line of segments) {
      if (line.length < 4 || line.length % 2) continue;
      for (const i of [0, line.length - 2]) {
        for (const net of coordinates.get(coordinateKey(line[i], line[i + 1])) ?? []) matches.add(net);
      }
    }
    if (matches.size === 1) ids.set(wire.getState_PrimitiveId(), [...matches][0]);
  }
}

/** Net identity belongs to a schematic. Pages of the same schematic share its netlist. */
export async function captureProject(): Promise<ProjectData> {
  const project = await eda.dmt_Project.getCurrentProjectInfo();
  const initial = await eda.dmt_Schematic.getCurrentSchematicPageInfo();
  if (!project || !initial) throw new Error('请在要导出的工程中打开一个原理图图页。');
  let expected = initial.uuid;
  let switched = false;
  const currentPage = async () => (await eda.dmt_Schematic.getCurrentSchematicPageInfo())?.uuid;
  const check = async () => {
    if (await currentPage() !== expected) throw new Error('导出时活动图页发生变化。请回到目标工程重新导出。');
  };
  const schematics = (await eda.dmt_Schematic.getAllSchematicsInfo()).filter(s => s.parentProjectUuid === project.uuid);
  const output: ProjectData = { id: project.uuid, title: project.friendlyName || project.name, schematics: [] };
  try {
    for (const schematic of schematics) {
      if (!schematic.page.length) continue;
      let index: CircuitIndex | undefined;
      const pages: ProjectPage[] = [];
      for (const page of schematic.page) {
        await check();
        if (expected !== page.uuid) {
          const tab = await eda.dmt_EditorControl.openDocument(page.uuid);
          if (!tab) throw new Error('无法打开图页 ' + page.name);
          expected = page.uuid;
          switched = true;
          if (!await eda.dmt_EditorControl.waitForDocumentReady(tab)) throw new Error('等待图页超时 · ' + page.name);
          await check();
        }
        index ??= await readSchematicNetlist();
        pages.push(await capturePage(page, index));
        await check();
      }
      output.schematics.push({ id: schematic.uuid, name: schematic.name, pages, components: [...index!.components.values()], nets: [...index!.nets.values()] });
    }
    if (!output.schematics.length) throw new Error('当前工程没有可导出的原理图。');
    return output;
  } finally {
    if (switched && expected !== initial.uuid && await currentPage() === expected) {
      const tab = await eda.dmt_EditorControl.openDocument(initial.uuid);
      if (tab) await eda.dmt_EditorControl.waitForDocumentReady(tab);
    }
  }
}
