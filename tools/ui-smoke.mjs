import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9222;
const BASE = 'http://127.0.0.1:8710';
const OUT = resolve(import.meta.dirname, '..', 'tmp', 'ui');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDebugger() {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      if (res.ok) {
        const targets = await res.json();
        const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page;
      }
    } catch { /* retry */ }
    await sleep(200);
  }
  throw new Error('Chrome DevTools not available');
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const chrome = spawn(CHROME, [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${resolve(OUT, 'profile')}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--hide-scrollbars',
    '--window-size=1440,900',
    'about:blank',
  ], { stdio: 'ignore' });

  try {
    const info = await waitForDebugger();
    const ws = new WebSocket(info.webSocketDebuggerUrl);
    await new Promise((resolveOpen, reject) => {
      ws.onopen = resolveOpen;
      ws.onerror = reject;
    });
    let id = 0;
    const pending = new Map();
    const errors = [];
    const logs = [];
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve: res, reject: rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        errors.push(msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text ?? 'exception');
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        errors.push(msg.params.args?.map((a) => a.value ?? a.description).join(' '));
      }
      if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        errors.push(`${msg.params.entry.source}: ${msg.params.entry.text}`);
      }
      if (msg.method === 'Runtime.consoleAPICalled') {
        logs.push(msg.params.type);
      }
    };
    const send = (method, params = {}) => new Promise((res, rej) => {
      const msgId = ++id;
      pending.set(msgId, { resolve: res, reject: rej });
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });
    const evaluate = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'evaluate failed');
      return r.result?.value;
    };

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: BASE });
    await sleep(2600);

    const overviewText = await evaluate('document.querySelector("#view")?.innerText ?? ""');
    console.log('OVERVIEW:', overviewText.slice(0, 260).replace(/\n/g, ' | '));
    const screenshot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(resolve(OUT, 'overview.png'), Buffer.from(screenshot.data, 'base64'));

    for (const [nav, wait] of [['setup', 500], ['track', 400], ['plan', 400], ['live', 800], ['data', 400]]) {
      await evaluate(`document.querySelector('[data-nav="${nav}"]')?.click()`);
      await sleep(wait);
      const text = await evaluate('document.querySelector("#view")?.innerText ?? ""');
      console.log(`\n${nav.toUpperCase()}:`, text.slice(0, 220).replace(/\n/g, ' | '));
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(resolve(OUT, `${nav}.png`), Buffer.from(shot.data, 'base64'));
    }

    console.log('\nERRORS:', errors.length ? errors.slice(0, 12) : 'none');
    ws.close();
  } finally {
    chrome.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
