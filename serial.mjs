export function deviceLine(bytes, profile) {
  const source = Buffer.from(bytes);
  const events = [];
  const transferred = new Map();
  let pos = 0;
  let accepted = 0;

  function next() {
    const count = Math.min(profile.chunk, profile.receiveWindow - (pos - accepted), source.length - pos);
    if (count <= 0) return null;
    const at = pos;
    pos += count;
    events.push({ send: [at, pos] });
    return { at, bytes: Buffer.from(source.subarray(at, pos)) };
  }

  function accept(nextPosition) {
    if (!Number.isInteger(nextPosition) || nextPosition < accepted || nextPosition > pos) {
      throw new Error('不能确认未收到的范围');
    }
    accepted = nextPosition;
    events.push({ accepted });
  }

  function reconnect() {
    pos = accepted;
    events.push({ reconnect: pos });
  }

  function transfer(at, block) {
    for (const [offset, byte] of block.entries()) {
      const index = offset + at;
      if (transferred.has(index) && transferred.get(index) !== byte) throw new Error('出站字节不一致');
      transferred.set(index, byte);
    }
    events.push({ transfer: [at, at + block.length] });
  }

  return { next, accept, reconnect, transfer, events, transferred };
}
