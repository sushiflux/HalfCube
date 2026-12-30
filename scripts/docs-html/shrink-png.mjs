// Makes the screenshots of the HTML manual smaller, in two steps. An opaque 8-bit PNG gets a palette of 256 colours, by the same rule as in the PDF
// (scripts/docs-pdf/compact.mjs): the frequent colours stay exact, pictures with soft shading keep all their colours. The pixels of that are then written
// as lossless WebP (webp.mjs), which changes nothing more. The size in pixels stays, the sources in docs/handbuch are only read. Pure Node, the same
// input gives the same output.
//
//   node scripts/docs-html/shrink-png.mjs <job.json>      job: [[source, target], ...]; the pictures are shared among worker threads
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread, Worker, workerData } from "node:worker_threads";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { paletteOrNull } from "../docs-pdf/compact.mjs";
import { encodeWebp } from "./webp.mjs";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** The chunks that say what the colours mean; they are taken over. Everything else besides the picture is dropped. */
const COLOUR_CHUNKS = new Set(["cHRM", "gAMA", "iCCP", "sRGB", "pHYs"]);

function chunk(type, data) {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, data.length + 8)), data.length + 8);
  return out;
}

/** The chunks of a PNG as { type, data }. */
export function pngChunks(png) {
  const chunks = [];
  for (let at = 8; at + 12 <= png.length; ) {
    const length = png.readUInt32BE(at);
    chunks.push({ type: png.toString("latin1", at + 4, at + 8), data: png.subarray(at + 8, at + 8 + length) });
    at += length + 12;
  }
  return chunks;
}

/** The pixels of an 8-bit RGB or RGBA picture as RGB; null when a pixel is not opaque. */
function rgbPixels(data, width, height, channels) {
  const stride = width * channels;
  if (data.length !== height * (stride + 1)) throw new Error("PNG: the picture data has the wrong length.");
  const rows = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y += 1) {
    const filter = data[y * (stride + 1)];
    if (filter > 4) throw new Error(`PNG: unknown row filter ${filter}.`);
    for (let x = 0; x < stride; x += 1) {
      const at = y * stride + x;
      const left = x >= channels ? rows[at - channels] : 0;
      const up = y > 0 ? rows[at - stride] : 0;
      let guess = 0;
      if (filter === 1) guess = left;
      else if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4) {
        const corner = y > 0 && x >= channels ? rows[at - stride - channels] : 0;
        const a = Math.abs(up - corner), b = Math.abs(left - corner), c = Math.abs(left + up - 2 * corner);
        guess = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      rows[at] = (data[y * (stride + 1) + 1 + x] + guess) & 255;
    }
  }
  if (channels === 3) return rows;
  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i += 1) {
    if (rows[i * 4 + 3] !== 255) return null;
    rows.copy(rgb, i * 3, i * 4, i * 4 + 3);
  }
  return rgb;
}

/** The pixels of a PNG this file can shrink, with their palette when they fit one; null for any other PNG (transparent, interlaced, 16 bit, ...). */
function readPicture(png) {
  if (png.length < 33 || !png.subarray(0, 8).equals(SIGNATURE)) return null;
  const chunks = pngChunks(png);
  const header = chunks[0].data;
  const [depth, colour, , , interlace] = header.subarray(8, 13);
  if (depth !== 8 || (colour !== 2 && colour !== 6) || interlace !== 0 || chunks.some((c) => c.type === "tRNS")) return null;
  const width = header.readUInt32BE(0), height = header.readUInt32BE(4);
  const data = inflateSync(Buffer.concat(chunks.filter((c) => c.type === "IDAT").map((c) => c.data)));
  const rgb = rgbPixels(data, width, height, colour === 2 ? 3 : 4);
  return rgb && { chunks, header, width, height, rgb, palette: paletteOrNull(rgb, 256) };
}

/** @param {Buffer} png @returns {Buffer} the picture with a palette, or `png` itself when that does not fit or is not smaller */
export function shrinkPng(png, picture = readPicture(png)) {
  if (!picture?.palette) return png;
  const { chunks, header, width, height, palette } = picture;
  const rows = Buffer.alloc(height * (width + 1));
  for (let y = 0; y < height; y += 1) palette.indexes.copy(rows, y * (width + 1) + 1, y * width, (y + 1) * width);
  const newHeader = Buffer.from(header);
  newHeader[9] = 3;
  const out = Buffer.concat([
    SIGNATURE,
    chunk("IHDR", newHeader),
    ...chunks.filter((c) => COLOUR_CHUNKS.has(c.type)).map((c) => chunk(c.type, c.data)),
    chunk("PLTE", palette.table),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return out.length < png.length ? out : png;
}

/**
 * The smallest form of a picture: lossless WebP with exactly the pixels shrinkPng gives, or that PNG when WebP does not fit or is not smaller.
 * @param {Buffer} png @returns {{ data: Buffer, webp: boolean }}
 */
export function shrinkPicture(png) {
  const picture = readPicture(png);
  const small = shrinkPng(png, picture);
  // A colour profile of its own would be lost; without one both formats mean sRGB
  if (!picture || picture.width > 16384 || picture.height > 16384 || picture.chunks.some((c) => c.type === "iCCP")) return { data: small, webp: false };
  let { rgb } = picture;
  if (small !== png) {
    const { indexes, table } = picture.palette;
    rgb = Buffer.alloc(indexes.length * 3);
    for (let i = 0; i < indexes.length; i += 1) table.copy(rgb, i * 3, indexes[i] * 3, indexes[i] * 3 + 3);
  }
  const data = encodeWebp(rgb, picture.width, picture.height);
  return data.length < small.length ? { data, webp: true } : { data: small, webp: false };
}

/** The name of the WebP that stands for a PNG. */
export const webpName = (name) => name.replace(/\.png$/i, ".webp");

function writePictures(pairs) {
  for (const [source, target] of pairs) {
    mkdirSync(dirname(target), { recursive: true });
    const { data, webp } = shrinkPicture(readFileSync(source));
    writeFileSync(webp ? webpName(target) : target, data);
  }
}

/** Writes every [source, target] pair, a target "a.png" as "a.webp" where that is smaller; the pictures are shared among the processors. Synchronous for the caller. */
export function shrinkAll(pairs) {
  if (pairs.length === 0) return;
  const work = mkdtempSync(join(tmpdir(), "shrink-png-"));
  try {
    const job = join(work, "job.json");
    writeFileSync(job, JSON.stringify(pairs));
    execFileSync(process.execPath, [fileURLToPath(import.meta.url), job], { stdio: ["ignore", "inherit", "inherit"] });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (!isMainThread && workerData?.pairs) writePictures(workerData.pairs);
else if (isMainThread && process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pairs = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const count = Math.max(1, Math.min(8, availableParallelism() - 1, pairs.length));
  await Promise.all(
    Array.from({ length: count }, (_, n) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { pairs: pairs.filter((_, i) => i % count === n) } });
      return new Promise((done, fail) => {
        worker.on("error", fail);
        worker.on("exit", (code) => (code === 0 ? done() : fail(new Error(`worker ended with ${code}`))));
      });
    }),
  );
}
