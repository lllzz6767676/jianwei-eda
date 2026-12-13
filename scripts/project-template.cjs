const esbuild = require('esbuild');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

async function template() {
  const [html, theme, css, questions, assembly, license, bundle] = await Promise.all([
    fs.readFile(path.join(root, 'project/index.html'), 'utf8'),
    fs.readFile(path.join(root, 'iframe/theme.css'), 'utf8'),
    fs.readFile(path.join(root, 'project/project.css'), 'utf8'),
    fs.readFile(path.join(root, 'iframe/questions.css'), 'utf8'),
    fs.readFile(path.join(root, 'iframe/assembly.css'), 'utf8'),
    fs.readFile(path.join(root, 'LICENSE'), 'utf8'),
    esbuild.build({ absWorkingDir: root, entryPoints: ['src/project-view.ts'], bundle: true, platform: 'browser',
      target: 'es2022', format: 'iife', minify: true, write: false }),
  ]);
  const js = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  return html.replace('/*PROJECT_STYLE*/', () => [theme, css, questions, assembly].join('\n')).replace('/*PROJECT_SCRIPT*/', () => js)
    .replace('PROJECT_LICENSE_TEXT', () => license.replace(/&/g, '&amp;').replace(/</g, '&lt;'));
}
module.exports = { template };
