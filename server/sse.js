export class SseHub {
  constructor() {
    this.clients = new Set();
    this.heartbeat = setInterval(() => this.ping(), 15000);
    if (this.heartbeat.unref) this.heartbeat.unref();
  }

  add(res, initial = null) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 2000\n\n');
    if (initial) this.write(res, 'telemetry', initial);
    this.clients.add(res);
    res.on('close', () => this.clients.delete(res));
    res.on('error', () => this.clients.delete(res));
  }

  write(res, event, data) {
    if (res.writableEnded || res.destroyed) return;
    if (res.writableLength > 1_500_000) return;
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {
      this.clients.delete(res);
    }
  }

  broadcast(event, data) {
    for (const res of [...this.clients]) this.write(res, event, data);
  }

  snapshot(data) {
    this.broadcast('telemetry', data);
  }

  event(data) {
    this.broadcast('telemetry-event', data);
  }

  ping() {
    for (const res of [...this.clients]) {
      if (res.writableEnded || res.destroyed) {
        this.clients.delete(res);
        continue;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        this.clients.delete(res);
      }
    }
  }

  close() {
    clearInterval(this.heartbeat);
    for (const res of this.clients) {
      try { res.end(); } catch { /* ignore */ }
    }
    this.clients.clear();
  }
}
