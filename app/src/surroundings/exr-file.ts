// Reads an OpenEXR file (.exr). It comes from anywhere, so everything that says how much memory or time it takes is checked here first: the header, where each block
// lies, and how much is in it once it is unpacked. Blocks that are not packed, or packed with RLE, ZIP or ZIPS, are unpacked here. For PIZ, PXR24 and B44 the reader of
// three.js does it, one block at a time in a small file made here, so nothing else of the user's file ever reaches it.
//
// Read are single pictures with red, green and blue (or brightness alone) at the top of the file, in rows or tiles. Other parts of the same picture (transparency,
// depth) are passed over.
import { unzlibSync } from "three/examples/jsm/libs/fflate.module.js";
import type { LightSource } from "./hdr-file.ts";
import { damaged, unsupported } from "./problem.ts";

/** 2 and 3 are ZIPS and ZIP, 7 is B44A. */
const NONE = 0, RLE = 1, PIZ = 4, PXR24 = 5, B44 = 6;
/** Rows in a block, by compression. The other two (DWA) are not read. */
const ROWS: readonly number[] = [1, 1, 1, 16, 32, 16, 32, 32];

const MAX_ATTRIBUTES = 1024;
const MAX_HEADER = 16 * 1024 * 1024;
const MAX_CHANNELS = 32;
/** One block unpacked. A tile may be as large as the picture, but not without end. */
const MAX_BLOCK = 256 * 1024 * 1024;
/** The reader of three.js makes four numbers of four bytes of every pixel, however few the file has. */
const THREE_PIXEL_BYTES = 16;
/** More than the largest picture has in tiles of 16 x 16. */
const MAX_BLOCKS = 1024 * 1024;

const UINT = 0, HALF = 1, FLOAT = 2;
const SIZE: readonly number[] = [4, 2, 4];

interface Channel {
  name: string;
  type: number;
  linear: number;
  /** Bytes of all parts before it, for one pixel. */
  before: number;
}

interface Block {
  x: number;
  y: number;
  columns: number;
  rows: number;
  /** Its bytes in the file. */
  from: number;
  size: number;
}

export const isExr = (file: Uint8Array): boolean => file.length > 8 && file[0] === 0x76 && file[1] === 0x2f && file[2] === 0x31 && file[3] === 0x01;

/** What unpacks a block three.js has to read: its bytes as the numbers of red, green, blue and one more, rows from below. */
export type UnpackBlock = (file: ArrayBuffer, pixels: number) => ArrayLike<number>;

/** Every half number as an ordinary one. */
let halves: Float32Array | null = null;
function halfNumbers(): Float32Array {
  if (halves) return halves;
  halves = new Float32Array(65536);
  for (let i = 0; i < 65536; i++) {
    const e = (i >> 10) & 31, m = i & 1023;
    const v = e === 0 ? m * 2 ** -24 : e === 31 ? (m ? NaN : Infinity) : (1 + m / 1024) * 2 ** (e - 15);
    halves[i] = i & 0x8000 ? -v : v;
  }
  return halves;
}

export function openExr(file: Uint8Array): LightSource & { needsThree: boolean; unpackWith(unpack: UnpackBlock): void } {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const flags = file[5]! | (file[6]! << 8);
  if (file[4] !== 2) throw damaged(`It has the unknown version ${file[4]} of the format.`);
  if (flags & 0x08) throw unsupported("deep");
  if (flags & 0x10) throw unsupported("parts");
  const tiled = (flags & 0x02) !== 0;

  let at = 8;
  const need = (bytes: number): void => {
    if (at + bytes > file.length || at + bytes > MAX_HEADER) throw damaged("The header is cut off.");
  };
  const name = (): string => {
    const end = file.indexOf(0, at);
    if (end < 0 || end - at > 255) throw damaged("A name in the header has no end.");
    const text = new TextDecoder("latin1").decode(file.subarray(at, end));
    at = end + 1;
    return text;
  };

  const channels: Channel[] = [];
  let pixelBytes = 0, compression = -1, size: { x: number; y: number; width: number; height: number } | null = null, tile: { width: number; height: number } | null = null;
  for (let count = 0; ; count++) {
    if (count > MAX_ATTRIBUTES) throw damaged("The header has too many entries.");
    const key = name();
    if (key === "") break;
    name();
    need(4);
    const length = view.getUint32(at, true);
    at += 4;
    need(length);
    const end = at + length;
    const exactly = (bytes: number): void => {
      if (length !== bytes) throw damaged(`The entry ${key} of the header has a wrong length.`);
    };
    if (key === "channels" && channels.length === 0) {
      for (;;) {
        const channel = name();
        if (channel === "") break;
        if (at + 16 > end) throw damaged("The list of channels is cut off.");
        const type = view.getInt32(at, true);
        if (type !== UINT && type !== HALF && type !== FLOAT) throw damaged(`The channel ${channel} has numbers of an unknown kind.`);
        // Colour in a coarser grid than brightness.
        if (view.getInt32(at + 8, true) !== 1 || view.getInt32(at + 12, true) !== 1) throw unsupported("channels");
        channels.push({ name: channel, type, linear: file[at + 4]!, before: pixelBytes });
        pixelBytes += SIZE[type]!;
        if (channels.length > MAX_CHANNELS) throw unsupported("channels");
        at += 16;
      }
      if (at !== end) throw damaged("The list of channels has a wrong length.");
    } else if (key === "compression") {
      exactly(1);
      compression = file[at]!;
    } else if (key === "dataWindow") {
      exactly(16);
      const [x, y, right, below] = [0, 4, 8, 12].map((o) => view.getInt32(at + o, true)) as [number, number, number, number];
      size = { x, y, width: right - x + 1, height: below - y + 1 };
      if (size.width < 1 || size.height < 1) throw damaged("The picture has no size.");
    } else if (key === "envmap") {
      if (file[at] === 1) throw unsupported("cube");
    } else if (key === "tiles") {
      exactly(9);
      tile = { width: view.getUint32(at, true), height: view.getUint32(at + 4, true) };
      if (tile.width < 1 || tile.height < 1) throw damaged("Its tiles have no size.");
    }
    at = end;
  }
  if (!size || compression < 0 || channels.length === 0) throw damaged("The header does not say all that is needed.");
  if (compression >= 8) {
    if (compression <= 9) throw unsupported("compression");
    throw damaged(`It is packed in the unknown way ${compression}.`);
  }
  const of = (n: string): Channel | undefined => channels.find((c) => c.name === n);
  const alone = of("Y");
  const colors = [of("R") ?? alone, of("G") ?? alone, of("B") ?? alone];
  if (colors.some((c) => c === undefined || c.type === UINT) || (alone && (of("RY") || of("BY")))) throw unsupported("channels");
  const [red, green, blue] = colors as [Channel, Channel, Channel];
  const { y: top, width, height } = size;
  const needsThree = compression >= PIZ;
  // What unpacks these reads all channels as numbers of one kind.
  if (needsThree && channels.some((c) => c.type !== channels[0]!.type)) throw unsupported("channels");
  if (tiled && !tile) throw damaged("The header does not say how large its tiles are.");

  const table = at;
  const blockWidth = tiled ? Math.min(tile!.width, width) : width, blockHeight = tiled ? Math.min(tile!.height, height) : ROWS[compression]!;
  let unpack: UnpackBlock | null = null;

  return {
    width,
    height,
    needsThree,
    unpackWith: (by) => void (unpack = by),
    read(put) {
      const across = Math.ceil(width / blockWidth), down = Math.ceil(height / blockHeight);
      const largest = blockWidth * Math.min(blockHeight, height) * pixelBytes;
      const inThree = needsThree ? blockWidth * Math.min(blockHeight, height) * THREE_PIXEL_BYTES : 0;
      if (Math.max(largest, inThree) > MAX_BLOCK || across * down > MAX_BLOCKS) throw unsupported("layout");
      if (table + across * down * 8 > file.length) throw damaged("The file ends too early.");
      // The place of every block, before the first one is unpacked. Each says itself which one it is, so none can stand for another.
      const blocks: Block[] = [];
      for (let i = 0; i < across * down; i++) {
        const place = view.getUint32(table + i * 8, true) + view.getUint32(table + i * 8 + 4, true) * 2 ** 32;
        const head = tiled ? 20 : 8;
        if (place < table + across * down * 8 || place + head > file.length) throw damaged("The file ends too early, or a block of it is missing.");
        const column = i % across, line = Math.floor(i / across), x = column * blockWidth, y = line * blockHeight;
        const right = tiled
          ? view.getInt32(place, true) === column && view.getInt32(place + 4, true) === line && view.getInt32(place + 8, true) === 0 && view.getInt32(place + 12, true) === 0
          : view.getInt32(place, true) === top + y;
        const bytes = view.getUint32(place + head - 4, true), columns = Math.min(blockWidth, width - x), rows = Math.min(blockHeight, height - y);
        if (!right || bytes < 1 || bytes > columns * rows * pixelBytes || place + head + bytes > file.length) throw damaged("A block of the file is damaged, or the file ends there.");
        blocks.push({ x, y, columns, rows, from: place + head, size: bytes });
      }
      const light = new Float32Array(blockWidth * 3);
      const raw = new Uint8Array(largest + 1), spare = new Uint8Array(compression === NONE || needsThree ? 0 : largest + 1);
      for (const block of blocks) {
        const bytes = file.subarray(block.from, block.from + block.size), full = block.columns * block.rows * pixelBytes;
        if (needsThree && bytes.length < full) {
          if (!unpack) throw new Error("Nothing to unpack this block with.");
          checkPacked(bytes, compression, block, channels, raw);
          let numbers: ArrayLike<number>;
          try {
            numbers = unpack(smallFile(bytes, compression, block, channels, [red, green, blue]), block.columns * block.rows);
          } catch (error) {
            throw damaged(error instanceof Error ? error.message : String(error));
          }
          for (let row = 0; row < block.rows; row++) {
            const from = (block.rows - 1 - row) * block.columns * 4;
            for (let i = 0; i < block.columns; i++) for (let c = 0; c < 3; c++) light[i * 3 + c] = numbers[from + i * 4 + c]!;
            put(block.x, block.y + row, block.columns, light);
          }
          continue;
        }
        let data = bytes;
        if (bytes.length < full) {
          if (compression === NONE) throw damaged("A block of the file is damaged.");
          const length = compression === RLE ? unrle(bytes, raw.subarray(0, full + 1)) : unzip(bytes, raw.subarray(0, full + 1));
          if (length !== full) throw damaged("A block of the file is damaged.");
          data = joined(raw.subarray(0, full), spare);
        }
        const numbers = new DataView(data.buffer, data.byteOffset, full);
        for (let row = 0; row < block.rows; row++) {
          const line = row * block.columns * pixelBytes;
          [red, green, blue].forEach((channel, c) => {
            const from = line + channel.before * block.columns;
            if (channel.type === HALF) {
              const table16 = halfNumbers();
              for (let i = 0, p = from; i < block.columns; i++, p += 2) light[i * 3 + c] = table16[data[p]! | (data[p + 1]! << 8)]!;
            } else for (let i = 0; i < block.columns; i++) light[i * 3 + c] = numbers.getFloat32(from + i * 4, true);
          });
          put(block.x, block.y + row, block.columns, light);
        }
      }
    },
  };
}

/** Unpacks into the room there is; what does not fit is left out. How long it is, at most the room. */
function unzip(bytes: Uint8Array, room: Uint8Array): number {
  try {
    return unzlibSync(bytes, { out: room }).length;
  } catch (error) {
    throw damaged(error instanceof Error ? error.message : String(error));
  }
}

function unrle(bytes: Uint8Array, room: Uint8Array): number {
  let to = 0;
  for (let at = 0; at < bytes.length; ) {
    const n = (bytes[at++]! << 24) >> 24;
    const count = n < 0 ? -n : n + 1;
    if (to + count > room.length || at + (n < 0 ? count : 1) > bytes.length) return -1;
    if (n < 0) {
      room.set(bytes.subarray(at, at + count), to);
      at += count;
    } else room.fill(bytes[at++]!, to, to + count);
    to += count;
  }
  return to;
}

/** Undoes what is done before packing: each byte is the difference to the one before, and the first half are the bytes at even places. */
function joined(raw: Uint8Array, spare: Uint8Array): Uint8Array {
  const { length } = raw, half = (length + 1) >> 1;
  for (let i = 1; i < length; i++) raw[i] = raw[i - 1]! + raw[i]! - 128;
  for (let i = 0; i < half; i++) spare[i * 2] = raw[i]!;
  for (let i = half; i < length; i++) spare[(i - half) * 2 + 1] = raw[i]!;
  return spare.subarray(0, length);
}

/** What the reader of three.js would believe the block about its size. */
function checkPacked(bytes: Uint8Array, compression: number, { columns, rows }: Block, channels: readonly Channel[], room: Uint8Array): void {
  if (compression === PXR24) {
    const full = columns * rows * channels.reduce((n, c) => n + (c.type === HALF ? 2 : 3), 0);
    if (unzip(bytes, room.subarray(0, full + 1)) !== full) throw damaged("A block of the file is damaged.");
  } else if (compression === PIZ) {
    const least = bytes.length < 4 ? 1 : bytes[0]! | (bytes[1]! << 8), most = bytes.length < 4 ? 0 : bytes[2]! | (bytes[3]! << 8);
    const at = 4 + (least <= most ? most - least + 1 : 0);
    if (most >= 8192 || at + 24 > bytes.length) throw damaged("A block of the file is damaged.");
    const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(at, true);
    if (length < 20 || at + 4 + length > bytes.length) throw damaged("A block of the file is damaged.");
  } else {
    // Blocks of 4 x 4 numbers, 3 or 14 bytes each; other numbers as they are.
    const squares = Math.ceil(columns / 4) * Math.ceil(rows / 4), least = channels.reduce((n, c) => n + (c.type === HALF ? squares * (compression === B44 ? 14 : 3) : columns * rows * 4), 0);
    if (bytes.length < least) throw damaged("A block of the file is damaged.");
  }
}

/** A file of its own with this block as its only tile. Its header is made here, so every number in it is right. */
function smallFile(bytes: Uint8Array, compression: number, { columns, rows }: Block, channels: readonly Channel[], [red, green, blue]: readonly [Channel, Channel, Channel]): ArrayBuffer {
  const out: number[] = [0x76, 0x2f, 0x31, 0x01, 2, 2, 0, 0];
  const text = (s: string): void => void out.push(...Array.from(s, (c) => c.charCodeAt(0)), 0);
  const whole = (...list: number[]): void => {
    for (const v of list) out.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255);
  };
  const entry = (key: string, type: string, length: number): void => {
    text(key);
    text(type);
    whole(length);
  };
  const names = channels.map((c, i) => (red === green ? (c === red ? "Y" : `n${i}`) : c === red ? "R" : c === green ? "G" : c === blue ? "B" : `n${i}`));
  entry("channels", "chlist", names.reduce((n, s) => n + s.length + 17, 1));
  channels.forEach((c, i) => {
    text(names[i]!);
    whole(c.type);
    out.push(c.linear === 0 ? 0 : 1, 0, 0, 0);
    whole(1, 1);
  });
  out.push(0);
  entry("compression", "compression", 1);
  out.push(compression);
  entry("dataWindow", "box2i", 16);
  whole(0, 0, columns - 1, rows - 1);
  entry("tiles", "tiledesc", 9);
  whole(columns, rows);
  out.push(0, 0);
  whole(0, 0, 0, 0, 0, 0, bytes.length);
  const file = new Uint8Array(out.length + bytes.length);
  file.set(out);
  file.set(bytes, out.length);
  return file.buffer;
}
