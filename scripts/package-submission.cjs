const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { mkdtemp, mkdir, readFile, rename, rm, rmdir, writeFile } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const JSZip = require('jszip');
const version = require('../extension.json').version;
const root = path.resolve(__dirname, '..');
const git = args => execFileSync('git', args, { cwd: root, windowsHide: true, encoding: 'utf8' }).trim();

async function main() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'schematic-contest-package-'));
  const source = path.join(dir, 'source.zip');
  const bundle = path.join(dir, 'history.bundle');
  const title = '见微-v' + version;
  const target = path.join(root, 'build', 'dist', title + '-参赛包.zip');
  try {
    const commit = git(['rev-parse', 'HEAD']);
    const branch = git(['branch', '--show-current']);
    git(['archive', '--format=zip', '--prefix=' + title + '/', '--output', source, commit]);
    git(['bundle', 'create', bundle, 'HEAD', ...(branch ? ['refs/heads/' + branch] : [])]);
    const archive = await JSZip.loadAsync(await readFile(source), {checkCRC32: true});
    const checksums = await archive.file(title + '/competition/checksums.txt').async('string');
    for (const row of checksums.trim().split(/\r?\n/)) {
      const [expected, name] = row.split('  ');
      const entry = archive.file(title + '/' + name);
      if (!entry || createHash('sha256').update(await entry.async('nodebuffer')).digest('hex') !== expected) {
        throw new Error('参赛包文件未通过 SHA-256 校验 · ' + name);
      }
    }
    const date = new Date(git(['show', '-s', '--format=%cI', commit]));
    archive.file(title + '/项目开发历史.bundle', await readFile(bundle), {date, createFolders: false});
    await mkdir(path.dirname(target), {recursive: true});
    // Publish from the destination volume so replacement works even if TEMP is on a different drive.
    const stage = target + '.' + path.basename(dir) + '.tmp';
    try {
      await writeFile(stage, await archive.generateAsync({type: 'nodebuffer', compression: 'DEFLATE'}));
      await rename(stage, target);
    }
    finally { await rm(stage, {force: true}); }
    console.log(path.relative(root, target) + ' · Git ' + commit.slice(0, 12));
  } finally {
    for (const f of [source, bundle]) await rm(f, {force: true});
    await rmdir(dir);
  }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
