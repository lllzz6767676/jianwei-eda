import type { Component, Net } from './circuit';
import type { SavedAssembly } from './assembly';
import type { Mode } from './reader';

export interface ProjectPage {
  id: string;
  name: string;
  svg?: string;
  componentIds?: Record<string, string>;
  wireIds?: Record<string, string>;
}
export interface SchematicData {
  id: string;
  name: string;
  components: Component[];
  nets: Net[];
  pages: ProjectPage[];
  records?: RecordedQuestion[];
  assemblyChoices?: SavedAssembly[];
}
export interface RecordedQuestion {
  key: string;
  question: string;
  answers: { model: string; answer?: string; error?: string; finishedAt: string;
    review?: { verdict: string; note: string }; sources: { id: string; line: string }[] }[];
}
export interface ProjectData {
  id?: string;
  title: string;
  notice?: string;
  catalog?: import('./catalog').CatalogItem[];
  start?: { schematic: string; page: string; object: string; mode: Mode };
  schematics: SchematicData[];
}

export function encodeProjectData(project: ProjectData): string {
  return JSON.stringify(project).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

export function projectHtml(template: string, project: ProjectData): string {
  const marker = '<!--PROJECT_JSON-->';
  if (template.split(marker).length !== 2) throw new Error('点读模板缺失或不完整。');
  if (!project.schematics.length || project.schematics.some(s => !s.pages.length)) throw new Error('工程没有可点读的图页。');
  return template.replace(marker, () => encodeProjectData(project));
}
