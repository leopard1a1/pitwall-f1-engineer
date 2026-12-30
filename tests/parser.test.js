import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePacket } from '../server/telemetry/parser.js';

class Writer {
  constructor(size) {
    this.buf = Buffer.alloc(size);
    this.o = 0;
  }
  u8(v) { this.buf.writeUInt8(v & 0xff, this.o); this.o += 1; }
  i8(v) { this.buf.writeInt8(v, this.o); this.o += 1; }
  u16(v) { this.buf.writeUInt16LE(v, this.o); this.o += 2; }
  i16(v) { this.buf.writeInt16LE(v, this.o); this.o += 2; }
  u32(v) { this.buf.writeUInt32LE(v, this.o); this.o += 4; }
  i32(v) { this.buf.writeInt32LE(v, this.o); this.o += 4; }
  u64(v) { this.buf.writeBigUInt64LE(BigInt(v), this.o); this.o += 8; }
  f32(v) { this.buf.writeFloatLE(v, this.o); this.o += 4; }
  bytes(s) { this.buf.write(s, this.o, 'latin1'); this.o += s.length; }
  skip(n) { this.o += n; }
  header(packetId, { format = 2023, player = 0, frame = 1 } = {}) {
    this.u16(format);
    this.u8(23);
    this.u8(1);
    this.u8(0);
    this.u8(1);           // packet version
    this.u8(packetId);
    this.u64(123456789);
    this.f32(12.5);
    this.u32(frame);
    this.u32(frame);
    this.u8(player);
    this.u8(255);
  }
}

const setU8 = (buf, off, v) => buf.writeUInt8(v & 0xff, off);
const setU16 = (buf, off, v) => buf.writeUInt16LE(v, off);
const setU32 = (buf, off, v) => buf.writeUInt32LE(v, off);

function setupPacket() {
  const w = new Writer(1107);
  w.header(5);
  for (let i = 0; i < 22; i++) {
    if (i === 0) {
      w.u8(40); w.u8(36); w.u8(55); w.u8(52);
      w.f32(-2.5); w.f32(-1.0); w.f32(0.0); w.f32(0.10);
      w.u8(39); w.u8(8); w.u8(5); w.u8(1);
      w.u8(33); w.u8(39); w.u8(100); w.u8(55);
      w.f32(20.1); w.f32(20.2); w.f32(22.3); w.f32(22.4);
      w.u8(0); w.f32(70.5);
    } else w.skip(49);
  }
  return w.buf;
}

function telemetryPacket() {
  const w = new Writer(1352);
  w.header(6);
  for (let i = 0; i < 22; i++) {
    if (i === 0) {
      w.u16(287); w.f32(0.85); w.f32(-0.2); w.f32(0.1);
      w.u8(0); w.i8(7); w.u16(11500); w.u8(1); w.u8(90); w.u16(0b101);
      [700, 710, 720, 730].forEach((v) => w.u16(v));
      [90, 91, 92, 93].forEach((v) => w.u8(v));
      [100, 101, 102, 103].forEach((v) => w.u8(v));
      w.u16(105);
      [22.1, 22.2, 22.3, 22.4].forEach((v) => w.f32(v));
      [0, 1, 2, 3].forEach((v) => w.u8(v));
    } else w.skip(60);
  }
  w.skip(3);
  return w.buf;
}

function statusPacket() {
  const w = new Writer(1239);
  w.header(7);
  for (let i = 0; i < 22; i++) {
    if (i === 0) {
      w.u8(1); w.u8(0); w.u8(1); w.u8(55); w.u8(0);
      w.f32(70.5); w.f32(110); w.f32(38);
      w.u16(12000); w.u16(4000);
      w.u8(8); w.u8(1); w.u16(300);
      w.u8(18); w.u8(17); w.u8(12); w.i8(1);
      w.f32(780000); w.f32(120000); w.f32(2_000_000);
      w.u8(2); w.f32(1000); w.f32(800); w.f32(900); w.u8(0);
    } else w.skip(55);
  }
  return w.buf;
}

function damagePacket() {
  const w = new Writer(953);
  w.header(10);
  for (let i = 0; i < 22; i++) {
    if (i === 0) {
      [10, 20, 30, 40].forEach((v) => w.f32(v));
      [1, 2, 3, 4].forEach((v) => w.u8(v));
      [5, 6, 7, 8].forEach((v) => w.u8(v));
      for (let j = 0; j < 18; j++) w.u8(j);
    } else w.skip(42);
  }
  return w.buf;
}

function lapPacket() {
  const w = new Writer(1131);
  w.header(2);
  for (let i = 0; i < 22; i++) {
    if (i === 0) {
      w.u32(96000); w.u32(30000);
      w.u16(32000); w.u8(0); w.u16(33000); w.u8(0);
      w.u16(4200); w.u16(8000);
      w.f32(1200); w.f32(5000); w.f32(0);
      w.u8(3); w.u8(15); w.u8(0); w.u8(1); w.u8(0); w.u8(0);
      w.u8(0); w.u8(0); w.u8(0); w.u8(0); w.u8(0);
      w.u8(3); w.u8(4); w.u8(2); w.u8(0); w.u16(0); w.u16(2300); w.u8(0);
    } else w.skip(50);
  }
  w.u8(255); w.u8(255);
  return w.buf;
}

function sessionPacket() {
  const w = new Writer(644);
  w.header(1);
  const buf = w.buf;
  setU8(buf, 29, 3);       // weather
  setU8(buf, 30, 31);      // track temp
  setU8(buf, 31, 27);      // air temp
  setU8(buf, 32, 57);      // total laps
  setU16(buf, 33, 5412);   // track length
  setU8(buf, 35, 10);      // race
  setU8(buf, 36, 3);       // Bahrain
  setU8(buf, 42, 80);      // pit speed
  setU8(buf, 45, 255);     // spectator
  setU16(buf, 38, 1800);   // time left
  setU16(buf, 40, 3600);   // duration
  setU8(buf, 605, 90);     // AI difficulty
  setU32(buf, 606, 1);
  setU32(buf, 610, 2);
  setU32(buf, 614, 3);
  setU32(buf, 632, 720);
  return buf;
}

function participantsPacket() {
  const w = new Writer(1306);
  w.header(4);
  w.u8(20);
  for (let i = 0; i < 22; i++) {
    w.u8(0); w.u8(i); w.u8(255); w.u8(i === 0 ? 2 : 1);
    w.u8(0); w.u8(i + 1); w.u8(1);
    const name = i === 0 ? 'Test Driver' : `AI ${i}`;
    w.bytes(name.padEnd(48, '\0'));
    w.u8(1); w.u8(0); w.u8(1);
  }
  return w.buf;
}

function eventPacket() {
  const w = new Writer(45);
  w.header(3);
  w.bytes('FTLP');
  w.u8(0); w.f32(88.123);
  return w.buf;
}

test('parses car setup for the player car', () => {
  const parsed = parsePacket(setupPacket());
  assert.equal(parsed.packet, 'carSetups');
  assert.equal(parsed.header.packetFormat, 2023);
  assert.equal(parsed.data.frontWing, 40);
  assert.equal(parsed.data.rearWing, 36);
  assert.equal(parsed.data.diffOn, 55);
  assert.equal(parsed.data.frontCamber, -2.5);
  assert.equal(parsed.data.rearRide, 39);
  assert.equal(parsed.data.brakeBias, 55);
  assert.equal(parsed.data.fuelLoad, 70.5);
});

test('parses telemetry, status, damage, lap and session packets', () => {
  const telemetry = parsePacket(telemetryPacket());
  assert.equal(telemetry.data.speed, 287);
  assert.equal(telemetry.data.gear, 7);
  assert.equal(telemetry.data.tyresSurfaceTemperature[0], 90);

  const status = parsePacket(statusPacket());
  assert.equal(status.data.fuelInTank, 70.5);
  assert.equal(status.data.tyresAgeLaps, 12);
  assert.equal(status.data.compound.id, 'C3');
  assert.equal(status.data.compound.role, 'medium');
  assert.ok(status.data.ersPercent > 49);

  const damage = parsePacket(damagePacket());
  assert.deepEqual(damage.data.tyresWear, [10, 20, 30, 40]);
  assert.equal(damage.data.engineDamage, 9);

  const lap = parsePacket(lapPacket());
  assert.equal(lap.data.currentLapNum, 15);
  assert.equal(lap.data.position, 3);
  assert.equal(lap.data.lastLapMs, 96000);
  assert.equal(lap.data.deltaToCarInFrontMs, 4200);

  const session = parsePacket(sessionPacket());
  assert.equal(session.data.trackId, 3);
  assert.equal(session.data.trackKey, 'bahrain');
  assert.equal(session.data.totalLaps, 57);
  assert.equal(session.data.sessionTypeKey, 'race');
});

test('parses participants and event packets', () => {
  const participants = parsePacket(participantsPacket());
  assert.equal(participants.data.participants[0].name, 'Test Driver');
  assert.equal(participants.data.participants[0].teamKey, 'redbull');

  const event = parsePacket(eventPacket());
  assert.equal(event.data.code, 'FTLP');
  assert.equal(event.data.details.vehicleIdx, 0);
  assert.ok(Math.abs(event.data.details.lapTime - 88.123) < 1e-4);
});

test('truncated, random and unsupported packets never throw', () => {
  assert.ok(parsePacket(Buffer.alloc(3)).error);
  assert.doesNotThrow(() => parsePacket(Buffer.alloc(64, 7)));
  const w = new Writer(64);
  w.header(1, { format: 2025 });
  const unsupported = parsePacket(w.buf);
  assert.equal(unsupported.unsupported, true);
  assert.match(unsupported.message, /2023/);
});
