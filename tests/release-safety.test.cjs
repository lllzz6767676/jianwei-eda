const { test } = require('node:test');
const assert = require('node:assert/strict');
const JSZip = require('jszip');
const { createScanner } = require('../scripts/release-safety.cjs');

test('发布检查会解开嵌套扩展，且不会把疑似密钥或文件名放入错误信息', async () => {
  const fake = 'pk-' + 'F'.repeat(42);
  const inner = await new JSZip().file('iframe/panel.js', fake).generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const outer = await new JSZip().file('extension.eext', inner).generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const scanner = createScanner({});
  for (const [name, data] of [['kit.zip', outer], [fake + '.txt', ''], ['page.txt', Buffer.from(fake, 'utf16le')]]) {
    await assert.rejects(scanner.inspect(name, data), err => /密钥/.test(err.message) && !err.message.includes(fake));
  }
});

test('已知本机凭据的常见编码、私有配置和损坏的扩展都阻止打包', async () => {
  const fake = 'fixture-local-credential';
  const scanner = createScanner({ READER_API_KEY: fake });
  for (const data of [fake, Buffer.from(fake, 'utf16le'), Buffer.from(fake).toString('hex'), Buffer.from(fake).toString('base64')])
    await assert.rejects(scanner.inspect('data.txt', data), /密钥/);
  for (const name of ['build/local-model.json', 'src/.env', 'src/.env.local', 'secret.dpapi', 'test.key'])
    await assert.rejects(scanner.inspect(name, '{}'), /私密配置/);
  await assert.rejects(scanner.inspect('broken.eext', 'no archive'), /压缩包/);
  const proof = await new JSZip().file('project/问题记录/仅本机/截图.png', 'fixture').generateAsync({ type: 'nodebuffer' });
  await assert.rejects(scanner.inspect('kit.zip', proof), /仅供本机/);
  await assert.rejects(scanner.inspect('问题记录\\仅本机\\记录.md', 'fixture'), /仅供本机/);
  await scanner.inspect('问题记录/README.md', '匿名反馈');
  await scanner.inspect('guide.md', '填写自己的 API 密钥');
});
