export function multiplexDevice(streams, receiveWindow, chunk) {
  const line = new Map(Object.entries(streams).map(([channel, bytes]) => [
    channel, { source: Buffer.from(bytes), sent: 0, confirmed: 0 },
  ]));
  const history = [];
  const archive = new Map();

  function channelRecord(channel) {
    if (!line.has(channel)) throw new Error('未知仪器流');
    return line.get(channel);
  }

  function next(channel) {
    const record = channelRecord(channel);
    const inFlight = [...line.values()].reduce((sum, row) => sum + row.sent - row.confirmed, 0);
    const end = record.sent + Math.min(receiveWindow - inFlight, chunk, record.source.length - record.sent);
    if (record.sent === record.source.length) return { status: 'end', channel };
    if (record.sent === end) return { status: 'blocked', channel };
    const output = { status: 'data', channel, start: record.sent, bytes: record.source.subarray(record.sent, end) };
    record.sent = end;
    history.push({ channel, start: output.start, end });
    return { ...output, bytes: Buffer.from(output.bytes) };
  }

  function confirm(channel, through) {
    const record = channelRecord(channel);
    if (!Number.isSafeInteger(through) || through < record.confirmed || through > record.sent) {
      throw new Error('确认超出已送达范围');
    }
    record.confirmed = through;
    history.push({ channel, confirmed: through });
  }

  function reconnect() {
    for (const [channel, record] of line) {
      record.sent = record.confirmed;
      history.push({ channel, reconnect: record.confirmed });
    }
  }

  function transfer(channel, start, buffer) {
    channelRecord(channel);
    for (const [index, byte] of buffer.entries()) {
      const key = JSON.stringify([channel, start + index]);
      if (archive.has(key) && archive.get(key) !== byte) throw new Error('转交字节不一致');
      archive.set(key, byte);
    }
    history.push({ channel, transfer: [start, start + buffer.length] });
  }

  return { next, confirm, reconnect, transfer, history, archive };
}
