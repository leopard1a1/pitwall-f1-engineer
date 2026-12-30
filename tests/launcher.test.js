import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));

test('launcher sources and build scripts exist', async () => {
  const files = [
    'launcher/PitWallLauncher.cs',
    'launcher/AssemblyInfo.cs',
    'launcher/app.manifest',
    'launcher/Node-LICENSE.txt',
    'tools/build-launcher.cmd',
    'tools/build-portable.ps1',
    'tools/build-portable.cmd',
  ];
  for (const name of files) {
    await access(resolve(root, name));
  }
  const source = await readFile(resolve(root, 'launcher/PitWallLauncher.cs'), 'utf8');
  assert.match(source, /--smoke-test/);
  assert.match(source, /--no-browser/);
  assert.match(source, /--no-ui/);
  assert.match(source, /NodeLocator/);
  assert.match(source, /NotifyIcon/);
  assert.match(source, /GetCurrentIntegrityRid/);
  assert.match(source, /TakeOverRestrictedInstances/);
  assert.match(source, /Second instance in restricted mode/);
  assert.match(source, /受限模式/);
  const manifest = await readFile(resolve(root, 'launcher/app.manifest'), 'utf8');
  assert.match(manifest, /requestedExecutionLevel level="asInvoker"/);
});

test('shortcut helper prefers PitWall.exe', async () => {
  const script = await readFile(resolve(root, 'tools/make-shortcut.ps1'), 'utf8');
  assert.match(script, /PitWall\.exe/);
  assert.match(script, /IconLocation/);
});

test('built launcher and portable package are complete when present', async (t) => {
  let exe;
  try {
    exe = await readFile(resolve(root, 'PitWall.exe'));
  } catch {
    t.skip('PitWall.exe has not been built yet (run tools/build-launcher.cmd)');
    return;
  }
  assert.deepEqual([...exe.subarray(0, 2)], [0x4d, 0x5a], 'PE MZ header');
  assert.ok(exe.length > 50000, 'launcher should be a real EXE');

  let zip;
  try {
    zip = await readFile(resolve(root, 'dist', `PitWall-${pkg.version}-portable.zip`));
  } catch {
    t.skip('portable zip has not been built yet (run tools/build-portable.cmd)');
    return;
  }
  assert.deepEqual([...zip.subarray(0, 2)], [0x50, 0x4b], 'portable zip should be a real archive');
  assert.ok(zip.length > 10 * 1024 * 1024, 'portable zip should include the Node runtime');
});
