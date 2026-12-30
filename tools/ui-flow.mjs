import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9223;
const BASE = 'http://127.0.0.1:8710';
const OUT = resolve(import.meta.dirname, '..', 'tmp', 'ui');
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

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${resolve(OUT, 'profile-flow')}`, '--no-first-run',
  '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--window-size=1440,900', 'about:blank',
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
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: BASE });
  await sleep(2200);

  // Setup generate
  await evalJs(`document.querySelector('[data-nav="setup"]').click()`);
  await sleep(500);
  const clickGenerate = `(() => { const b = [...document.querySelectorAll('[data-action="generate"]')].find(x => x.offsetParent !== null); b?.click(); return !!b; })()`;
  console.log('setup generate clicked:', await evalJs(clickGenerate));
  await sleep(1200);
  console.log('setup text:', (await evalJs('document.querySelector("#view").innerText')).slice(0, 320).replace(/\n/g, ' | '));
  await shot('setup-generated');

  // Plan generate
  await evalJs(`document.querySelector('[data-nav="plan"]').click()`);
  await sleep(500);
  console.log('plan generate clicked:', await evalJs(clickGenerate));
  await sleep(1600);
  console.log('plan text:', (await evalJs('document.querySelector("#view").innerText')).slice(0, 500).replace(/\n/g, ' | '));
  console.log('active plan:', await evalJs(`(() => { const a = window.__pitwall?.state.activePlan; return a ? { label: a.label, totalTime: a.totalTime, pitLaps: a.pitLaps, stints: a.stints?.map(s => ({role:s.role,start:s.startLap,end:s.endLap,age:s.startAge})) } : null; })()`));
  await shot('plan-generated');

  // Live demo
  await evalJs(`document.querySelector('[data-nav="live"]').click()`);
  await sleep(400);
  await evalJs(`document.querySelector('[data-live="demo"]').click()`);
  await sleep(3500);
  console.log('live text:', (await evalJs('document.querySelector("#view").innerText')).slice(0, 500).replace(/\n/g, ' | '));
  console.log('alerts:', await evalJs(`window.__pitwall?.state.live.replan?.alerts ?? null`));
  console.log('alert text:', await evalJs(`document.querySelector('#alerts-container')?.innerText ?? ''`));
  console.log('live state:', await evalJs(`(() => { const s = window.__pitwall?.state; return { active: s?.activePlan ? { label: s.activePlan.label, stints: s.activePlan.stints?.map(x => ({role:x.role,start:x.startLap,end:x.endLap,age:x.startAge})) } : null, replan: s?.live?.replan ? { label: s.live.replan.best?.label, time: s.live.replan.best?.totalTime, actions: s.live.replan.actions?.map(a => [a.label, a.totalTime]) } : null, state: s?.live?.replan?.state, snapshotLap: s?.live?.snapshot?.player?.lap, total: s?.live?.snapshot?.session?.totalLaps }; })()`));
  await shot('live-demo');
  console.log('ERRORS:', errors.length ? errors.slice(0, 10) : 'none');
  ws.close();
} finally {
  chrome.kill();
}
