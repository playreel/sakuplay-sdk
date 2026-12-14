type Bytes = Uint8Array<ArrayBuffer>;

export interface Mp4Spec {
  seconds: number;
  width: number;
  height: number;
  bytes?: number | undefined;
  videoCodec?: string;
  audioCodec?: string | null;
  mdatFirst?: boolean;
  fragmented?: boolean;
  quarterTurn?: boolean;
  version1?: boolean;
  majorBrand?: string;
}

const encoder = new TextEncoder();

function concat(parts: readonly Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
}

function u32(...values: number[]): Bytes {
  const out = new Uint8Array(values.length * 4);
  const view = new DataView(out.buffer);
  values.forEach((value, index) => view.setUint32(index * 4, value >>> 0));
  return out;
}

function u16(...values: number[]): Bytes {
  const out = new Uint8Array(values.length * 2);
  const view = new DataView(out.buffer);
  values.forEach((value, index) => view.setUint16(index * 2, value));
  return out;
}

function u64(value: number): Bytes {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, BigInt(value));
  return out;
}

const zeros = (length: number): Bytes => new Uint8Array(length);

const text = (value: string): Bytes => encoder.encode(value);

export function box(type: string, ...parts: Uint8Array[]): Bytes {
  const body = concat(parts);
  return concat([u32(body.byteLength + 8), text(type), body]);
}

const one = 0x00010000;
const identity = [one, 0, 0, 0, one, 0, 0, 0, 0x40000000];
const quarterTurn = [0, one, 0, -one, 0, 0, 0, 0, 0x40000000];

function mvhd(spec: Mp4Spec): Bytes {
  const timescale = 1000;
  const duration = Math.round(spec.seconds * timescale);
  const times = spec.version1
    ? [u32(0x01000000), u64(0), u64(0), u32(timescale), u64(duration)]
    : [u32(0, 0, 0, timescale, duration)];
  return box(
    'mvhd',
    ...times,
    u32(one),
    u16(0x0100),
    zeros(10),
    u32(...identity),
    zeros(24),
    u32(3),
  );
}

function tkhd(id: number, width: number, height: number, turned: boolean, version1: boolean) {
  const times = version1
    ? [u32(0x01000003), u64(0), u64(0), u32(id, 0), u64(0)]
    : [u32(0x00000003, 0, 0, id, 0, 0)];
  return box(
    'tkhd',
    ...times,
    zeros(8),
    u16(0, 0, 0, 0),
    u32(...(turned ? quarterTurn : identity)),
    u32(width * one, height * one),
  );
}

function hdlr(handler: string): Bytes {
  return box('hdlr', u32(0, 0), text(handler), zeros(12), zeros(1));
}

function visualEntry(codec: string, width: number, height: number): Bytes {
  return box(
    codec,
    zeros(6),
    u16(1),
    zeros(16),
    u16(width, height),
    u32(0x00480000, 0x00480000, 0),
    u16(1),
    zeros(32),
    u16(0x0018, 0xffff),
  );
}

function audioEntry(codec: string): Bytes {
  return box(codec, zeros(6), u16(1), zeros(8), u16(2, 16, 0, 0), u32(48000 * one));
}

function trak(
  id: number,
  handler: string,
  entry: Bytes,
  size: { width: number; height: number; turned: boolean },
  version1: boolean,
): Bytes {
  const stsd = box('stsd', u32(0, 1), entry);
  return box(
    'trak',
    tkhd(id, size.width, size.height, size.turned, version1),
    box('mdia', hdlr(handler), box('minf', box('stbl', stsd))),
  );
}

export function buildMp4(spec: Mp4Spec): Bytes {
  const turned = spec.quarterTurn ?? false;
  const version1 = spec.version1 ?? false;
  const stored = turned
    ? { width: spec.height, height: spec.width, turned }
    : { width: spec.width, height: spec.height, turned };
  const tracks = [
    trak(
      1,
      'vide',
      visualEntry(spec.videoCodec ?? 'avc1', stored.width, stored.height),
      stored,
      version1,
    ),
    ...(spec.audioCodec === null
      ? []
      : [
          trak(
            2,
            'soun',
            audioEntry(spec.audioCodec ?? 'mp4a'),
            { width: 0, height: 0, turned: false },
            version1,
          ),
        ]),
  ];
  const moov = box('moov', mvhd(spec), ...tracks, ...(spec.fragmented ? [box('mvex')] : []));
  const ftyp = box('ftyp', text(spec.majorBrand ?? 'isom'), u32(512), text('isomiso2avc1mp41'));
  const head = spec.mdatFirst ? [ftyp] : [ftyp, moov];
  const tail = spec.mdatFirst ? [moov] : [];
  const used = [...head, ...tail].reduce((sum, part) => sum + part.byteLength, 0) + 8;
  const mdat = box('mdat', zeros(Math.max(16, (spec.bytes ?? 0) - used)));
  return concat([...head, mdat, ...tail]);
}

export function buildJpeg(bytes = 128): Bytes {
  const out = new Uint8Array(Math.max(bytes, 4));
  out.set([0xff, 0xd8, 0xff, 0xe0]);
  out.set([0xff, 0xd9], out.byteLength - 2);
  return out;
}
