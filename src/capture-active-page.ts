import { capturePage, readSchematicNetlist } from './capture-project';
import type { CircuitIndex } from './circuit';
import type { ProjectData } from './project-data';

// The browser reads just the visible drawing. The electrical netlist belongs to its whole schematic.
async function activeDrawing() {
  const tab = await eda.dmt_SelectControl.getCurrentDocumentInfo();
  if (!tab) return;
  const [project, page] = await Promise.all([
    eda.dmt_Project.getCurrentProjectInfo(),
    eda.dmt_Schematic.getCurrentSchematicPageInfo(),
  ]);
  if (!project || !page || tab.uuid !== page.uuid ||
      (tab.parentProjectUuid && tab.parentProjectUuid !== project.uuid)) return;
  return { project, page };
}

export async function identify() {
  const active = await activeDrawing();
  if (!active) return null;
  const { project, page } = active;
  return { projectId: project.uuid, pageId: page.uuid, title: project.friendlyName || project.name, page: page.name };
}

function wiring(index: CircuitIndex) {
  // Some exports enumerate the same pins in a different order.
  return JSON.stringify([
    [...index.components.values()].map(part => JSON.stringify(part)).sort(),
    [...index.nets.values()].map(({endpoints, ...net}) =>
      JSON.stringify([net, endpoints.map(pin => JSON.stringify(pin)).sort()])).sort(),
  ]);
}

export async function capture(projectId: string, pageId: string): Promise<ProjectData | null> {
  async function current() {
    const active = await activeDrawing();
    return active?.project.uuid === projectId && active.page.uuid === pageId ? active : undefined;
  }
  const active = await current();
  if (!active) return null;
  const { project, page } = active;
  const index = await readSchematicNetlist();
  if (!await current()) return null;
  const drawing = await capturePage(page, index);
  if (!await current()) return null;
  // A user can edit a wire without changing page IDs while SVG export runs.
  const after = await readSchematicNetlist();
  if (!await current() || wiring(index) !== wiring(after)) return null;
  return {
    id: project.uuid, title: project.friendlyName || project.name,
    schematics: [{
      id: page.parentSchematicUuid, name: '当前图页', pages: [drawing],
      components: [...index.components.values()], nets: [...index.nets.values()],
    }],
  };
}
