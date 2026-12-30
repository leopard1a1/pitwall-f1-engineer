import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { createPitwallServer } from '../server/app.js';

let app;
let base;

async function freeUdpPort() {
  const socket = dgram.createSocket('udp4');
  await new Promise((resolve) => socket.bind(0, '127.0.0.1', resolve));
  const { port } = socket.address();
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

before(async () => {
  app = await createPitwallServer();
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  base = `http://127.0.0.1:${port}`;
});

after(async () => {
  await app?.telemetry.stop();
  app?.sse.close();
  await new Promise((resolve) => app?.server.close(resolve));
});

test('health and data endpoints', async () => {
  const health = await fetch(`${base}/api/health`).then((r) => r.json());
  assert.equal(health.ok, true);
  assert.equal(health.data.tracks, 23);
  assert.equal(health.data.cars, 10);
  assert.equal(health.data.baselines, 23);

  const data = await fetch(`${base}/api/data`).then((r) => r.json());
  assert.equal(data.tracks.length, 23);
  assert.equal(data.profiles.profiles[0].id, 'f1-23');
});

test('serves the app shell and blocks path traversal', async () => {
  const html = await fetch(`${base}/`).then((r) => r.text());
  assert.match(html, /PITWALL/);
  assert.match(html, /web\/js\/app\.js/);

  const traversal = await fetch(`${base}/web/%2e%2e/server/app.js`);
  assert.equal(traversal.status, 404);

  const js = await fetch(`${base}/web/js/app.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
});

test('demo mode starts, exposes status, and streams SSE', async () => {
  const start = await fetch(`${base}/api/telemetry/mode`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'demo', trackId: 'bahrain', lapMs: 900, intervalMs: 150 }),
  }).then((r) => r.json());
  assert.equal(start.ok, true);
  assert.equal(start.status.mode, 'demo');

  const status = await fetch(`${base}/api/telemetry/status`).then((r) => r.json());
  assert.equal(status.mode, 'demo');

  const controller = new AbortController();
  const response = await fetch(`${base}/api/telemetry/stream`, { signal: controller.signal });
  const reader = response.body.getReader();
  const { value } = await reader.read();
  const chunk = new TextDecoder().decode(value);
  assert.match(chunk, /event: telemetry/);
  assert.match(chunk, /"source":"demo"/);
  controller.abort();
  await reader.cancel().catch(() => {});

  const stop = await fetch(`${base}/api/telemetry/mode`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'off' }),
  }).then((r) => r.json());
  assert.equal(stop.ok, true);
  assert.equal(stop.status.mode, 'off');
});

test('demo mode can run a custom race distance', async () => {
  const start = await fetch(`${base}/api/telemetry/mode`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: 'demo', trackId: 'bahrain', lapMs: 900, intervalMs: 150, totalLaps: 5,
    }),
  }).then((r) => r.json());
  assert.equal(start.ok, true);
  const controller = new AbortController();
  const response = await fetch(`${base}/api/telemetry/stream`, { signal: controller.signal });
  const reader = response.body.getReader();
  const { value } = await reader.read();
  const chunk = new TextDecoder().decode(value);
  assert.match(chunk, /"totalLaps":5/);
  controller.abort();
  await reader.cancel().catch(() => {});
  await fetch(`${base}/api/telemetry/mode`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'off' }),
  });
});

test('invalid telemetry mode returns a structured error', async () => {
  const res = await fetch(`${base}/api/telemetry/mode`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'warp' }),
  });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.match(body.error, /未知模式/);
});

test('custom UDP port and host are accepted', async () => {
  const port = await freeUdpPort();
  const start = await fetch(`${base}/api/telemetry/mode`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'udp', port, host: '0.0.0.0' }),
  }).then((r) => r.json());
  assert.equal(start.ok, true);
  assert.equal(start.status.mode, 'udp');
  assert.equal(start.status.port, port);
  assert.equal(start.status.host, '0.0.0.0');
  await fetch(`${base}/api/telemetry/mode`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'off' }),
  });
});

test('invalid UDP port or host is rejected', async () => {
  for (const body of [
    { mode: 'udp', port: 0 },
    { mode: 'udp', port: 70000 },
    { mode: 'udp', port: 20777, host: '999.999.1.1' },
  ]) {
    const res = await fetch(`${base}/api/telemetry/mode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, 400);
    const payload = await res.json();
    assert.equal(payload.ok, false);
  }
});

test('diagnose endpoint reports bindability and LAN addresses', async () => {
  const res = await fetch(`${base}/api/telemetry/diagnose?port=20777&host=0.0.0.0`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.udp.port, 20777);
  assert.equal(body.udp.host, '0.0.0.0');
  assert.ok(typeof body.udp.bindable === 'boolean');
  assert.ok(Array.isArray(body.lanIps));
  assert.ok(Array.isArray(body.suggestions));
});
