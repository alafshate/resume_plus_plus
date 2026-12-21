// Starts the built application with a temporary workspace and drives its window
// through WebView2's DevTools protocol. Needs no packages beyond Node.js.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer().on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
export async function until(check, what, timeout = 5000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(50);
  }
}

export async function startApp(executable, folder = mkdtempSync(path.join(tmpdir(), 'resumepp-test-'))) {
  const port = await freePort();
  const child = spawn(executable, [], {
    stdio: 'ignore',
    env: {
      ...process.env,
      RESUMEPP_DATA_DIR: path.join(folder, 'data'),
      WEBVIEW2_USER_DATA_FOLDER: path.join(folder, 'webview'),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  let exited = false;
  child.on('exit', () => (exited = true));
  const target = await until(
    async () => {
      if (exited) throw new Error('The application exited. Close any running copy of resume++ and try again.');
      try {
        const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
        return pages.find((p) => p.type === 'page' && /tauri\.localhost/.test(p.url));
      } catch {
        return null;
      }
    },
    'the application window',
    30000,
  );

  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let sequence = 0;
  const pending = new Map();
  const listeners = new Map();
  const problems = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    } else listeners.get(message.method)?.(message.params);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      pending.set(++sequence, { resolve, reject });
      socket.send(JSON.stringify({ id: sequence, method, params }));
    });
  listeners.set('Runtime.exceptionThrown', ({ exceptionDetails: e }) => problems.push(e.exception?.description ?? e.text));
  listeners.set('Runtime.consoleAPICalled', ({ type, args }) => {
    if (type === 'error') problems.push(args.map((a) => a.value ?? a.description).join(' '));
  });
  listeners.set('Log.entryAdded', ({ entry }) => {
    if (entry.level === 'error') problems.push(`${entry.text} ${entry.url ?? ''}`);
  });
  await Promise.all([send('Runtime.enable'), send('Log.enable'), send('Page.enable'), send('DOM.enable')]);

  const evaluate = async (expression) => {
    const { result, exceptionDetails: e } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (e) throw new Error(e.exception?.description ?? e.text);
    return result.value;
  };
  await until(() => evaluate(`!!document.querySelector('.app-shell')`), 'the workspace to open');
  await evaluate(`window.testing = {
    // Visible controls by accessible name, inside the open dialog if there is one.
    find(name, selector = 'button,input,textarea,select,summary') {
      const root = document.querySelector('.modal') ?? document;
      const nameOf = (e) => (e.getAttribute('aria-label') ?? (e.labels?.[0] ?? e).innerText).trim().replace(/\\s+/g, ' ');
      const all = [...root.querySelectorAll(selector)].filter((e) => e.getClientRects().length);
      return all.find((e) => nameOf(e) === name) ?? all.find((e) => nameOf(e).startsWith(name));
    },
    fill(element, value) {
      const type = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement : element instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
      Object.getOwnPropertyDescriptor(type.prototype, 'value').set.call(element, value);
      element.dispatchEvent(new Event(type === HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    },
  }`);
  const find = (name) => until(() => evaluate(`!!testing.find(${JSON.stringify(name)})`), `"${name}"`);
  const app = {
    folder,
    problems,
    send,
    evaluate,
    on: (event, listener) => listeners.set(event, listener),
    async click(name) {
      await find(name);
      await until(() => evaluate(`!testing.find(${JSON.stringify(name)}).disabled`), `"${name}" to be enabled`);
      await evaluate(`testing.find(${JSON.stringify(name)}).click()`);
      await sleep(40);
    },
    async fill(name, value) {
      await find(name);
      await evaluate(`testing.fill(testing.find(${JSON.stringify(name)}, 'input,textarea,select'), ${JSON.stringify(value)})`);
    },
    text: (selector = 'main') => evaluate(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? ''`),
    see: (text, selector) =>
      until(async () => (await app.text(selector ?? 'body')).includes(text), `the text "${text}"`),
    async screenshot(file) {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(file, Buffer.from(data, 'base64'));
    },
    /** Presses, moves, and releases the mouse, as a person dragging would. */
    async drag(from, to) {
      const center = (selector) =>
        evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      const [start, end] = [await center(from), await center(to)];
      await send('Input.setInterceptDrags', { enabled: true });
      const started = new Promise((resolve) => listeners.set('Input.dragIntercepted', resolve));
      const mouse = (type, point) => send('Input.dispatchMouseEvent', { type, ...point, button: 'left', buttons: 1, clickCount: 1 });
      await mouse('mousePressed', start);
      for (const step of [4, 10]) await mouse('mouseMoved', { x: start.x + step, y: start.y + step });
      const { data } = await Promise.race([started, sleep(3000).then(() => { throw new Error('The drag did not start'); })]);
      for (const type of ['dragEnter', 'dragOver', 'drop']) await send('Input.dispatchDragEvent', { type, ...end, data });
      await mouse('mouseReleased', end);
      await send('Input.setInterceptDrags', { enabled: false });
      await sleep(80);
    },
    /** Answers the next native "Save as" dialog with a path. */
    async answerSaveDialog(file) {
      await send('Fetch.enable', { patterns: [{ urlPattern: '*ipc.localhost/plugin*dialog*save*' }] });
      app.on('Fetch.requestPaused', async ({ requestId, request }) => {
        if (request.method === 'OPTIONS') return send('Fetch.continueRequest', { requestId });
        await send('Fetch.fulfillRequest', {
          requestId,
          responseCode: 200,
          responseHeaders: [
            { name: 'Content-Type', value: 'application/json' },
            { name: 'Tauri-Response', value: 'ok' },
            { name: 'Access-Control-Allow-Origin', value: '*' },
            { name: 'Access-Control-Expose-Headers', value: '*' },
          ],
          body: Buffer.from(JSON.stringify(file)).toString('base64'),
        });
        await send('Fetch.disable');
      });
    },
    async chooseFiles(files) {
      const { root } = await send('DOM.getDocument');
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' });
      await send('DOM.setFileInputFiles', { nodeId, files });
    },
    /** Sends the same message as the title bar's close button. */
    async close() {
      if (exited) return;
      execFileSync('powershell', ['-NoProfile', '-Command', `[void](Get-Process -Id ${child.pid}).CloseMainWindow()`]);
      await until(() => exited, 'the application to close');
      socket.close();
    },
    kill: () => child.kill(),
    /** WebView2's helper processes release their files shortly after closing. */
    async cleanUp() {
      await until(() => {
        try {
          rmSync(folder, { recursive: true, force: true });
          return true;
        } catch {
          return false;
        }
      }, 'the temporary folder to be released').catch((e) => console.warn(`${e.message}: ${folder}`));
    },
  };
  return app;
}
