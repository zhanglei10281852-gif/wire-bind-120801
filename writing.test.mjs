import test from 'node:test';
import assert from 'node:assert/strict';
import { writeLink } from './writing.mjs';

test('换版不能替换已提交字节，继续用的句柄必须带新版握手', () => {
  const port = writeLink({ versions: { repair: 4, keep: 3 }, maxWindow: 5 });
  assert.equal(port.write('repair', 4, 0, Buffer.of(4, 19, 32, 9, 0)), 5);
  assert.equal(port.write('keep', 3, 0, Buffer.of(3, 21)), 2);
  assert.throws(() => port.write('repair', 4, 5, Buffer.of(32)), /容量/);
  port.switchFirmware('repair', 5);
  port.nextWindow('repair');
  assert.throws(() => port.write('repair', 4, 5, Buffer.of(32)), /旧握手/);
  assert.throws(() => port.write('repair', 5, 0, Buffer.of(5)), /提交游标/);
  assert.equal(port.checkpoint('repair').accepted, 5);
  assert.equal(port.checkpoint('keep').accepted, 2);
  assert.deepEqual(port.checkpoint('repair').previous, Buffer.of(4, 19, 32, 9, 0));
});

test('检修只收到真实分段校验状态，部分历史字节需另用授权取证', () => {
  const port = writeLink({
    versions: { repair: 4 },
    maxWindow: 8,
    evidenceReads: 1,
    receiptRanges: { repair: [[1, 3], [3, 5], [5, 8]] },
  });
  port.write('repair', 4, 0, Buffer.of(4, 19, 32, 9, 0, 60, 255, 255));
  const reader = port.evidenceReader('repair');
  assert.equal(reader.checkpoint, undefined);
  const condensed = reader.checkout([[1, 3], [3, 5], [5, 8]]);
  assert.equal(condensed.accepted, 8);
  assert.equal(condensed.ranges[0].sum + condensed.ranges[1].sum, 60);
  assert.equal(condensed.ranges[1].digest.length, 64);
  assert.equal(condensed.previous, undefined);
  assert.throws(() => reader.checkout([[2, 3]]), /没有签发/);
  port.permit('repair', [[6, 8]]);
  assert.throws(() => reader.inspect(5, 7), /不允许/);
  assert.deepEqual(reader.inspect(6, 8).bytes, Buffer.of(255, 255));
  assert.throws(() => reader.inspect(6, 8), /额度/);
});
