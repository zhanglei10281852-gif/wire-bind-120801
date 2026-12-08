import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { returnBench } from './return-port.mjs';

test('回送口独立核对协商版次，按原输入保留实际字节', async () => {
  const frame = JSON.parse(await readFile(new URL('mux.json', import.meta.url), 'utf8'));
  const device = returnBench({ north: 3, south: 2 });
  const original = Buffer.from(frame.rings.north.hex, 'hex');
  assert.throws(() => device.connect('north', 2), /版次/);
  const north = device.connect('north', 3);
  assert.equal(north.write('inspect-a', original).length, original.length);
  north.write('inspect-a', original);
  assert.deepEqual(device.replay('inspect-a').bytes, original);
  assert.equal(device.history.length, 1);
  assert.throws(() => north.write('inspect-a', original.subarray(0, 3)), /已使用/);
});
