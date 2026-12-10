const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { parseArgs, promisify } = require('node:util');
const esbuild = require('esbuild');
const { template } = require('./project-template.cjs');
const root = path.resolve(__dirname, '..');
const run = promisify(execFile);
const usage = 'npm run export -- --netlist 工程网表.json [--svg 图页.svg] [--title 标题] [--notice 署名文件] [--with-reports] --out 点读.html\n' +
  'npm run export -- --project 工程.eprj3 [--eda EDA可执行文件] --out 点读.html';

async function fromHost(source, executable, directory) {
  const exe = executable || process.env.READER_EDA || (process.platform === 'win32' ? 'lceda-pro.exe' : 'lceda-pro');
  async function cli(args) {
    const { stdout } = await run(exe, args, { timeout: 135000, windowsHide: true, maxBuffer: 96 * 1024 * 1024 });
    const result = JSON.parse(stdout.replace(/^\uFEFF/, '').trim());
    if (!Object.hasOwn(result, 'value')) throw new Error('嘉立创 EDA 未返回工程数据。' + (result.error?.message || ''));
    return result.value;
  }
  const canonical = file => process.platform === 'win32' ? path.resolve(file).toLowerCase() : path.resolve(file);
  const matches = (await cli(['session', 'list'])).filter(s => s.status === 'alive' && s.path && canonical(s.path) === canonical(source));
  if (matches.length !== 1) throw new Error('请在嘉立创 EDA 专业版中打开指定工程及其一个原理图图页，并保留一个该路径的活动会话。');
  const bundle = await esbuild.build({ entryPoints: [path.join(root, 'src/capture-project.ts')], bundle: true,
    format: 'iife', globalName: 'Jianwei', target: 'es2022', write: false });
  const code = path.join(directory, 'read-project.js');
  await fs.writeFile(code, bundle.outputFiles[0].text + '\nreturn await Jianwei.captureProject();');
  return cli(['invoke', '--session', matches[0].sessionId, '--timeout', '120000', '--code-file', code]);
}

async function main() {
  const strings = Object.fromEntries(['netlist', 'svg', 'project', 'eda', 'out', 'title', 'notice','catalog'].map(k => [k, { type: 'string' }]));
  const { values } = parseArgs({ options: { ...strings, 'with-reports': { type: 'boolean' }, help: { type: 'boolean' } } });
  if (values.help) { console.log(usage); return; }
  if (Boolean(values.project) === Boolean(values.netlist) || !values.out || (values.project && (values.svg || values['with-reports']))) throw new Error(usage);
  if (!/\.html?$/i.test(values.out)) throw new Error('输出文件名需要以 .html 或 .htm 结尾。');
  const output = path.resolve(values.out);
  if ([values.project, values.netlist, values.svg].filter(Boolean).some(x => path.relative(path.resolve(x), output) === '')) throw new Error('输出路径与输入文件重复。');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'jianwei-export-'));
  const stage = output + '.' + randomUUID() + '.tmp';
  try {
    const lib = path.join(directory, 'project.cjs');
    await esbuild.build({ stdin: { contents: 'export {parseJlcNetlist} from "./src/circuit";export {projectHtml} from "./src/project-data";', resolveDir: root },
      platform: 'node', format: 'cjs', bundle: true, outfile: lib });
    const { parseJlcNetlist, projectHtml } = require(lib);
    let project;
    if (values.project) project = await fromHost(path.resolve(values.project), values.eda, directory);
    else {
      const [text, svg] = await Promise.all([fs.readFile(values.netlist, 'utf8'), values.svg && fs.readFile(values.svg, 'utf8')]);
      const index = parseJlcNetlist(text);
      const name = values.title || path.basename(values.netlist).replace(/(?:\.netlist)?\.json$/i, '');
      const pageName = values.svg ? (values.title ? '图页 1' : path.parse(values.svg).name) : '连接视图';
      project = { title: name, schematics: [{ id: 'schematic', name, components: [...index.components.values()], nets: [...index.nets.values()],
        pages: [{ id: 'page', name: pageName, svg }] }] };
      if (values['with-reports']) project.schematics[0].records = await require('./project-records.cjs').projectRecords(text, index);
    }
    if (values.title) project.title = values.title;
    if (values.notice) project.notice = await fs.readFile(values.notice, 'utf8');
    if (values.catalog) {
      const rows=JSON.parse(await fs.readFile(values.catalog,'utf8')).rows;
      project.catalog=rows.filter(p=>project.schematics.some(s=>s.components.some(c=>c.partNumber===p.code && c.model===p.model)));
    }
    const html = projectHtml(await template(), project);
    await fs.mkdir(path.dirname(output), { recursive: true });
    await fs.writeFile(stage, html, { flag: 'wx' });
    await fs.rename(stage, output);
    const pages = project.schematics.flatMap(s => s.pages);
    console.log('已导出 ' + output + '（' + project.schematics.length + ' 张原理图、' + pages.length + ' 个图页，其中 ' + pages.filter(p => p.svg).length + ' 页带原图）');
  } finally {
    await fs.rm(stage, { force: true });
    for (const name of ['read-project.js', 'project.cjs']) await fs.rm(path.join(directory, name), { force: true });
    await fs.rmdir(directory);
  }
}
main().catch(error => {
  console.error(error.code === 'ENOENT' ? '找不到指定的文件或 EDA 可执行程序。' : String(error.message).slice(0, 700));
  process.exitCode = 1;
});
