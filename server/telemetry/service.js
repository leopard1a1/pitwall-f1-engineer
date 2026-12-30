import { TelemetryState } from './state.js';
import { UdpReceiver } from './udp.js';
import { DemoSession } from './demo.js';
import { parsePacket, supportedFormats, PACKET_SIZES_2023 } from './parser.js';
import { roleForCompoundId, roleColor } from '../../shared/strategy/tyres.js';

export class TelemetryService {
  constructor({ tracks, tyres, sse, defaultPort = 20777, defaultHost = '0.0.0.0' } = {}) {
    this.tracks = tracks;
    this.tyres = tyres;
    this.sse = sse;
    this.defaultPort = defaultPort;
    this.defaultHost = defaultHost;
    this.state = new TelemetryState();
    this.udp = null;
    this.demo = null;
    this.mode = 'off';
    this.port = defaultPort;
    this.host = defaultHost;
    this.snapshotTimer = null;
    this.pending = false;
    this.stats = {
      packets: 0,
      parseErrors: 0,
      unsupported: 0,
      lastPacketAt: null,
      lastError: null,
      lastUnsupportedFormat: null,
      startedAt: null,
    };
  }

  status() {
    return {
      mode: this.mode,
      connected: this.mode !== 'off',
      port: this.port,
      host: this.host,
      supportedFormats: supportedFormats(),
      packetSizes: PACKET_SIZES_2023,
      stats: { ...this.stats },
      demo: this.demo ? {
        lap: this.demo.lap,
        totalLaps: this.demo.totalLaps,
        finished: this.demo.finished,
        lapMs: this.demo.lapMs,
        trackId: this.demo.track?.id,
      } : null,
      lastSnapshotAt: this.state.receivedAt || null,
    };
  }

  async setMode(mode, options = {}) {
    if (!['off', 'udp', 'demo'].includes(mode)) throw new Error(`未知模式: ${mode}`);
    await this.stop();
    if (mode === 'off') return this.status();
    if (mode === 'udp') {
      const port = Number(options.port ?? this.defaultPort);
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('UDP 端口无效');
      const host = String(options.host ?? this.defaultHost ?? '0.0.0.0');
      const ipv4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
      if (!ipv4.test(host) && host !== 'localhost') {
        throw new Error('UDP 绑定地址无效，请使用 0.0.0.0、127.0.0.1 或本机网卡 IP');
      }
      this.port = port;
      this.host = host;
      this.state.reset();
      const receiver = new UdpReceiver({
        port,
        host,
        onPacket: (msg) => this.handlePacket(msg),
        onError: (err) => {
          this.stats.lastError = err.message;
        },
      });
      try {
        await receiver.start();
      } catch (err) {
        this.stats.lastError = err.message;
        this.mode = 'off';
        const code = err.code ? `[${err.code}] ` : '';
        throw new Error(
          `${code}无法监听 UDP ${host}:${port}：${err.message}。请关闭占用端口的程序，或在游戏/服务端改端口。`
        );
      }
      this.udp = receiver;
      this.mode = 'udp';
      this.stats.startedAt = Date.now();
      this.stats.packets = 0;
      this.stats.bytes = 0;
      this.stats.lastPacketAt = null;
      this.stats.lastError = null;
      this.sendSnapshot(true);
      return this.status();
    }

    // Demo
    const trackId = options.trackId ?? 'bahrain';
    const track = this.tracks?.tracks?.find((t) => t.id === trackId) ?? this.tracks?.tracks?.[0];
    if (!track) throw new Error('演示模式缺少赛道数据');
    this.demo = new DemoSession({
      track,
      tyresData: this.tyres,
      intervalMs: Math.max(120, Number(options.intervalMs ?? 250)),
      lapMs: Math.max(900, Number(options.lapMs ?? 2800)),
      totalLaps: options.totalLaps,
      onSnapshot: (snap) => this.sse?.snapshot(snap),
      onEvent: (event) => this.sse?.event(event),
    });
    this.mode = 'demo';
    this.stats.startedAt = Date.now();
    this.demo.start();
    return this.status();
  }

  async stop() {
    if (this.udp) {
      await this.udp.stop();
      this.udp = null;
    }
    if (this.demo) {
      this.demo.stop();
      this.demo = null;
    }
    this.mode = 'off';
    clearTimeout(this.snapshotTimer);
    this.snapshotTimer = null;
  }

  reset() {
    this.state.reset();
    if (this.demo) {
      this.demo.reset();
      this.demo.start();
    }
    this.sendSnapshot(true);
  }

  handlePacket(msg) {
    this.stats.packets += 1;
    this.stats.lastPacketAt = Date.now();
    const parsed = parsePacket(msg);
    if (parsed?.error) {
      this.stats.parseErrors += 1;
      this.stats.lastError = parsed.error;
      return;
    }
    if (parsed?.unsupported) {
      this.stats.unsupported += 1;
      this.stats.lastUnsupportedFormat = parsed.header?.packetFormat ?? null;
      this.stats.lastError = parsed.message;
      return;
    }
    this.state.update(parsed, {
      onEvent: (event) => this.sse?.event(event),
    });
    this.sendSnapshot(false);
  }

  sendSnapshot(force = false) {
    if (this.mode === 'demo') {
      if (this.demo?.snapshot) this.sse?.snapshot(this.demo.snapshot);
      return;
    }
    if (this.mode !== 'udp') return;
    if (force) {
      this.sse?.snapshot(this.currentSnapshot());
      return;
    }
    this.pending = true;
    if (this.snapshotTimer) return;
    this.snapshotTimer = setTimeout(() => {
      this.snapshotTimer = null;
      if (!this.pending) return;
      this.pending = false;
      this.sse?.snapshot(this.currentSnapshot());
    }, 90);
    if (this.snapshotTimer.unref) this.snapshotTimer.unref();
  }

  currentSnapshot() {
    const snap = this.state.snapshot();
    const track = snap.session?.trackKey
      ? this.tracks?.tracks?.find((t) => t.id === snap.session.trackKey)
      : null;
    if (track) {
      snap.session.trackName = track.name;
      snap.session.circuit = track.circuit;
    }
    if (snap.tyres?.compound?.id) {
      const role = roleForCompoundId(track, this.tyres, snap.tyres.compound.id);
      if (role) {
        snap.tyres.weekendRole = role;
        snap.tyres.compound = { ...snap.tyres.compound, weekendRole: role, color: roleColor(role) };
      }
    }
    return {
      ...snap,
      source: 'udp',
      connected: this.mode === 'udp',
      telemetryStats: { ...this.stats },
    };
  }
}
