const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');

const browserExe = process.env.READER_BROWSER || path.join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe');
const profilePrefix = 'schematic-share-edge-';

async function until(operation, description, timeout = 4500) {
  let last;
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { const result = await operation(); if (result) return result; } catch (error) { last = error; }
    await delay(35);
  }
  throw Error('Timed out waiting for ' + description, { cause: last });
}

async function startBrowser() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), profilePrefix));
  const edge = spawn(browserExe, ['--headless=new', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--remote-debugging-port=0', '--window-size=1440,1050',
    '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore', windowsHide: true });
  const errors = [];
  const loading = [];
  let socket;
  const close = async () => {
    if (socket?.readyState === WebSocket.OPEN) {
      const closed = new Promise(resolve => socket.addEventListener('close', resolve, {once:true}));
      socket.send(JSON.stringify({id:-1, method:'Browser.close'}));
      await Promise.race([closed, delay(1500, undefined, {ref:false})]);
    }
    socket?.close();
    if (edge.exitCode === null) edge.kill();
    const absolute = path.resolve(profile);
    if (path.dirname(absolute) === path.resolve(os.tmpdir()) && path.basename(absolute).startsWith(profilePrefix)) {
      await fs.rm(absolute, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 }).catch(() => {});
    }
  };
  try {
    let launchError;
    edge.once('error', error => { launchError = error; });
    const port = await until(async () => launchError || (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0], 'browser', 10000);
    if (launchError) throw launchError;
    const endpoint = 'http://127.0.0.1:' + port;
    const info = await (await fetch(endpoint + '/json/version')).json();
    const pages = await (await fetch(endpoint + '/json/list')).json();
    socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
    const pending = new Map();
    let sequence = 0;
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (pending.has(message.id)) {
        const task = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) task.reject(Error(message.error.message));
        else task.resolve(message.result);
      } else if (message.method === 'Runtime.exceptionThrown') {
        errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
      } else if (message.method === 'Network.requestWillBeSent') {
        loading.push(message.params.request.url);
      }
    });
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    const cdp = async (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (fn, ...args) => {
      const expression = '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')';
      const { result, exceptionDetails } = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      assert(!exceptionDetails, exceptionDetails?.exception?.description || exceptionDetails?.text);
      return result.value;
    };
    return { info, cdp, evaluate, errors, loading, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function enterOffline(evaluate) {
  const initial=await evaluate(()=>{
    const dialog=document.querySelector('dialog.reader-start[open]');
    if (!dialog) return false;
    const modes=[...dialog.querySelector('select[name=scope]').options].map(o=>o.value);
    dialog.querySelector('[name=offline]').click();
    return modes;
  });
  assert.deepEqual(initial,['selected','board'],'启动时可以选整图、逐项或离线');
}
module.exports = { startBrowser, until, enterOffline };
