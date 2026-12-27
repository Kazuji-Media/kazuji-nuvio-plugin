'use strict';

// ISO BMFF. Follow declared box offsets, including 64-bit mdat sizes.
// Never search video payloads for the four characters "moov".
function mp4Box(bytes, start, limit) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let size = view.getUint32(start);
  const type = String.fromCharCode(...bytes.subarray(start + 4, start + 8));
  let header = 8;
  if (size === 1) {
    size = view.getUint32(start + 8) * 4294967296 + view.getUint32(start + 12);
    header = 16;
  } else if (!size) size = limit - start;
  const end = start + size;
  if (type.length !== 4 || size < header || !Number.isSafeInteger(end) || end > limit) {
    throw new Error('Invalid MP4 box');
  }
  return {type, content: start + header, end};
}

function* mp4Children(bytes, start = 0) {
  while (start < bytes.length) {
    const {type, content, end} = mp4Box(bytes, start, bytes.length);
    yield [type, bytes.subarray(content, end)];
    start = end;
  }
}

function mp4Track(bytes) {
  const text = data => data && data.length <= 1024 ?
    new TextDecoder('utf-8').decode(data).replace(/\0+$/, '').trim() : '';
  const fields = new Map(mp4Children(bytes));
  const media = new Map(mp4Children(fields.get('mdia')));
  const info = new Map(mp4Children(media.get('minf')));
  const table = new Map(mp4Children(info.get('stbl')));
  const description = table.get('stsd');
  const handler = media.get('hdlr');
  const kind = text(handler.subarray(8, 12));
  if (!description || uint(description.subarray(4, 8)) !== 1) return null;
  const entries = [...mp4Children(description, 8)];
  if (entries.length !== 1) return null;
  const [[codec, sample]] = entries;
  if (kind === 'vide') {
    if (!/^(avc1|avc3|hvc1|hev1|dvhe|dvh1|av01|vp09|mp4v)$/.test(codec) || sample.length < 78) return null;
    return {kind:'video', width:uint(sample.subarray(24,26)), height:uint(sample.subarray(26,28))};
  }
  const audio = kind === 'soun' && /^(mp4a|ac-3|ec-3|alac|Opus|fLaC|ac-4)$/.test(codec) && sample.length >= 28;
  const sub = /^(sbtl|subt|text)$/.test(kind) && /^(tx3g|wvtt|stpp)$/.test(codec) && sample.length >= 12;
  if (!audio && !sub) return null;
  const header = media.get('mdhd');
  const pos = header[0] === 1 ? 32 : 20;
  if (header[0] > 1 || header.length < pos + 4) return null;
  const lang = uint(header.subarray(pos, pos + 2));
  const packed = String.fromCharCode(...[10, 5, 0].map(shift => 96 + ((lang >> shift) & 31)));
  const language = media.has('elng') ? text(media.get('elng').subarray(4)) : packed;
  const user = fields.has('udta') ? new Map(mp4Children(fields.get('udta'))) : new Map();
  const name = [text(handler.subarray(24)), text(user.get('name'))].join(' ');
  const forced = codec === 'tx3g' && !!(sample[8] & 0xc0);
  return {kind: audio ? 'audio' : 'sub', language, name, forced};
}

async function mp4Tracks(head, size, read) {
  let start = 0;
  let bytes = head;
  let extra = false;
  let offset = 0;
  while (start < size) {
    if (start - offset + 16 > bytes.length) {
      if (extra || start + 8 > size) return [];
      bytes = await read(start, Math.min(size, start + maxRead - head.length) - 1);
      if (!bytes) return [];
      offset = start;
      extra = true;
    }
    const box = mp4Box(bytes, start - offset, size - offset);
    if (start === 0 && box.type !== 'ftyp') return [];
    if (box.type === 'moov') {
      if (box.end > bytes.length) {
        if (extra || box.end > maxRead) return [];
        const part = await read(head.length, box.end - 1);
        if (!part) return [];
        bytes = new Uint8Array(box.end);
        bytes.set(head);
        bytes.set(part, head.length);
      }
      const tracks = [];
      for (const [type, track] of mp4Children(bytes.subarray(box.content, box.end))) {
        if (type === 'trak') tracks.push(mp4Track(track));
      }
      return tracks.filter(Boolean);
    }
    start = offset + box.end;
  }
  return [];
}
