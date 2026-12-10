const fs = require('node:fs/promises');
const { execFile } = require('node:child_process');
const { promisify, parseArgs } = require('node:util');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const run = promisify(execFile);
const root = path.resolve(__dirname, '..');
const project = path.join(root, 'sample', 'cli-converted', 'stm32', 'stm32.eprj3');

async function main() {
  const {values} = parseArgs({ options: { eda: {type: 'string'}, out: {type: 'string'} } });
  const exe = values.eda || process.env.READER_EDA || (process.platform === 'win32' ? 'lceda-pro.exe' : 'lceda-pro');
  const cli = async args => {
    const {stdout} = await run(exe, args, { cwd: root, windowsHide: true, timeout: 45000, maxBuffer: 16 * 1024 * 1024 });
    const result = JSON.parse(stdout.replace(/^\uFEFF/, '').trim());
    if (!Object.hasOwn(result, 'value')) throw new Error('EDA CLI 未能返回工程数据。');
    return result.value;
  };
  const sessions = await cli(['session', 'list']);
  const canonical = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
  const active = sessions.filter(s => s.status === 'alive' && s.path && canonical(s.path) === canonical(project));
  if (active.length !== 1) throw new Error('请在嘉立创 EDA 中打开本仓库的 stm32.eprj3 样板，并保留一个该工程的活动会话。');
  const netlist = await cli(['invoke', '--session', active[0].sessionId, '--timeout', '15000', '--code-file', path.join(__dirname, 'capture-host-netlist.js')]);
  if (!netlist?.components || !Object.keys(netlist.components).length) throw new Error('未取得含元件的 JLCEDA 网表。');
  const text = JSON.stringify(netlist, null, 2) + '\n';
  if (!values.out) return process.stdout.write(text);
  const target = path.resolve(values.out);
  await fs.mkdir(path.dirname(target), {recursive: true});
  const temp = target + '.' + randomUUID() + '.tmp';
  await fs.writeFile(temp, text);
  try { await fs.rename(temp, target); }
  finally { await fs.rm(temp, {force: true}); }
  console.log('已导出 ' + Object.keys(netlist.components).length + ' 个元件的宿主网表。');
}
main().catch(e => {
  let message = e.message;
  if (e.code === 'ENOENT') message = '找不到嘉立创 EDA CLI。用 --eda 指定专业版可执行文件的完整路径。';
  else if (e.killed || e.stdout?.includes('REQUEST_TIMEOUT')) message = 'EDA 未在时限内返回网表。请点选样板的 P1 图页再导出。';
  console.error(message);
  process.exitCode = 1;
});
