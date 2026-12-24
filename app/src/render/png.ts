// Writes a picture as PNG (8 bit RGBA, sRGB) without a canvas: a canvas keeps colours multiplied with alpha, so a picture without a background would lose
// its see-through edges. The compression is the platform's own (CompressionStream, zlib format, what a PNG holds).

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.byteLength);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < 8 + data.byteLength; i++) crc = CRC[(crc ^ out[i]!) & 0xff]! ^ (crc >>> 8);
  view.setUint32(8 + data.byteLength, (crc ^ 0xffffffff) >>> 0);
  return out;
}

/** Rows handed to the compressor at once; between two pieces the page can do something else. */
const ROWS_AT_ONCE = 64;

/** rgba: rows from the top, not multiplied with alpha. */
export async function encodePng(width: number, height: number, rgba: Uint8Array | Uint8ClampedArray): Promise<Uint8Array<ArrayBuffer>> {
  const stride = width * 4;
  if (rgba.byteLength !== stride * height) throw new Error(`A picture of ${width} x ${height} pixels has ${stride * height} bytes, not ${rgba.byteLength}.`);
  const packer = new CompressionStream("deflate");
  const packed = new Response(packer.readable).arrayBuffer();
  const writer = packer.writable.getWriter();
  const write = async (): Promise<void> => {
    for (let from = 0; from < height; from += ROWS_AT_ONCE) {
      const rows = Math.min(ROWS_AT_ONCE, height - from);
      const out = new Uint8Array(rows * (stride + 1));
      for (let r = 0; r < rows; r++) {
        const at = (from + r) * stride;
        const to = r * (stride + 1);
        // Filter "up": the difference to the row above, small nearly everywhere in a picture. Above the first row are zeros.
        out[to] = 2;
        for (let i = 0; i < stride; i++) out[to + 1 + i] = rgba[at + i]! - (from + r > 0 ? rgba[at + i - stride]! : 0);
      }
      await writer.write(out);
    }
    await writer.close();
  };
  const [data] = await Promise.all([packed, write()]);
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 6, 0, 0, 0], 8);
  // sRGB, perceptual.
  const parts = [Uint8Array.from(SIGNATURE), chunk("IHDR", header), chunk("sRGB", new Uint8Array([0])), chunk("IDAT", new Uint8Array(data)), chunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
}
