import { parseNativeJlcNetlist } from './native-netlist';
import type { ProjectData } from './project-data';

export function netlistProject(text: string, filename: string): ProjectData {
  const board = parseNativeJlcNetlist(text);
  if (!board.components.size) throw new Error('网表中没有带位号的器件。请导出 JLCEDA 格式的 JSON 网表。');
  if (!board.nets.size) throw new Error('网表缺少引脚与网络的连接，请从原理图重新导出 JLCEDA 网表。');
  const title = filename.replace(/(?:\.netlist)?\.json$/i, '') || '我的网表';
  return { title, schematics: [{
    id: 'board', name: title, components: [...board.components.values()], nets: [...board.nets.values()],
    pages: [{ id: 'netlist', name: '网表连接视图' }],
  }] };
}
