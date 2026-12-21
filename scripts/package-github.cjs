// Package the marketplace extension with the already tested Windows helper.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('jszip');
const { createScanner } = require('./release-safety.cjs');
const { name, version } = require('../extension.json');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'build/dist');
const plugin = name + '_v' + version + '.eext';
const options = { checkCRC32: true };
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const read = (zip, file) => {
  const entry = zip.file(file);
  assert.ok(entry, '缺少文件 ' + file);
  return entry.async('nodebuffer');
};

async function main() {
  const records = (await fs.readFile(path.join(root, 'competition/checksums.txt'), 'utf8')).split(/\r?\n/);
  async function checked(file) {
    const bytes = await fs.readFile(path.join(dist, file));
    assert.ok(records.includes(digest(bytes) + '  build/dist/' + file), '校验值不匹配 ' + file);
    return bytes;
  }

  const desktop = await checked(plugin);
  const submitted = await checked('marketplace/' + plugin);
  const guide = await checked('v' + version + '/jianwei-install.html');
  assert.ok(guide.includes(digest(submitted)) && guide.includes(plugin), '图文指南与安装包不匹配');
  const helper = await JSZip.loadAsync(await checked('v' + version + '/jianwei-api.zip'), options);
  assert.deepEqual(await read(helper, plugin), desktop);
  const original = await JSZip.loadAsync(desktop, options);
  const listed = await JSZip.loadAsync(submitted, options);
  const manifest = JSON.parse(await read(listed, 'extension.json'));
  const base = JSON.parse(await read(original, 'extension.json'));
  for (const field of ['description', 'repository', 'images', 'homepage', 'bugs']) {
    delete manifest[field];
    delete base[field];
  }
  assert.deepEqual(manifest, base);
  for (const file of Object.keys(original.files)) {
    if (file !== 'extension.json') assert.deepEqual(await read(listed, file), await read(original, file));
  }

  const zip = new JSZip();
  zip.file('安装与升级图解.html', guide, { date: new Date('2025-01-01T00:00:00Z'), createFolders: false });
  for (const file of Object.keys(helper.files)) {
    const bytes = file === plugin ? submitted : await read(helper, file);
    zip.file(file, bytes, { date: new Date('2025-01-01T00:00:00Z'), createFolders: false });
  }
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
  const verify = await JSZip.loadAsync(bytes, options);
  assert.deepEqual(await read(verify, '安装与升级图解.html'), guide);
  for (const file of Object.keys(helper.files)) {
    assert.deepEqual(await read(verify, file), file === plugin ? submitted : await read(helper, file));
  }
  const output = 'jianwei-' + version + '.zip';
  await createScanner().inspect(output, bytes);
  await fs.writeFile(path.join(dist, output), bytes);
  console.log(output, bytes.length, digest(bytes));
}

main().catch(error => { console.error(error.message.slice(0, 220)); process.exitCode = 1; });
