// Run via the official lceda-pro invoke --code-file command with the sample project open.
const current = await eda.dmt_Schematic.getCurrentSchematicPageInfo();
if (!current?.uuid) {
  const [page] = await eda.dmt_Schematic.getAllSchematicPagesInfo();
  if (!page?.uuid) throw new Error('请先打开 STM32 样板的 P1 图页');
  const tab = await eda.dmt_EditorControl.openDocument(page.uuid);
  if (!await eda.dmt_EditorControl.waitForDocumentReady(tab)) throw new Error('样板原理图未就绪');
}

const file = await eda.sch_ManufactureData.getNetlistFile('stm32', 'JLCEDA');
const netlist = JSON.parse(await file.text());
const propertyNames = [
  'Designator', 'Channel ID', 'Unique ID', 'Manufacturer Part', 'Value',
  'Supplier Part', 'Supplier', 'DeviceName', 'FootprintName', 'Description',
  'LCSC Part Name', 'Datasheet',
];
const components = Object.fromEntries(Object.entries(netlist.components).map(([id, row]) => [
  id,
  {
    props: Object.fromEntries(propertyNames.filter(key => key in row.props).map(key => [key, row.props[key]])),
    pinInfoMap: row.pinInfoMap,
  },
]));
return { version: netlist.version, components };
