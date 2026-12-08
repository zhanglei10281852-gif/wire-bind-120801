export function transcriptPort({ parkedBytes }) {
  const notes = new Map();
  let inUse = 0;
  const history = [];

  function put(id, part, bytes) {
    if (part !== 'prefix' && part !== 'vendor') throw new Error('不认识的取证分段');
    const entry = notes.get(id) ?? { parts: new Map(), state: 'pending' };
    if (entry.state !== 'pending') throw new Error('取证包已结案');
    const previous = entry.parts.get(part);
    if (previous) {
      if (!Buffer.from(bytes).equals(previous)) throw new Error('重复分段的字节不同');
      return;
    }
    if (part === 'vendor' && !entry.parts.has('prefix')) throw new Error('缺前段取证件');
    if (inUse + bytes.length > parkedBytes) throw new Error('归档暂存额度不足');
    const contents = Buffer.from(bytes);
    entry.parts.set(part, contents);
    notes.set(id, entry);
    inUse += contents.length;
    history.push({ id, part, bytes: contents.length, inUse });
  }

  function complete(id, validated) {
    const entry = notes.get(id);
    if (!entry || entry.state !== 'pending') throw new Error('没有待核的取证包');
    if (validated && (!entry.parts.has('prefix') || !entry.parts.has('vendor'))) {
      throw new Error('取证包尚未成套');
    }
    for (const bytes of entry.parts.values()) inUse -= bytes.length;
    entry.state = validated ? 'published' : 'discarded';
    if (!validated) entry.parts.clear();
    history.push({ id, state: entry.state, inUse });
    return { id, state: entry.state };
  }

  function readPublished(id) {
    const entry = notes.get(id);
    if (entry?.state !== 'published') throw new Error('检修端没有可访问的已发布取证包');
    return Object.fromEntries([...entry.parts].map(([part, bytes]) => [part, Buffer.from(bytes)]));
  }

  return {
    receiver: { put, complete },
    maintainer: { readPublished },
    history,
  };
}
