// The little of H.264 (ITU-T H.264) that the writer has to touch: the colour information in the sequence parameter set.
//
// The colour is named twice, in the file and in the parameter sets of the pictures, and encoders differ there for the same
// input (one names nothing, another the sRGB transfer). So the tags are set to BT.709 with limited range in the parameter
// sets too. Only the tags change; the pictures are not touched. An encoder that says its pictures really are something else (full range or another matrix)
// is refused, because a new tag would then shift the colours.

/** Thrown for data that cannot be used: not readable, or pictures in another colour space. */
export class H264Error extends Error {
  constructor(message: string) {
    super(message);
    this.name = "H264Error";
  }
}

const SPS = 7;
/** Profiles whose sequence parameter set has the chroma format, bit depth and scaling matrix fields. */
const HIGH_PROFILES = new Set([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135]);
/** Aspect ratio code that is followed by two 16-bit numbers. */
const EXTENDED_SAR = 255;

// ------------------------------------------------------------------------------------------------ bits

/** 00 00 03 in a unit means 00 00: the 03 keeps the data from looking like a start code. */
function unescape(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let zeros = 0;
  for (const byte of data) {
    if (zeros >= 2 && byte === 3) {
      zeros = 0;
      continue;
    }
    zeros = byte === 0 ? zeros + 1 : 0;
    out.push(byte);
  }
  return Uint8Array.from(out);
}

function escape(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let zeros = 0;
  for (const byte of data) {
    if (zeros >= 2 && byte <= 3) {
      out.push(3);
      zeros = 0;
    }
    zeros = byte === 0 ? zeros + 1 : 0;
    out.push(byte);
  }
  return Uint8Array.from(out);
}

class BitReader {
  position = 0;
  private readonly data: Uint8Array;

  constructor(data: Uint8Array) {
    this.data = data;
  }

  bit(): number {
    if (this.position >= this.data.length * 8) throw new H264Error("The parameter set ends too early.");
    const byte = this.data[this.position >> 3] ?? 0;
    const bit = (byte >> (7 - (this.position & 7))) & 1;
    this.position++;
    return bit;
  }

  bits(count: number): number {
    let value = 0;
    for (let i = 0; i < count; i++) value = value * 2 + this.bit();
    return value;
  }

  /** Exp-Golomb, unsigned. */
  ue(): number {
    let leading = 0;
    while (this.bit() === 0) {
      leading++;
      if (leading > 31) throw new H264Error("The parameter set holds an impossible number.");
    }
    return 2 ** leading - 1 + this.bits(leading);
  }

  /** Exp-Golomb, signed. */
  se(): number {
    const code = this.ue();
    return code % 2 === 1 ? (code + 1) / 2 : -(code / 2);
  }
}

class BitWriter {
  private readonly out: number[] = [];
  private current = 0;
  private used = 0;

  bit(value: number): void {
    this.current = (this.current << 1) | value;
    if (++this.used === 8) {
      this.out.push(this.current);
      this.current = 0;
      this.used = 0;
    }
  }

  bits(count: number, value: number): void {
    for (let i = count - 1; i >= 0; i--) this.bit(Math.floor(value / 2 ** i) % 2);
  }

  /** The stop bit and the alignment that end a unit. */
  end(): Uint8Array {
    this.bit(1);
    while (this.used !== 0) this.bit(0);
    return Uint8Array.from(this.out);
  }
}

/** Copies the bits [from, to) of `data`. */
function copyBits(data: Uint8Array, from: number, to: number, writer: BitWriter): void {
  const reader = new BitReader(data);
  reader.position = from;
  while (reader.position < to) writer.bit(reader.bit());
}

// ------------------------------------------------------------------------------------------------ sequence parameter set

/** Skips one scaling list; its length depends on its own values. */
function skipScalingList(reader: BitReader, size: number): void {
  let last = 8;
  let next = 8;
  for (let i = 0; i < size; i++) {
    if (next !== 0) next = (last + reader.se() + 256) % 256;
    last = next === 0 ? last : next;
  }
}

/** Reads up to the flag that says whether a usability information block (VUI) follows. */
function skipToVui(reader: BitReader): void {
  const profile = reader.bits(8);
  reader.bits(16); // constraint flags, level
  reader.ue(); // parameter set id
  if (HIGH_PROFILES.has(profile)) {
    const chromaFormat = reader.ue();
    if (chromaFormat === 3) reader.bit();
    reader.ue(); // luma bit depth
    reader.ue(); // chroma bit depth
    reader.bit(); // transform bypass
    if (reader.bit() === 1) {
      const lists = chromaFormat === 3 ? 12 : 8;
      for (let i = 0; i < lists; i++) if (reader.bit() === 1) skipScalingList(reader, i < 6 ? 16 : 64);
    }
  }
  reader.ue(); // largest frame number
  const countType = reader.ue();
  if (countType === 0) reader.ue();
  else if (countType === 1) {
    reader.bit();
    reader.se();
    reader.se();
    const cycle = reader.ue();
    for (let i = 0; i < cycle; i++) reader.se();
  }
  reader.ue(); // reference frames
  reader.bit(); // gaps allowed
  reader.ue(); // width
  reader.ue(); // height
  if (reader.bit() === 0) reader.bit(); // fields: adaptive flag
  reader.bit(); // direct 8x8 inference
  if (reader.bit() === 1) for (let i = 0; i < 4; i++) reader.ue(); // cropping
}

/** The colour information an encoder wrote; a field it left out is null. */
export interface SpsColour {
  fullRange: boolean | null;
  primaries: number | null;
  transfer: number | null;
  matrix: number | null;
}

/**
 * Sets the colour tags of a sequence parameter set (the whole unit, with its header byte) to BT.709, limited range, and
 * says what was there before. Everything else keeps its bits.
 */
export function tagSpsBt709(unit: Uint8Array): { unit: Uint8Array; before: SpsColour } {
  if (unit.length < 4 || ((unit[0] ?? 0) & 0x1f) !== SPS) throw new H264Error("Not a sequence parameter set.");
  const data = unescape(unit.subarray(1));
  // The stop bit is the last set bit of the unit.
  let end = data.length * 8 - 1;
  while (end >= 0 && (((data[end >> 3] ?? 0) >> (7 - (end & 7))) & 1) === 0) end--;
  if (end < 0) throw new H264Error("The parameter set has no end.");

  const reader = new BitReader(data);
  skipToVui(reader);
  const writer = new BitWriter();
  copyBits(data, 0, reader.position, writer);

  const before: SpsColour = { fullRange: null, primaries: null, transfer: null, matrix: null };
  let videoFormat = 5; // unspecified
  const hasVui = reader.bit() === 1;
  writer.bit(1);
  if (hasVui) {
    const aspectStart = reader.position;
    if (reader.bit() === 1 && reader.bits(8) === EXTENDED_SAR) reader.bits(32);
    if (reader.bit() === 1) reader.bit(); // overscan
    copyBits(data, aspectStart, reader.position, writer);
    if (reader.bit() === 1) {
      videoFormat = reader.bits(3);
      before.fullRange = reader.bit() === 1;
      if (reader.bit() === 1) {
        before.primaries = reader.bits(8);
        before.transfer = reader.bits(8);
        before.matrix = reader.bits(8);
      }
    }
  } else {
    writer.bit(0); // no aspect ratio
    writer.bit(0); // no overscan
  }
  writer.bit(1); // video signal type present
  writer.bits(3, videoFormat);
  writer.bit(0); // limited range
  writer.bit(1); // colour description present
  writer.bits(8, 1);
  writer.bits(8, 1);
  writer.bits(8, 1);
  if (hasVui) copyBits(data, reader.position, end, writer);
  // Without a block before: no chroma position, timing, buffer models, picture structure or restrictions.
  else writer.bits(6, 0);

  const body = escape(writer.end());
  const out = new Uint8Array(body.length + 1);
  out[0] = unit[0] ?? 0;
  out.set(body, 1);
  return { unit: out, before };
}

/** Refuses pictures that are really in another colour space: full range, or a matrix that is neither BT.709 (1) nor unnamed (2). */
function refuseOtherColours(colour: SpsColour): void {
  if (colour.fullRange === true) throw new H264Error("The encoder writes full-range pictures.");
  if (colour.matrix !== null && colour.matrix !== 1 && colour.matrix !== 2) throw new H264Error(`The encoder writes pictures with colour matrix ${colour.matrix}.`);
}

function tagUnit(unit: Uint8Array): Uint8Array {
  const tagged = tagSpsBt709(unit);
  refuseOtherColours(tagged.before);
  return tagged.unit;
}

// ------------------------------------------------------------------------------------------------ decoder configuration and pictures

const u16At = (data: Uint8Array, at: number): number => ((data[at] ?? 0) << 8) | (data[at + 1] ?? 0);

function join(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/**
 * The decoder configuration record (avcC) with its sequence parameter sets tagged as BT.709, and the number of bytes that
 * hold the length before each unit of a picture. The other parts stay as they are.
 */
export function tagAvcConfiguration(record: Uint8Array): { record: Uint8Array; lengthSize: number } {
  if (record.length < 7 || record[0] !== 1) throw new H264Error("Not a decoder configuration record.");
  const lengthSize = ((record[4] ?? 0) & 3) + 1;
  const count = (record[5] ?? 0) & 0x1f;
  if (count === 0) throw new H264Error("The decoder configuration has no sequence parameter set.");
  const parts: Uint8Array[] = [record.subarray(0, 6)];
  let at = 6;
  for (let i = 0; i < count; i++) {
    const length = u16At(record, at);
    if (at + 2 + length > record.length) throw new H264Error("The decoder configuration is cut off.");
    const unit = tagUnit(record.subarray(at + 2, at + 2 + length));
    parts.push(Uint8Array.of(unit.length >> 8, unit.length & 0xff), unit);
    at += 2 + length;
  }
  parts.push(record.subarray(at));
  return { record: join(parts), lengthSize };
}

/**
 * A picture (units with a length before each) with any sequence parameter set in it tagged as BT.709. Returns the same
 * array when there is none, which is the normal case.
 */
export function tagPicture(picture: Uint8Array, lengthSize: number): Uint8Array {
  const parts: Uint8Array[] = [];
  let at = 0;
  let copied = 0;
  while (at < picture.length) {
    let length = 0;
    for (let i = 0; i < lengthSize; i++) length = length * 256 + (picture[at + i] ?? 0);
    const start = at + lengthSize;
    if (length === 0 || start + length > picture.length) throw new H264Error("A picture is not made of whole units.");
    if (((picture[start] ?? 0) & 0x1f) === SPS) {
      const unit = tagUnit(picture.subarray(start, start + length));
      const prefix = new Uint8Array(lengthSize);
      for (let i = 0, rest = unit.length; i < lengthSize; i++, rest = Math.floor(rest / 256)) prefix[lengthSize - 1 - i] = rest % 256;
      parts.push(picture.subarray(copied, at), prefix, unit);
      copied = start + length;
    }
    at = start + length;
  }
  if (parts.length === 0) return picture;
  parts.push(picture.subarray(copied));
  return join(parts);
}
