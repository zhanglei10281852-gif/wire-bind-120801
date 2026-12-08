import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { deviceLine } from './serial.mjs';

test('超出未确认窗口停止送达，断线从承诺位置恢复', async () => {
  const fixtures = JSON.parse(await readFile(new URL('frames.json', import.meta.url), 'utf8'));
  const source = Buffer.from(fixtures.hex, 'hex');
  const line = deviceLine(source, fixtures.profile);
  const first = line.next();
  const second = line.next();
  assert.equal(line.next(), null);
  assert.equal(second.at, 4);
  assert.throws(() => line.accept(9), /未收到/);
  line.transfer(0, first.bytes);
  line.accept(4);
  line.reconnect();
  assert.deepEqual(line.next(), second);
});

test('首帧校验值在初始许可窗口之后，归档扩展需要不同回收顺序', async () => {
  const { profile, hex } = JSON.parse(await readFile(new URL('frames.json', import.meta.url), 'utf8'));
  const source = Buffer.from(hex, 'hex');
  const line = deviceLine(source, profile);
  assert.equal(source.subarray(2, 10).reduce((sum, n) => sum + n, 0) % 256, source[10]);
  assert.equal(source.subarray(13, 17).reduce((sum, n) => sum + n, 0) % 256, source[17]);
  assert.deepEqual(line.next().bytes, source.subarray(0, 4));
  assert.deepEqual(line.next().bytes, source.subarray(4, 8));
  assert.equal(line.next(), null);
  line.transfer(2, source.subarray(2, 8));
  line.accept(4);
  line.reconnect();
  assert.deepEqual(line.next().bytes, source.subarray(4, 8));
  assert.deepEqual(line.next().bytes, source.subarray(8, 12));
  assert.equal(line.transferred.size, 6);
});
