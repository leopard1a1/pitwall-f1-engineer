import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9224;
const BASE = 'http://127.0.0.1:8710';
const OUT = resolve(import.meta.dirname, '..', 'docs', 'screenshots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function target() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch {}
    await sleep(200);
  }
  throw new Error('no chrome target');
}

await mkdir(OUT, { recursive: true });
await fetch(`${BASE}/api/telemetry/mode`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ mode: 'off' }),
}).catch(() => {});
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${resolve(OUT, '..', '..', 'tmp', `shots-${Date.now()}`)}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu',
  '--hide-scrollbars', '--window-size=1440,900', 'about:blank',
], { stdio: 'ignore' });

try {
  const t = await target();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.error) p.rej(new Error(m.error.message)); else p.res(m.result);
      return;
    }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args?.map((a) => a.value ?? a.description).join(' '));
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const mid = ++id; pending.set(mid, { res, rej });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result?.value;
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(resolve(OUT, `${name}.png`), Buffer.from(r.data, 'base64'));
    console.log('shot', name);
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: BASE });
  await sleep(2400);
  await shot('overview');

  await evalJs(`document.querySelector('[data-nav="setup"]').click()`);
  await sleep(500);
  await evalJs(`[...document.querySelectorAll('[data-action="generate"]')].find(x => x.offsetParent !== null)?.click()`);
  await sleep(5200);
  await shot('setup');

  await evalJs(`document.querySelector('[data-nav="plan"]').click()`);
  await sleep(500);
  await evalJs(`[...document.querySelectorAll('[data-action="generate"]')].find(x => x.offsetParent !== null)?.click()`);
  await sleep(5200);
  await shot('plan');

  await evalJs(`document.querySelector('[data-nav="data"]').click()`);
  await sleep(500);
  await shot('data');

  await evalJs(`document.querySelector('[data-nav="live"]').click()`);
  await sleep(400);
  await evalJs(`document.querySelector('[data-live="demo"]').click()`);
  await sleep(4200);
  await shot('live');

  console.log('ERRORS:', errors.length ? errors.slice(0, 8) : 'none');
  ws.close();
} finally {
  chrome.kill();
}
