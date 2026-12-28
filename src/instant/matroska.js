'use strict';

// EBML sizes can be eight bytes. Read only complete children, never scan payloads
// for track markers. Segment is the only unbounded element in a prefix.
function variableInt(bytes, offset, identifier) {
  const first = bytes[offset];
  if (!first) throw new Error('Invalid VINT');
  const width = Math.clz32(first) - 23;
  if (offset + width > bytes.length || (identifier && width > 4)) throw new RangeError('Short VINT');
  let value = identifier ? first : first & (255 >> width);
  for (let i = 1; i < width; i++) value = value * 256 + bytes[offset + i];
  return [value, offset + width];
}

function* elements(bytes) {
  let pos = 0;
  while (pos < bytes.length) {
    const [id, sizePos] = variableInt(bytes, pos, true);
    const [size, start] = variableInt(bytes, sizePos, false);
    const end = start + size;
    if (end > bytes.length && id !== 0x18538067) throw new RangeError('Incomplete element');
    yield [id, bytes.subarray(start, end)];
    pos = end;
  }
}

function uint(bytes) {
  if (!bytes || bytes.length > 6) return 0;
  let result = 0;
  for (const byte of bytes) result = result * 256 + byte;
  return result;
}

function matroska(bytes) {
  const decoder = new TextDecoder('utf-8');
  const text = b => b && b.length <= 1024 ? decoder.decode(b).replace(/\0+$/, '').trim() : '';
  let ebml = false;
  for (const [id, payload] of elements(bytes)) {
    if (id === 0x1a45dfa3) {
      const header = new Map(elements(payload));
      ebml = text(header.get(0x4282)) === 'matroska';
    }
    if (!ebml || id !== 0x18538067) continue;
    for (const [section, content] of elements(payload)) {
      if (section !== 0x1654ae6b) continue;
      const tracks = [];
      for (const [tag, entry] of elements(content)) {
        if (tag !== 0xae) continue;
        const fields = new Map(elements(entry));
        if (fields.has(0xb9) && !uint(fields.get(0xb9))) continue;
        // Exclude commentary, audio description and text descriptions.
        if ([0x55af, 0x55ac, 0x55ad].some(id => uint(fields.get(id)))) continue;
        const type = uint(fields.get(0x83));
        const codec = text(fields.get(0x86));
        if (type === 1 && codec.startsWith('V_') && fields.has(0xe0)) {
          const video = new Map(elements(fields.get(0xe0)));
          tracks.push({kind: 'video', width: uint(video.get(0xb0)), height: uint(video.get(0xba))});
        } else if ((type === 2 && codec.startsWith('A_')) || (type === 17 && codec.startsWith('S_'))) {
          tracks.push({
            kind: type === 2 ? 'audio' : 'sub',
            language: text(fields.get(0x22b59d)) || text(fields.get(0x22b59c)),
            name: text(fields.get(0x536e)), forced: !!uint(fields.get(0x55aa)),
          });
        }
      }
      return tracks;
    }
  }
  return [];
}
