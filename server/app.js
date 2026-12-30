import http from 'node:http';
import os from 'node:os';
import dgram from 'node:dgram';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { SseHub } from './sse.js';
import { TelemetryService } from './telemetry/service.js';
import { serveStatic } from './static.js';

const execAsync = promisify(exec);

async function loadJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

export function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export async function readBody(req, limit = 64 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('请求体过大');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('JSON 格式错误');
  }
}

function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const addr of list ?? []) {
      if (addr.family === 'IPv4' && !addr.internal) {
        out.push({ name, address: addr.address, netmask: addr.netmask });
      }
    }
  }
  return out;
}

function probeUdp(host, port) {
  return new Promise((resolveProbe) => {
    const socket = dgram.createSocket('udp4');
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      try { socket.close(); } catch { /* ignore */ }
      resolveProbe(result);
    };
    socket.once('error', (err) => done({ ok: false, code: err.code ?? 'ERROR', message: err.message }));
    socket.bind(Number(port), host, () => done({ ok: true, code: null, message: null }));
  });
}

async function findPortOwner(port) {
  if (process.platform !== 'win32') return null;
  try {
    const { stdout } = await execAsync('netstat -ano -p UDP', { timeout: 1800, windowsHide: true });
    const lines = stdout.split(/\r?\n/).filter((line) => line.includes(`:${port}`));
    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      const pid = Number(parts[parts.length - 1]);
      if (!Number.isInteger(pid) || pid <= 0) continue;
      let name = null;
      try {
        const { stdout: task } = await execAsync(`tasklist /FI "PID eq ${pid}" /FO CSV /NH`, {
          timeout: 1200, windowsHide: true,
        });
        const match = task.match(/^"([^"]+)"/m);
        name = match?.[1] ?? null;
      } catch { /* task list may be unavailable */ }
      return { pid, name };
    }
  } catch { /* netstat may be blocked */ }
  return null;
}

async function findGameProcesses() {
  if (process.platform !== 'win32') return [];
  try {
    const { stdout } = await execAsync('tasklist /FO CSV /NH', { timeout: 1800, windowsHide: true });
    const out = [];
    for (const line of stdout.split(/\r?\n/)) {
      const match = line.match(/^"([^"]+)","(\d+)"/);
      if (!match) continue;
      if (/^F1[ _-]?\d{2}/i.test(match[1]) || /^f1/i.test(match[1])) {
        out.push({ name: match[1], pid: Number(match[2]) });
      }
    }
    return out;
  } catch {
    return [];
  }
}

export async function createPitwallServer({
  root = resolve(import.meta.dirname, '..'),
  udpPort = Number(process.env.PITWALL_UDP_PORT ?? 20777),
  udpHost = process.env.PITWALL_UDP_HOST ?? '0.0.0.0',
} = {}) {
  const [tracks, tyres, cars, profiles, baselines] = await Promise.all([
    loadJson(resolve(root, 'data', 'tracks.json')),
    loadJson(resolve(root, 'data', 'tyres.json')),
    loadJson(resolve(root, 'data', 'cars.json')),
    loadJson(resolve(root, 'data', 'game-profiles.json')),
    loadJson(resolve(root, 'data', 'baselines.json')),
  ]);

  const sse = new SseHub();
  const telemetry = new TelemetryService({
    tracks, tyres, sse, defaultPort: udpPort, defaultHost: udpHost,
  });

  async function handle(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

    if (url.pathname === '/api/health') {
      return json(res, 200, {
        ok: true,
        app: 'PitWall',
        version: '1.0.0',
        node: process.version,
        uptime: Math.round(process.uptime()),
        data: {
          tracks: tracks.tracks?.length ?? 0,
          cars: cars.cars?.length ?? 0,
          profiles: profiles.profiles?.length ?? 0,
          baselines: Object.keys(baselines.tracks ?? {}).length,
        },
        telemetry: telemetry.status(),
      });
    }

    if (url.pathname === '/api/telemetry/status' && req.method === 'GET') {
      return json(res, 200, { ...telemetry.status(), lanIps: lanAddresses() });
    }

    if (url.pathname === '/api/telemetry/diagnose' && req.method === 'GET') {
      const host = url.searchParams.get('host') || telemetry.host || '0.0.0.0';
      const port = Number(url.searchParams.get('port') || telemetry.port || 20777);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        return json(res, 400, { ok: false, error: 'UDP 端口无效' });
      }
      const selfListening = telemetry.mode === 'udp' && Number(telemetry.port) === port
        && (telemetry.host === host || telemetry.host === '0.0.0.0' || host === '0.0.0.0');
      const [bind, owner, games] = selfListening
        ? [{ ok: true, code: null, message: null }, null, await findGameProcesses()]
        : await Promise.all([probeUdp(host, port), findPortOwner(port), findGameProcesses()]);
      const suggestions = [];
      if (selfListening) {
        suggestions.push(`应用正在监听 ${telemetry.host}:${port}；若游戏已开启 UDP，请确认端口一致并进入赛道。`);
      } else if (!bind.ok && bind.code === 'EADDRINUSE') {
        suggestions.push(owner
          ? `端口 ${port} 被 ${owner.name ?? '进程'}（PID ${owner.pid}）占用；关闭它或换端口。`
          : `端口 ${port} 已被占用；关闭占用程序或在设置里换端口。`);
      } else if (!bind.ok) {
        suggestions.push(`无法绑定 ${host}:${port}：${bind.message ?? bind.code}`);
      }
      if (!games.length) {
        suggestions.push('本机没有检测到 F1 进程；如果游戏在另一台电脑/主机，请把游戏 UDP IP 填成本机 LAN IP，并用 0.0.0.0 绑定。');
      }
      const lan = lanAddresses();
      if (!lan.length) suggestions.push('没有检测到局域网 IPv4 地址。');
      suggestions.push('游戏内 UDP 设置需与本应用监听端口完全一致，且只在赛道/练习/排位中发送。');
      return json(res, 200, {
        ok: true,
        udp: { host, port, bindable: bind.ok, code: bind.code, message: bind.message, self: selfListening },
        portOwner: owner,
        gameProcesses: games,
        lanIps: lan,
        status: telemetry.status(),
        suggestions,
      });
    }

    if (url.pathname === '/api/telemetry/mode' && req.method === 'POST') {
      try {
        const body = await readBody(req);
        const status = await telemetry.setMode(body.mode ?? 'off', body);
        return json(res, 200, { ok: true, status });
      } catch (err) {
        return json(res, 400, { ok: false, error: err.message, status: telemetry.status() });
      }
    }

    if (url.pathname === '/api/telemetry/reset' && req.method === 'POST') {
      telemetry.reset();
      return json(res, 200, { ok: true, status: telemetry.status() });
    }

    if (url.pathname === '/api/telemetry/stream' && req.method === 'GET') {
      const initial = telemetry.mode === 'demo'
        ? telemetry.demo?.snapshot
        : telemetry.mode === 'udp'
          ? telemetry.currentSnapshot()
          : { source: 'off', connected: false, ts: Date.now(), message: '遥测未启动' };
      sse.add(res, initial);
      return true;
    }

    if (url.pathname === '/api/data' && req.method === 'GET') {
      return json(res, 200, {
        tracks: tracks.tracks,
        cars: cars.cars,
        tyres,
        profiles,
        baselines,
      });
    }

    return serveStatic(req, res);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      console.error('[pitwall] request error', err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      } else {
        res.end();
      }
    });
  });

  return { server, telemetry, sse, data: { tracks, tyres, cars, profiles, baselines }, handle };
}
