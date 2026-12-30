// End-to-end check: synthetic F1 23 packets -> UDP listener -> parser -> SSE.
import dgram from 'node:dgram';

const BASE = 'http://127.0.0.1:8710';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class W {
  constructor(size) { this.b = Buffer.alloc(size); this.o = 0; }
  u8(v) { this.b.writeUInt8(v & 255, this.o); this.o += 1; }
  i8(v) { this.b.writeInt8(v, this.o); this.o += 1; }
  u16(v) { this.b.writeUInt16LE(v, this.o); this.o += 2; }
  i16(v) { this.b.writeInt16LE(v, this.o); this.o += 2; }
  u32(v) { this.b.writeUInt32LE(v, this.o); this.o += 4; }
  u64(v) { this.b.writeBigUInt64LE(BigInt(v), this.o); this.o += 8; }
  f32(v) { this.b.writeFloatLE(v, this.o); this.o += 4; }
  bytes(s) { this.b.write(s, this.o, 'latin1'); this.o += s.length; }
  skip(n) { this.o += n; }
  header(id) {
    this.u16(2023); this.u8(23); this.u8(1); this.u8(0); this.u8(1); this.u8(id);
    this.u64(1); this.f32(1); this.u32(1); this.u32(1); this.u8(0); this.u8(255);
  }
}

function session() {
  const w = new W(644); w.header(1); const b = w.b;
  b.writeUInt8(3, 29); b.writeUInt8(31, 30); b.writeUInt8(27, 31);
  b.writeUInt8(57, 32); b.writeUInt16LE(5412, 33); b.writeUInt8(10, 35);
  b.writeUInt8(3, 36); b.writeUInt16LE(1800, 38); b.writeUInt16LE(3600, 40);
  return b;
}
function setup() {
  const w = new W(1107); w.header(5);
  for (let i = 0; i < 22; i++) {
    if (i === 0) {
      w.u8(40); w.u8(36); w.u8(55); w.u8(52);
      w.f32(-2.5); w.f32(-1); w.f32(0); w.f32(0.1);
      w.u8(39); w.u8(8); w.u8(5); w.u8(1); w.u8(33); w.u8(39); w.u8(100); w.u8(55);
      w.f32(20.1); w.f32(20.2); w.f32(22.3); w.f32(22.4); w.u8(0); w.f32(70.5);
    } else w.skip(49);
  }
  return w.b;
}
function lap() {
  const w = new W(1131); w.header(2);
  for (let i = 0; i < 22; i++) {
    if (i === 0) {
      w.u32(96000); w.u32(30000); w.u16(32000); w.u8(0); w.u16(33000); w.u8(0);
      w.u16(4200); w.u16(8000); w.f32(1200); w.f32(5000); w.f32(0);
      w.u8(3); w.u8(15); w.u8(0); w.u8(1); w.u8(0); w.u8(0); w.u8(0); w.u8(0);
      w.u8(0); w.u8(0); w.u8(0); w.u8(3); w.u8(4); w.u8(2); w.u8(0); w.u16(0); w.u16(2300); w.u8(0);
    } else w.skip(50);
  }
  w.u8(255); w.u8(255);
  return w.b;
}

const post = (mode) => fetch(`${BASE}/api/telemetry/mode`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ mode, port: 20777 }),
});
await post('off');
const start = await post('udp').then((r) => r.json());
if (!start.ok) throw new Error(start.error);

const socket = dgram.createSocket('udp4');
for (const packet of [session(), setup(), lap()]) {
  await new Promise((resolve, reject) => socket.send(packet, 20777, '127.0.0.1', (err) => err ? reject(err) : resolve()));
}
await sleep(350);

const controller = new AbortController();
const response = await fetch(`${BASE}/api/telemetry/stream`, { signal: controller.signal });
const reader = response.body.getReader();
const { value } = await reader.read();
const text = new TextDecoder().decode(value);
controller.abort();
await reader.cancel().catch(() => {});
const dataLine = text.split('\n').find((line) => line.startsWith('data: '));
const snapshot = JSON.parse(dataLine.slice(6));
console.log({
  track: snapshot.session?.trackKey,
  totalLaps: snapshot.session?.totalLaps,
  lap: snapshot.player?.lap,
  position: snapshot.player?.position,
  frontWing: snapshot.setup?.frontWing,
  rearWing: snapshot.setup?.rearWing,
  compound: snapshot.tyres?.compound?.id,
});
await post('off');
socket.close();
