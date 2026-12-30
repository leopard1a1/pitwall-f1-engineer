import { exec } from 'node:child_process';
import os from 'node:os';
import { createPitwallServer } from './app.js';

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const idx = args.indexOf(name);
  if (idx >= 0 && args[idx + 1]) return args[idx + 1];
  const pref = `${name}=`;
  const found = args.find((a) => a.startsWith(pref));
  return found ? found.slice(pref.length) : fallback;
};

const PORT = Number(argValue('--port', process.env.PORT ?? 8710));
const HOST = argValue('--host', '127.0.0.1');
const UDP_PORT = Number(argValue('--udp-port', process.env.PITWALL_UDP_PORT ?? 20777));
const UDP_HOST = argValue('--udp-host', process.env.PITWALL_UDP_HOST ?? '0.0.0.0');
const OPEN = args.includes('--open');
const log = (...a) => console.log('[pitwall]', ...a);

if (!Number.isInteger(UDP_PORT) || UDP_PORT < 1 || UDP_PORT > 65535) {
  console.error(`UDP 端口无效：${UDP_PORT}。使用 --udp-port 20777 或在界面里设置。`);
  process.exit(1);
}
if (!/^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/.test(UDP_HOST)) {
  console.error(`UDP 绑定地址无效：${UDP_HOST}。例如 0.0.0.0 或 127.0.0.1。`);
  process.exit(1);
}

function lanIps() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const addr of list ?? []) {
      if (addr.family === 'IPv4' && !addr.internal) out.push(addr.address);
    }
  }
  return out;
}

const app = await createPitwallServer({ udpPort: UDP_PORT, udpHost: UDP_HOST });
const { server } = app;

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n端口 ${PORT} 已被占用。请关闭占用程序，或运行: node server/index.js --port 8711\n`);
  } else {
    console.error(err);
  }
  process.exitCode = 1;
});

server.listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}`;
  console.log(`\n  PITWALL · F1 工程师台`);
  console.log(`  ${url}`);
  console.log(`  UDP 监听地址: ${UDP_HOST}:${UDP_PORT} · 游戏格式 2023`);
  const lan = lanIps();
  if (lan.length) console.log(`  本机 LAN IP: ${lan.join(' / ')}（游戏在另一台设备时填这里）`);
  console.log(`  数据: ${app.data.tracks.tracks?.length ?? 0} 赛道 / ${app.data.cars.cars?.length ?? 0} 车队 / ${Object.keys(app.data.baselines.tracks ?? {}).length} 基准\n`);
  if (OPEN) {
    const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
    try {
      const child = exec(cmd, () => {});
      child.on('error', (err) => log(`无法自动打开浏览器（${err.message}），请手动打开 ${url}`));
    } catch (err) {
      log(`无法自动打开浏览器（${err.message}），请手动打开 ${url}`);
    }
  }
});

async function shutdown() {
  log('shutting down');
  app.sse.close();
  await app.telemetry.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
