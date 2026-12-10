const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const esbuild = require('esbuild');
const { template } = require('./project-template.cjs');

const root = path.resolve(__dirname, '..');
const boards = path.join(root, 'examples', 'field-boards');
const output = path.join(root, 'build', 'dist', '见微-三张真实板点读.html');
const exec = promisify(execFile);

async function main() {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'jianwei-field-art-'));
  const artwork = path.join(folder, 'pro-micro-tx.svg');
  const pending = output + '.' + randomUUID() + '.tmp';
  const python = process.env.READER_PYTHON || 'python';
  try {
    await exec(python, ['scripts/field-boards.py', '--check'], { cwd: root, windowsHide: true });
    const [page, bundled, sources] = await Promise.all([
      template(),
      esbuild.build({ stdin: { contents: 'export {parseJlcNetlist} from "./src/circuit"; export {projectHtml} from "./src/project-data";', resolveDir: root },
        platform: 'node', format: 'esm', bundle: true, write: false }),
      fs.readFile(path.join(boards, 'sources.json'), 'utf8').then(JSON.parse),
      exec(python, ['scripts/field-boards.py', '--artwork', artwork], { cwd: root, windowsHide: true }),
    ]);
    const lib = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].contents).toString('base64'));
    const entries = [
      { id: 'pro-micro-v20', title: 'Pro Micro USB-C', page: '厂商原图节选 · 点 R6、D3 或导线', art: await fs.readFile(artwork, 'utf8') },
      { id: 'pro-micro-r6-ground', directory: 'pro-micro-v20', file: 'r6-to-ground.netlist.json', title: 'Pro Micro USB-C', page: '改接副本 · R6.1 接 GND' },
      { id: 'qwiic-tmp117', title: 'TMP117 温度传感器', page: '原版网表连接视图' },
      { id: 'qwiic-pca9615', title: 'PCA9615 差分 I²C', page: '原版网表连接视图' },
    ];
    const schematics = await Promise.all(entries.map(async entry => {
      const index = lib.parseJlcNetlist(await fs.readFile(path.join(boards, entry.directory || entry.id, entry.file || 'original.netlist.json'), 'utf8'));
      return { id: entry.id, name: entry.title, components: [...index.components.values()], nets: [...index.nets.values()],
        pages: [{ id: 'sheet', name: entry.page, svg: entry.art }] };
    }));
    const notice = [
      '三张原版低压硬件由 SparkFun Electronics 设计。Pro Micro 延续 Team Arduino 的原始 Arduino Mini 设计。硬件原图与派生接线资料采用 CC BY-SA 4.0。',
      '原图页显示厂商 PDF 的发送指示灯支路节选，可点击 R6、D3 及该支路三条导线。右侧列表提供完整上游网表。',
      '切换图页可比较单引脚改接副本。副本只将 R6.1 从 TXLED 改接到 GND，界面显示副本实际接线。',
      '',
      ...sources.boards.map(item => item.title + '\n' + item.repository + '/blob/' + item.commit + '/' + item.schematic + '\n原始 SHA-256 ' + item.sha256),
      '',
      '原图节选 PDF ' + sources.boards[0].artwork.url,
      'PDF SHA-256 ' + sources.boards[0].artwork.sha256,
    ].join('\n');
    const withCredit = page.replace('<pre id="project-notice" hidden></pre>', '<pre id="project-notice" hidden></pre>' +
      '<p>硬件及其派生接线资料采用 <a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="noopener noreferrer">CC BY-SA 4.0</a>。</p>');
    const html = lib.projectHtml(withCredit, { id: 'field-boards', title: '三张真实板点读', notice, schematics,
      start: { schematic: 'pro-micro-v20', page: 'sheet', object: 'component:R6', mode: 'both' } });
    await fs.mkdir(path.dirname(output), { recursive: true });
    await fs.writeFile(pending, html, { flag: 'wx' });
    await fs.rename(pending, output);
    console.log('已生成 ' + path.relative(root, output));
  } finally {
    await fs.rm(pending, { force: true });
    await fs.rm(artwork, { force: true });
    await fs.rmdir(folder);
  }
}

main().catch(error => { console.error(error.stderr || error.message); process.exitCode = 1; });
