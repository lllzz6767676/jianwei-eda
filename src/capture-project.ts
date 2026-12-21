import type { CircuitIndex } from './circuit';
import { parseNativeJlcNetlist } from './native-netlist';
import type { ProjectData, ProjectPage } from './project-data';
import {readWithin} from '../pcb/src/read-timeout';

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
  // Some editor versions omit a primitive API or throw synchronously.
  // Hotspots are optional. Keep the SVG and the remaining valid objects.
  const [parts, wires] = await Promise.allSettled([
    Promise.resolve().then(()=>eda.sch_PrimitiveComponent.getAll()),
    Promise.resolve().then(()=>eda.sch_PrimitiveWire.getAll())
  ]);
  const matchedParts = new Map<ISCH_PrimitiveComponent, string>();
  if (parts.status === 'fulfilled'&&Array.isArray(parts.value)) {
    const ids = new Map<string, string>();
    for (const part of parts.value) {
      try{
        const primitive = part.getState_PrimitiveId();
        const matched = index.componentFor(part.getState_UniqueId?.() || primitive, part.getState_Designator(), page.uuid);
        if (primitive&&matched) { ids.set(primitive, matched.id); matchedParts.set(part, matched.id); }
      }catch{ /* Unsupported symbol. */ }
    }
    result.componentIds = Object.fromEntries(ids);
  }
  if (wires.status === 'fulfilled'&&Array.isArray(wires.value)) {
    const ids = new Map<string, string>();
    const unnamed: ISCH_PrimitiveWire[] = [];
    for (const wire of wires.value) {
      try{
        const name = wire.getState_Net();
        const net = name && index.netFor({ name, sheetId: page.uuid });
        if (net) ids.set(wire.getState_PrimitiveId(), net.id);
        else if (!name) unnamed.push(wire);
      }catch{ /* Unsupported wire. */ }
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
  const coordinates = new Map<string, Set<string>>();
  const candidates = [...parts].filter(([, id]) => index.netsFor(id).length);
  for (let i = 0; i < candidates.length; i += 8) {
    await Promise.all(candidates.slice(i, i + 8).map(async ([part, id]) => {
      let pins: ISCH_PrimitiveComponentPin[] | undefined;
      try { pins = await part.getAllPins(); } catch { return; }
      if(!Array.isArray(pins))return;
      for (const pin of pins) {
        try{
          const x=pin.getState_X(),y=pin.getState_Y(),number=pin.getState_PinNumber();
          if(!Number.isFinite(x)||!Number.isFinite(y))continue;
          const nets = index.netsFor(id).filter(net => net.endpoints.some(p => p.componentId === id && p.pin === number));
          const key = coordinateKey(x,y);
          const names = coordinates.get(key) ?? new Set<string>();
          for (const net of nets) names.add(net.id);
          coordinates.set(key, names);
        }catch{ /* Skip a malformed pin, retain its siblings. */ }
      }
    }));
  }
  for (const wire of wires) {
    let lines,primitive;
    try{lines=wire.getState_Line();primitive=wire.getState_PrimitiveId();}catch{continue;}
    if(!Array.isArray(lines)||!lines.length||!primitive)continue;
    const segments = (Array.isArray(lines[0]) ? lines : [lines]) as number[][];
    if(!segments.every(line=>Array.isArray(line)&&line.length>=4&&line.length%2===0&&line.every(Number.isFinite)))continue;
    const matches = new Set<string>();
    for (const line of segments) {
      for (const i of [0, line.length - 2]) {
        for (const net of coordinates.get(coordinateKey(line[i], line[i + 1])) ?? []) matches.add(net);
      }
    }
    if (matches.size === 1) ids.set(primitive, [...matches][0]);
  }
}

/** Net identity belongs to a schematic. Pages of the same schematic share its netlist. */
export async function captureProject(): Promise<ProjectData> {
  const read=<T>(request:Promise<T>)=>readWithin(request,12000,'读取工程信息超时，请检查图页后重试。');
  const project = await read(eda.dmt_Project.getCurrentProjectInfo());
  const initial = await read(eda.dmt_Schematic.getCurrentSchematicPageInfo());
  if (!project?.uuid || !initial?.uuid) throw new Error('请在要导出的工程中打开一个原理图图页。');
  let expected = initial.uuid;
  let drawing = initial.parentSchematicUuid;
  let switched = false;
  const currentPage = async () => {
    const [active,page]=await read(Promise.all([eda.dmt_Project.getCurrentProjectInfo(),eda.dmt_Schematic.getCurrentSchematicPageInfo()]));
    return active?.uuid===project.uuid&&page?.uuid===expected&&
      (!drawing||!page.parentSchematicUuid||page.parentSchematicUuid===drawing);
  };
  const check = async () => {
    if (!await currentPage()) throw new Error('导出时活动图页发生变化。请回到目标工程重新导出。');
  };
  const schematics = (await read(eda.dmt_Schematic.getAllSchematicsInfo())).filter(s => s.parentProjectUuid === project.uuid);
  if(!schematics.some(s=>(!drawing||s.uuid===drawing)&&s.page.some(p=>p.uuid===initial.uuid)))
    throw Error('起始图页不在当前工程中，请重新打开工程后导出。');
  const output: ProjectData = { id: project.uuid, title: project.friendlyName || project.name, schematics: [] };
  try {
    for (const schematic of schematics) {
      if (!schematic.page.length) continue;
      let index: CircuitIndex | undefined;
      const pages: ProjectPage[] = [];
      for (const page of schematic.page) {
        await check();
        if (expected !== page.uuid) {
          const tab = await read(eda.dmt_EditorControl.openDocument(page.uuid));
          if (!tab) throw new Error('无法打开图页 ' + page.name);
          expected = page.uuid;
          drawing = schematic.uuid;
          switched = true;
          if (!await readWithin(eda.dmt_EditorControl.waitForDocumentReady(tab,12000),12500,'等待图页超时 · '+page.name))
            throw new Error('等待图页超时 · ' + page.name);
          await check();
        }
        if(drawing&&drawing!==schematic.uuid)throw Error('图页与原理图归属不一致，已停止导出。');
        if(!index){
          index=await readWithin(readSchematicNetlist(),20000,'网表读取超时 · '+page.name);
          await check();
        }
        pages.push(await readWithin(capturePage(page, index),30000,'图页读取超时 · '+page.name));
        await check();
      }
      output.schematics.push({ id: schematic.uuid, name: schematic.name, pages, components: [...index!.components.values()], nets: [...index!.nets.values()] });
    }
    if (!output.schematics.length) throw new Error('当前工程没有可导出的原理图。');
    return output;
  } finally {
    if (switched && expected !== initial.uuid && await currentPage()) {
      const tab = await read(eda.dmt_EditorControl.openDocument(initial.uuid));
      if (tab) await readWithin(eda.dmt_EditorControl.waitForDocumentReady(tab,12000),12500,'返回起始图页超时。');
    }
  }
}
