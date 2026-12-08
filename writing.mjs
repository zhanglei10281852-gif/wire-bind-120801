import { createHash } from 'node:crypto';

export function writeLink({ versions, maxWindow, evidenceReads = 0, receiptRanges = {} }) {
  const channels = new Map(Object.entries(versions).map(([channel, firmware]) => [
    channel, { firmware, accepted: Buffer.alloc(0), remaining: maxWindow },
  ]));
  const events = [];
  const permits = new Map();

  function use(id) {
    const channel = channels.get(id);
    if (!channel) throw new Error('目标通道没有握手资料');
    return channel;
  }

  function write(id, firmware, start, bytes) {
    const channel = use(id);
    if (firmware !== channel.firmware) throw new Error('旧握手版不能继续发件');
    if (start !== channel.accepted.length) throw new Error('必须从目标设备的实际提交游标开始');
    const data = Buffer.from(bytes);
    if (!data.length || data.length > channel.remaining) throw new Error('本次回送窗口容量不足');
    channel.accepted = Buffer.concat([channel.accepted, data]);
    channel.remaining -= data.length;
    events.push({ id, firmware, from: start, to: channel.accepted.length });
    return channel.accepted.length;
  }

  function switchFirmware(id, firmware) {
    const channel = use(id);
    channel.firmware = firmware;
    events.push({ id, firmware, retained: channel.accepted.length });
  }

  function nextWindow(id) {
    use(id).remaining = maxWindow;
  }

  function checkpoint(id) {
    const channel = use(id);
    return { firmware: channel.firmware, accepted: channel.accepted.length,
      previous: Buffer.from(channel.accepted), remaining: channel.remaining };
  }

  function sealRange(id, from, to) {
    const channel = use(id);
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0
        || to > channel.accepted.length || from >= to) throw new Error('范围超出真实确认');
    const bytes = channel.accepted.subarray(from, to);
    const digest = createHash('sha256').update(bytes).digest('hex');
    return { id, firmware: channel.firmware, from, to, count: bytes.length,
      sum: bytes.reduce((value, n) => (value + n) % 256, 0), digest };
  }

  function permit(id, ranges) {
    use(id);
    permits.set(id, { ranges, remaining: evidenceReads });
  }

  function inspect(id, from, to) {
    const legal = permits.get(id);
    if (!legal?.ranges.some(([lo, hi]) => lo <= from && to <= hi)) throw new Error('不允许取回该批原始字节');
    if (legal.remaining <= 0) throw new Error('取证读取额度用尽');
    const proof = sealRange(id, from, to);
    legal.remaining--;
    return { proof, bytes: Buffer.from(use(id).accepted.subarray(from, to)) };
  }

  function checkout(id, requestedRanges) {
    const meta = checkpoint(id);
    const options = receiptRanges[id] ?? [];
    if (requestedRanges.some(([from, to]) => !options.some(([lo, hi]) => lo === from && hi === to))) {
      throw new Error('设备没有签发这个区间的已有收据');
    }
    return { firmware: meta.firmware, accepted: meta.accepted, remaining: meta.remaining,
      ranges: requestedRanges.map(([from, to]) => sealRange(id, from, to)) };
  }

  function evidenceReader(id) {
    use(id);
    return {
      checkout: (ranges) => checkout(id, ranges),
      inspect: (from, to) => inspect(id, from, to),
    };
  }

  return { write, switchFirmware, nextWindow, checkpoint, permit, evidenceReader, events };
}
