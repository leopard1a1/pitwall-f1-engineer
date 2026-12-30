import dgram from 'node:dgram';

export class UdpReceiver {
  constructor({ port = 20777, host = '0.0.0.0', onPacket, onError } = {}) {
    this.port = port;
    this.host = host;
    this.onPacket = onPacket;
    this.onError = onError;
    this.socket = null;
    this.stats = {
      packets: 0,
      bytes: 0,
      errors: 0,
      lastPacketAt: null,
      startedAt: null,
    };
  }

  start() {
    if (this.socket) return Promise.resolve({ host: this.host, port: this.port });
    return new Promise((resolve, reject) => {
      const socket = dgram.createSocket('udp4');
      this.socket = socket;
      let settled = false;
      const fail = (err) => {
        if (settled) {
          this.stats.errors += 1;
          this.onError?.(err);
          return;
        }
        settled = true;
        this.socket = null;
        try { socket.close(); } catch { /* already closed */ }
        this.onError?.(err);
        reject(err);
      };
      socket.once('error', fail);
      socket.on('message', (msg, rinfo) => {
        this.stats.packets += 1;
        this.stats.bytes += msg.length;
        this.stats.lastPacketAt = Date.now();
        try {
          this.onPacket?.(msg, rinfo);
        } catch (err) {
          this.stats.errors += 1;
          this.onError?.(err);
        }
      });
      socket.bind(this.port, this.host, () => {
        if (settled) return;
        settled = true;
        socket.removeListener('error', fail);
        socket.on('error', (err) => {
          this.stats.errors += 1;
          this.onError?.(err);
        });
        this.stats.startedAt = Date.now();
        this.stats.packets = 0;
        this.stats.bytes = 0;
        this.stats.lastPacketAt = null;
        this.stats.errors = 0;
        const address = socket.address();
        if (address?.port) this.port = address.port;
        resolve({ host: this.host, port: this.port });
      });
    });
  }

  stop() {
    if (!this.socket) return Promise.resolve();
    const socket = this.socket;
    this.socket = null;
    return new Promise((resolve) => {
      try {
        socket.close(() => resolve());
      } catch {
        resolve();
      }
    });
  }
}
