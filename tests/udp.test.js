import test from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { UdpReceiver } from '../server/telemetry/udp.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function boundSocket(host = '127.0.0.1', port = 0) {
  const socket = dgram.createSocket('udp4');
  await new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.bind(port, host, resolve);
  });
  return socket;
}

test('receiver binds a custom host and receives packets', async () => {
  const receiver = new UdpReceiver({ host: '0.0.0.0', port: 0 });
  const meta = await receiver.start();
  assert.equal(meta.host, '0.0.0.0');
  assert.ok(meta.port > 0);

  const client = dgram.createSocket('udp4');
  await new Promise((resolve, reject) => {
    client.send(Buffer.from('hello'), receiver.port, '127.0.0.1', (err) => (err ? reject(err) : resolve()));
  });
  await sleep(80);
  assert.equal(receiver.stats.packets, 1);
  assert.equal(receiver.stats.bytes, 5);
  await receiver.stop();
  client.close();
});

test('receiver closes its socket when the port is already in use', async () => {
  const blocker = await boundSocket('0.0.0.0');
  const port = blocker.address().port;
  const receiver = new UdpReceiver({ host: '0.0.0.0', port });
  await assert.rejects(() => receiver.start(), (err) => err.code === 'EADDRINUSE');
  assert.equal(receiver.socket, null);
  blocker.close();
});

test('receiver can rebind the same port after stop', async () => {
  const first = new UdpReceiver({ host: '0.0.0.0', port: 0 });
  const { port } = await first.start();
  await first.stop();

  const second = new UdpReceiver({ host: '0.0.0.0', port });
  const meta = await second.start();
  assert.equal(meta.port, port);
  await second.stop();
});
