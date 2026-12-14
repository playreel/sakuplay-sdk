export interface Mp4Track {
  handler: string;
  codec: string | undefined;
  width: number;
  height: number;
}

export interface Mp4Facts {
  durationSeconds: number;
  tracks: Mp4Track[];
  faststart: boolean;
  fragmented: boolean;
}

export type Mp4Probe =
  | { ok: true; facts: Mp4Facts }
  | { ok: false; reason: 'not_mp4' | 'unreadable'; detail: string };

interface Box {
  type: string;
  body: number;
  end: number;
}

class Malformed extends Error {}

const fixedPoint = 65536;

export const maxBoxes = 10_000;

function fourCc(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(
    bytes[at] ?? 0,
    bytes[at + 1] ?? 0,
    bytes[at + 2] ?? 0,
    bytes[at + 3] ?? 0,
  );
}

function reader(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let boxesLeft = maxBoxes;

  function need(at: number, length: number) {
    if (at < 0 || at + length > bytes.byteLength) throw new Malformed(`read past the end at ${at}`);
  }

  return {
    countBox() {
      boxesLeft -= 1;
      if (boxesLeft < 0) throw new Malformed(`it has more than ${maxBoxes} boxes`);
    },
    u8(at: number) {
      need(at, 1);
      return view.getUint8(at);
    },
    u16(at: number) {
      need(at, 2);
      return view.getUint16(at);
    },
    u32(at: number) {
      need(at, 4);
      return view.getUint32(at);
    },
    i32(at: number) {
      need(at, 4);
      return view.getInt32(at);
    },
    u64(at: number) {
      need(at, 8);
      return Number(view.getBigUint64(at));
    },
    type(at: number) {
      need(at, 4);
      return fourCc(bytes, at);
    },
  };
}

type Reader = ReturnType<typeof reader>;

function boxesIn(
  read: Reader,
  from: number,
  to: number,
  last: (box: Box) => boolean = () => false,
): Box[] {
  const found: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    read.countBox();
    const size32 = read.u32(at);
    const type = read.type(at + 4);
    const large = size32 === 1;
    const size = large ? read.u64(at + 8) : size32 === 0 ? to - at : size32;
    const header = large ? 16 : 8;
    if (size < header || at + size > to) throw new Malformed(`box ${type} overruns its parent`);
    const box = { type, body: at + header, end: at + size };
    found.push(box);
    if (last(box)) break;
    at += size;
  }
  return found;
}

function child(read: Reader, parent: Box, type: string): Box | undefined {
  return boxesIn(read, parent.body, parent.end).find((box) => box.type === type);
}

function path(read: Reader, parent: Box | undefined, types: readonly string[]): Box | undefined {
  return types.reduce<Box | undefined>(
    (box, type) => (box ? child(read, box, type) : undefined),
    parent,
  );
}

function movieDuration(read: Reader, mvhd: Box): number {
  const version = read.u8(mvhd.body);
  const timescale = read.u32(mvhd.body + (version === 1 ? 20 : 12));
  const duration = version === 1 ? read.u64(mvhd.body + 24) : read.u32(mvhd.body + 16);
  if (timescale === 0) throw new Malformed('mvhd has a zero timescale');
  return duration / timescale;
}

function displaySize(read: Reader, tkhd: Box): { width: number; height: number } {
  const base = tkhd.body + (read.u8(tkhd.body) === 1 ? 36 : 24) + 16;
  const a = read.i32(base);
  const d = read.i32(base + 16);
  const width = Math.round(read.u32(base + 36) / fixedPoint);
  const height = Math.round(read.u32(base + 40) / fixedPoint);
  const quarterTurn = a === 0 && d === 0;
  return quarterTurn ? { width: height, height: width } : { width, height };
}

function sampleEntry(read: Reader, stsd: Box | undefined) {
  if (!stsd || read.u32(stsd.body + 4) === 0) return undefined;
  const entry = stsd.body + 8;
  return {
    codec: read.type(entry + 4),
    width: () => read.u16(entry + 32),
    height: () => read.u16(entry + 34),
  };
}

function track(read: Reader, trak: Box): Mp4Track {
  const mdia = child(read, trak, 'mdia');
  const hdlr = mdia && child(read, mdia, 'hdlr');
  const handler = hdlr ? read.type(hdlr.body + 8) : '';
  const entry = sampleEntry(read, path(read, mdia, ['minf', 'stbl', 'stsd']));
  const tkhd = child(read, trak, 'tkhd');
  const shown = tkhd ? displaySize(read, tkhd) : { width: 0, height: 0 };
  const visual = handler === 'vide' && entry !== undefined;
  return {
    handler,
    codec: entry?.codec,
    width: shown.width || (visual ? entry.width() : 0),
    height: shown.height || (visual ? entry.height() : 0),
  };
}

function facts(read: Reader, length: number): Mp4Probe {
  const seen = new Set<string>();
  const top = boxesIn(read, 0, length, (box) => {
    seen.add(box.type);
    return seen.has('moov') && seen.has('mdat');
  });
  if (top[0]?.type !== 'ftyp') {
    return { ok: false, reason: 'not_mp4', detail: 'it does not start with an ftyp box' };
  }
  const moovAt = top.findIndex((box) => box.type === 'moov');
  const mdatAt = top.findIndex((box) => box.type === 'mdat');
  const moov = top[moovAt];
  if (!moov) return { ok: false, reason: 'unreadable', detail: 'it has no moov box' };
  if (mdatAt < 0) return { ok: false, reason: 'unreadable', detail: 'it has no mdat box' };
  const inside = boxesIn(read, moov.body, moov.end);
  const mvhd = inside.find((box) => box.type === 'mvhd');
  if (!mvhd) return { ok: false, reason: 'unreadable', detail: 'it has no mvhd box' };
  return {
    ok: true,
    facts: {
      durationSeconds: movieDuration(read, mvhd),
      tracks: inside.filter((box) => box.type === 'trak').map((trak) => track(read, trak)),
      faststart: moovAt < mdatAt,
      fragmented:
        inside.some((box) => box.type === 'mvex') || top.some((box) => box.type === 'moof'),
    },
  };
}

export function probeMp4(bytes: Uint8Array): Mp4Probe {
  if (bytes.byteLength < 8 || fourCc(bytes, 4) !== 'ftyp') {
    return { ok: false, reason: 'not_mp4', detail: 'it does not start with an ftyp box' };
  }
  try {
    return facts(reader(bytes), bytes.byteLength);
  } catch (error) {
    if (error instanceof Malformed)
      return { ok: false, reason: 'unreadable', detail: error.message };
    throw error;
  }
}
