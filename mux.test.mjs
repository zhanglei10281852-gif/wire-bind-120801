import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { multiplexDevice } from './mux.mjs';
import { transcriptPort } from './transcripts.mjs';

const frame = JSON.parse(await readFile(new URL('mux.json', import.meta.url), 'utf8'));
const payloads = Object.fromEntries(Object.entries(frame.rings).map(([k, v]) => [k, Buffer.from(v.hex, 'hex')]));

test('共享窗口、每个连接的确认和读到结尾为不同状态', () => {
  const device = multiplexDevice(payloads, frame.receiveWindow, frame.chunk);
  assert.equal(device.next('north').bytes.length, 5);
  assert.equal(device.next('south').bytes.length, 5);
  assert.equal(device.next('south').status, 'blocked');
  device.confirm('north', 5);
  const next = device.next('south');
  assert.equal(next.start, 5);
  device.reconnect();
  assert.equal(device.next('south').start, 0);
  assert.equal(device.next('north').start, 5);
});

test('业务字段校验可以在较长厂商尾段到达之前完成取件', () => {
  for (const input of Object.values(payloads)) {
    const total = (bytes) => bytes.reduce((sum, value) => sum + value, 0) % 256;
    assert.equal(total(input.subarray(0, 5)), input[5]);
    const extensionEnd = 7 + input[6];
    assert.equal(total(input.subarray(7, extensionEnd)), input[extensionEnd]);
  }
});

test('原始取证前段可以暂交，但未通过尾部证据时不能发布', () => {
  const archive = transcriptPort({ parkedBytes: 9 });
  const { receiver, maintainer } = archive;
  const prefix = payloads.north.subarray(2, 5);
  const tail = payloads.north.subarray(7, 13);
  receiver.put('north/1', 'prefix', prefix);
  assert.throws(() => receiver.complete('north/1', true), /未成套/);
  assert.throws(() => maintainer.readPublished('north/1'), /已发布/);
  receiver.put('north/1', 'vendor', tail);
  assert.throws(() => receiver.put('south/1', 'prefix', payloads.south.subarray(2, 5)), /额度/);
  assert.deepEqual(receiver.complete('north/1', true), { id: 'north/1', state: 'published' });
  assert.deepEqual(maintainer.readPublished('north/1'), { prefix, vendor: tail });
  receiver.put('south/1', 'prefix', payloads.south.subarray(2, 5));
  assert.deepEqual(receiver.complete('south/1', false), { id: 'south/1', state: 'discarded' });
  assert.throws(() => maintainer.readPublished('south/1'), /已发布/);
});

test('同一个续读事件下，先暂交或保留前段改变确认位置和归档占用', () => {
  function recover(park) {
    const device = multiplexDevice(payloads, frame.receiveWindow, frame.chunk);
    const archive = transcriptPort({ parkedBytes: 9 });
    const head = device.next('north');
    const rest = device.next('north');
    assert.equal(device.next('south').status, 'blocked');
    const prefix = head.bytes.subarray(2, 5);
    let held;
    if (park) {
      archive.receiver.put('north/1', 'prefix', prefix);
      device.confirm('north', 10);
      held = rest.bytes.subarray(2, 5);
    } else {
      device.confirm('north', 6);
      held = prefix;
    }
    device.reconnect();
    const replay = device.next('north');
    assert.equal(held.length, 3);
    return { start: replay.start, published: archive.history.some(({ state }) => state === 'published'),
      parked: archive.history.at(-1)?.inUse ?? 0 };
  }
  assert.deepEqual(recover(true), { start: 10, parked: 3, published: false });
  assert.deepEqual(recover(false), { start: 6, parked: 0, published: false });
});
