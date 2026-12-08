export function returnBench(versions) {
  const receipts = new Map();
  const history = [];

  function connect(channel, firmware) {
    if (versions[channel] !== firmware) throw new Error('回送口的固件版次不符');
    return {
      write(id, bytes) {
        const body = Buffer.from(bytes);
        if (body[0] !== firmware) throw new Error('回送首字节与握手不符');
        const record = receipts.get(id);
        if (record) {
          if (record.channel !== channel || !record.body.equals(body)) throw new Error('回送编号已使用');
          return { id, length: record.body.length };
        }
        receipts.set(id, { channel, body });
        history.push({ id, channel, length: body.length });
        return { id, length: body.length };
      },
    };
  }

  function replay(id) {
    const record = receipts.get(id);
    return record && { channel: record.channel, bytes: Buffer.from(record.body) };
  }

  return { connect, replay, history };
}
