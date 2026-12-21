// Tiny headless-Chrome driver over the DevTools protocol. No dependencies (Node 22+ has fetch and WebSocket).
// Used by tools/shot.mjs and tools/capture.mjs.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ width = 1920, height = 1080, scale = 1, args = [] } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'isle-chrome-'));
  const port = 9300 + Math.floor(Math.random() * 600);
  const proc = spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${dir}`,
      `--window-size=${width},${height}`,
      '--hide-scrollbars',
      '--mute-audio',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--autoplay-policy=no-user-gesture-required',
      '--ignore-gpu-blocklist',
      '--enable-gpu',
      '--use-angle=metal',
      ...args,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'ignore'] },
  );
  let ok = false;
  for (let i = 0; i < 150 && !ok; i++) {
    try {
      await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      ok = true;
    } catch {
      await sleep(100);
    }
  }
  if (!ok) {
    proc.kill('SIGKILL');
    throw new Error('Chrome did not start');
  }
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = list.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  let id = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) rej(new Error(m.error.message));
      else res(m.result);
    } else if (m.method) for (const l of listeners) l(m);
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const i = ++id;
      pending.set(i, { res, rej });
      ws.send(JSON.stringify({ id: i, method, params }));
    });

  const logs = [];
  listeners.add((m) => {
    if (m.method === 'Runtime.consoleAPICalled') {
      const text = m.params.args.map((a) => (a.value !== undefined ? String(a.value) : a.description || a.type)).join(' ');
      logs.push(`[${m.params.type}] ${text}`);
    } else if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      logs.push(`[exception] ${d.exception?.description || d.text}`);
    } else if (m.method === 'Log.entryAdded') {
      logs.push(`[${m.params.entry.level}] ${m.params.entry.text} ${m.params.entry.url || ''}`);
    }
  });
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });

  // timeouts are cleared when the race ends, so a finished run exits at once (an open 120 s timer kept node alive)
  const evaluate = async (expression, timeoutMs = 120000) => {
    let timer;
    const r = await Promise.race([
      send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }),
      new Promise((_, rej) => {
        timer = setTimeout(() => rej(new Error(`evaluate timed out after ${timeoutMs} ms`)), timeoutMs);
      }),
    ]).finally(() => clearTimeout(timer));
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const goto = async (url, waitMs = 0) => {
    const loaded = new Promise((res) => {
      const f = (m) => {
        if (m.method === 'Page.loadEventFired') {
          listeners.delete(f);
          res();
        }
      };
      listeners.add(f);
    });
    await send('Page.navigate', { url });
    let timer;
    await Promise.race([loaded, new Promise((r) => (timer = setTimeout(r, 30000)))]);
    clearTimeout(timer);
    if (waitMs) await sleep(waitMs);
  };
  const screenshot = async () => (await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })).data;
  const close = async () => {
    try {
      ws.close();
    } catch {}
    proc.kill('SIGKILL');
    await sleep(250);
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {}
  };
  return { send, evaluate, goto, screenshot, close, logs, sleep };
}
