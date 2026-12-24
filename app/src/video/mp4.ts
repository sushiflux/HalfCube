// A writer for MP4 files with exactly one H.264 video track, after the public descriptions of the ISO base media file
// format (ISO/IEC 14496-12) and of H.264 in that format (ISO/IEC 14496-15). Pure: it hands out bytes and positions and
// writes nothing itself.
//
// The file is written from front to back while the pictures are encoded:
//
//   ftyp | mdat (header, picture 0, picture 1, ...) | moov
//
// Only the index (moov) is kept in memory, a size and a flag per picture. It follows the pictures, and at the end the length
// in the header of mdat is filled in. Lengths and positions in the file are always written as 64-bit numbers, so a small
// video takes the same path as one over 4 GiB.
//
// There are no separate display times: the pictures are stored in the order in which they are shown (no B pictures), all
// with the same duration.

/** Time units of one picture; the track has fps * UNITS_PER_PICTURE units per second. */
const UNITS_PER_PICTURE = 1000;
const MAX_SAMPLES = Math.floor(0xffffffff / UNITS_PER_PICTURE);
/** Box header with a 64-bit length: 32-bit marker 1, the type, the length. */
const MDAT_HEADER_BYTES = 16;

export interface Mp4Track {
  width: number;
  height: number;
  /** Whole pictures per second. */
  fps: number;
}

/** What completes the file: the index after the last picture and the header of the picture data with its length. */
export interface Mp4Ending {
  index: Uint8Array;
  indexPosition: number;
  header: Uint8Array;
  headerPosition: number;
  fileSize: number;
}

// ------------------------------------------------------------------------------------------------ bytes

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let length = 0;
  for (const part of parts) length += part.length;
  const out = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const ascii = (text: string): Uint8Array => Uint8Array.from(text, (ch) => ch.charCodeAt(0));

function u16(...values: number[]): Uint8Array {
  const out = new Uint8Array(values.length * 2);
  const view = new DataView(out.buffer);
  values.forEach((v, i) => view.setUint16(i * 2, v));
  return out;
}

function u32(...values: number[]): Uint8Array {
  const out = new Uint8Array(values.length * 4);
  const view = new DataView(out.buffer);
  values.forEach((v, i) => view.setUint32(i * 4, v));
  return out;
}

/** 64-bit unsigned numbers from safe integers (`>>> 0` is the number modulo 2^32). */
function u64(...values: number[]): Uint8Array {
  const out = new Uint8Array(values.length * 8);
  const view = new DataView(out.buffer);
  values.forEach((v, i) => {
    view.setUint32(i * 8, Math.floor(v / 0x100000000));
    view.setUint32(i * 8 + 4, v >>> 0);
  });
  return out;
}

const zeros = (length: number): Uint8Array => new Uint8Array(length);

function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  const body = concat(parts);
  return concat([u32(body.length + 8), ascii(type), body]);
}

/** A box with version 0 and flags. */
const fullBox = (type: string, flags: number, ...parts: Uint8Array[]): Uint8Array => box(type, u32(flags), ...parts);

/** The unity transformation of a picture, as fixed point numbers. */
const matrix = (): Uint8Array => u32(0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000);

// ------------------------------------------------------------------------------------------------ boxes

/** Major brand isom, minor version, the compatible brands. */
const fileType = (): Uint8Array => box("ftyp", ascii("isom"), u32(0x200), ascii("isomiso2avc1mp41"));

function mediaDataHeader(length: number): Uint8Array {
  return concat([u32(1), ascii("mdat"), u64(length)]);
}

/** The colour of the pictures: BT.709 primaries, transfer and matrix, limited range. */
const colourBox = (): Uint8Array => box("colr", ascii("nclx"), u16(1, 1, 1), Uint8Array.of(0));

function sampleDescription(track: Mp4Track, avcC: Uint8Array): Uint8Array {
  const entry = box(
    "avc1",
    zeros(6),
    u16(1), // data reference index
    zeros(16),
    u16(track.width, track.height),
    u32(0x00480000, 0x00480000, 0), // 72 dpi, reserved
    u16(1), // pictures per sample
    zeros(32), // compressor name
    u16(0x0018, 0xffff), // depth, no colour table
    box("avcC", avcC),
    colourBox(),
  );
  return fullBox("stsd", 0, u32(1), entry);
}

/** The indexes (from 1) of the key pictures. */
function syncTable(keys: readonly boolean[]): Uint8Array {
  const numbers: number[] = [];
  keys.forEach((key, i) => {
    if (key) numbers.push(i + 1);
  });
  return fullBox("stss", 0, u32(numbers.length), uint32Array(numbers));
}

function uint32Array(values: readonly number[]): Uint8Array {
  const out = new Uint8Array(values.length * 4);
  const view = new DataView(out.buffer);
  for (let i = 0; i < values.length; i++) view.setUint32(i * 4, values[i] ?? 0);
  return out;
}

/** Pictures are grouped into chunks of one second; a chunk is a run of pictures that lie next to each other. */
function chunkTables(count: number, perChunk: number, positions: readonly number[]): [Uint8Array, Uint8Array] {
  const full = Math.floor(count / perChunk);
  const rest = count % perChunk;
  const runs: number[] = [];
  if (full > 0) runs.push(1, perChunk, 1);
  if (rest > 0) runs.push(full + 1, rest, 1);
  const stsc = fullBox("stsc", 0, u32(runs.length / 3), uint32Array(runs));
  const chunks = positions.length;
  const offsets = new Uint8Array(chunks * 8);
  positions.forEach((position, i) => offsets.set(u64(position), i * 8));
  return [stsc, fullBox("co64", 0, u32(chunks), offsets)];
}

// ------------------------------------------------------------------------------------------------ writer

export class Mp4Writer {
  private readonly track: Mp4Track;
  private readonly sizes: number[] = [];
  private readonly keys: boolean[] = [];
  private readonly chunkPositions: number[] = [];
  private readonly headerPosition: number;
  /** Where the next picture goes. */
  private position: number;

  constructor(track: Mp4Track) {
    this.track = track;
    this.headerPosition = fileType().length;
    this.position = this.headerPosition + MDAT_HEADER_BYTES;
  }

  /** The start of the file (position 0): the file type and the header of the picture data, whose length is filled in at the end. */
  head(): Uint8Array {
    return concat([fileType(), mediaDataHeader(0)]);
  }

  get sampleCount(): number {
    return this.sizes.length;
  }

  /** Enters the next picture into the index and says at which position in the file its bytes go. */
  addSample(byteLength: number, key: boolean): number {
    if (!Number.isInteger(byteLength) || byteLength <= 0 || byteLength > 0xffffffff) throw new RangeError(`A picture of ${byteLength} bytes cannot be stored.`);
    if (this.sizes.length >= MAX_SAMPLES) throw new RangeError(`More than ${MAX_SAMPLES} pictures.`);
    const at = this.position;
    if (this.sizes.length % this.track.fps === 0) this.chunkPositions.push(at);
    this.sizes.push(byteLength);
    this.keys.push(key);
    this.position += byteLength;
    return at;
  }

  /** The bytes that complete the file. `avcC` is the decoder configuration record of the encoder. */
  finish(avcC: Uint8Array): Mp4Ending {
    if (this.sizes.length === 0) throw new RangeError("A video without pictures cannot be written.");
    const index = this.movie(avcC);
    return {
      index,
      indexPosition: this.position,
      header: mediaDataHeader(this.position - this.headerPosition),
      headerPosition: this.headerPosition,
      fileSize: this.position + index.length,
    };
  }

  private movie(avcC: Uint8Array): Uint8Array {
    const { track } = this;
    const count = this.sizes.length;
    const timescale = track.fps * UNITS_PER_PICTURE;
    const duration = count * UNITS_PER_PICTURE;

    // Times of creation and change stay 0: the same pictures give the same file.
    const mvhd = fullBox("mvhd", 0, u32(0, 0, timescale, duration, 0x00010000), u16(0x0100, 0), zeros(8), matrix(), zeros(24), u32(2));
    // Flags: the track is enabled and part of the movie and of its preview.
    const tkhd = fullBox("tkhd", 7, u32(0, 0, 1, 0, duration), zeros(8), u16(0, 0, 0, 0), matrix(), u32(track.width * 0x10000, track.height * 0x10000));
    // 0x55c4 is the language code "und".
    const mdhd = fullBox("mdhd", 0, u32(0, 0, timescale, duration), u16(0x55c4, 0));
    const hdlr = fullBox("hdlr", 0, u32(0), ascii("vide"), zeros(12), ascii("Video\0"));
    const vmhd = fullBox("vmhd", 1, zeros(8));
    // One data reference: the pictures are in this file.
    const dinf = box("dinf", fullBox("dref", 0, u32(1), fullBox("url ", 1)));

    const [stsc, co64] = chunkTables(count, track.fps, this.chunkPositions);
    const stbl = box(
      "stbl",
      sampleDescription(track, avcC),
      fullBox("stts", 0, u32(1, count, UNITS_PER_PICTURE)),
      syncTable(this.keys),
      stsc,
      fullBox("stsz", 0, u32(0, count), uint32Array(this.sizes)),
      co64,
    );
    const mdia = box("mdia", mdhd, hdlr, box("minf", vmhd, dinf, stbl));
    return box("moov", mvhd, box("trak", tkhd, mdia));
  }
}
