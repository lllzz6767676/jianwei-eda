import type { Component, Net } from './circuit';
import type { SavedAssembly } from './assembly';
import type { Mode } from './reader';

export interface ProjectPage {
  id: string;
  name: string;
  svg?: string;
  startObject?: string;
  note?: string;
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
  partReadings?: Record<string, { engineer: string; beginner: string; evidence?: string[] }>;
  references?: ProjectReference[];
  assemblyChoices?: SavedAssembly[];
  batch?: number;
  bomExamples?: { original:string; planned:string; swapped:string };
}
export interface ProjectReference {
  title: string;
  items: { text: string; url?: string; link?: string }[];
}
export interface RecordedQuestion {
  key: string;
  question: string;
  provenance?: { caseId: string; board: string; netlistSha256: string; promptSha256: string };
  answers: { model: string; answer?: string; error?: string; finishedAt: string;
    review?: { verdict: string; note: string; signature?: string };
    automation?: { status: 'independent-first-pass' | 'model-retry' | 'local-review' | 'needs-confirmation' | 'needs-review' | 'no-answer';
      conclusion?: string; check?: 'single-branch'; issues?: string[];
      presentation?: { status: 'local-review' | 'needs-confirmation' | 'package-review'; conclusion?: string; warnings: string[] } };
    sources: { id: string; line: string }[] }[];
}
export interface ProjectData {
  id?: string;
  title: string;
  notice?: string;
  catalog?: import('./catalog').CatalogItem[];
  start?: { schematic: string; page: string; object: string; mode: Mode };
  revisionPair?: {before:string; after:string};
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
