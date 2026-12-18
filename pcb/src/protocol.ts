import type { Board } from './model';
export const topic='jianwei-pcb:';
export type Target={id?:string;net?:string;snap?:boolean;pad?:string};
export type FromPanel=
  | {type:'ready'|'refresh'}
  | {type:'manual'}
  | {type:'reverse';token:string;pad:string}
  | {type:'menu';action:'show'|'close';id:string}
  | {type:'mode';expert:boolean}
  | {type:'doc';url:string}
  | {type:'locate'|'highlight';token:string;target:Target}
  | {type:'save';token:string};
export type ToPanel=
  | {type:'sync';board:Board;token:string;expert:boolean;first?:boolean}
  | {type:'focus';token:string;target:Target}
  | {type:'message'|'stale'|'busy';text:string};
