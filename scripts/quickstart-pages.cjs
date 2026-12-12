const path = require('node:path');
const { randomBytes } = require('node:crypto');

// Only the host picks a session and builds CLI code. A browser can select an
// existing, short-lived choice but cannot supply a file, CLI option or script.
function createPageReader(executable, run) {
  let program;
  const choices = new Map();
  function invoke(exe, session, expression, timeout) {
    program ??= require('esbuild').buildSync({
      entryPoints: [path.join(__dirname, '../src/capture-active-page.ts')],
      bundle: true, format: 'iife', globalName: 'Jianwei', write: false, target: 'es2022',
    }).outputFiles[0].text;
    return run(exe, ['invoke', '--session', session, '--timeout', String(timeout), '--code-file', '-'],
      program + '\nreturn await Jianwei.' + expression + ';', timeout + 5000);
  }
  async function pages() {
    const exe = await executable();
    if (!exe) return [];
    const sessions = (await run(exe, ['session', 'list'])).filter(s => s.status === 'alive' && !s.headless);
    const results = await Promise.allSettled(sessions.map(s => invoke(exe, s.sessionId, 'identify()', 8000)));
    if (results.length && results.every(r => r.status === 'rejected')) throw Error('EDA CLI 未就绪');
    const now = Date.now();
    for (const [id, item] of choices) if (item.expires <= now) choices.delete(id);
    const available = [];
    results.forEach((result, i) => {
      if (result.status !== 'fulfilled' || !result.value?.projectId || !result.value.pageId) return;
      const {projectId, pageId, title, page} = result.value;
      const id = randomBytes(16).toString('hex');
      choices.set(id, {exe, session:sessions[i].sessionId, projectId, pageId, expires:now+120000});
      available.push({id, title, page});
    });
    return available;
  }
  async function capture(id) {
    const item = choices.get(id);
    choices.delete(id);
    if (!item || item.expires <= Date.now()) return null;
    const {exe, session, projectId, pageId} = item;
    const project = await invoke(exe, session, 'capture(' + JSON.stringify(projectId) + ',' + JSON.stringify(pageId) + ')', 45000);
    if (project?.id !== projectId || project.schematics?.[0]?.pages?.[0]?.id !== pageId) return null;
    return project;
  }
  return {pages, capture};
}
module.exports = {createPageReader};
