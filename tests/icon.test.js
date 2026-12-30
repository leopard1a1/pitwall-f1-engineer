import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

test('PitWall icon has a multi-size Windows ICO', async () => {
  const buffer = await readFile(resolve(root, 'web', 'assets', 'pitwall.ico'));
  assert.equal(buffer.readUInt16LE(0), 0, 'reserved');
  assert.equal(buffer.readUInt16LE(2), 1, 'type=icon');
  const count = buffer.readUInt16LE(4);
  assert.equal(count, 7);
  const sizes = [];
  for (let i = 0; i < count; i++) {
    const offset = 6 + i * 16;
    const width = buffer[offset] === 0 ? 256 : buffer[offset];
    sizes.push(width);
  }
  assert.deepEqual(sizes, [16, 24, 32, 48, 64, 128, 256]);
});

test('PNG icon sizes and favicon links exist', async () => {
  for (const size of [16, 32, 48, 64, 128, 256]) {
    const png = await readFile(resolve(root, 'web', 'assets', `pitwall-${size}.png`));
    assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  }
  const html = await readFile(resolve(root, 'web', 'index.html'), 'utf8');
  assert.match(html, /\/web\/assets\/pitwall-32\.png/);
  assert.match(html, /\/web\/assets\/pitwall-16\.png/);
});

test('shortcut launcher targets the correct HTTP port', async () => {
  const start = await readFile(resolve(root, 'start.cmd'), 'utf8');
  assert.match(start, /node server\/index\.js --port 8710 --open/);
  assert.doesNotMatch(start, /--port 8711/);
});

test('shortcut helper files are present', async () => {
  for (const name of ['tools/make-icon.py', 'tools/make-shortcut.ps1', '创建快捷方式.cmd']) {
    const text = await readFile(resolve(root, name), 'utf8');
    assert.ok(text.length > 0, name);
  }
});
