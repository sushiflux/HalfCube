// The last step of the document PDFs (scripts/docs-pdf/compact.mjs) rewrites the container of the file. A small PDF made by hand, with the shapes Chromium
// writes, goes through it; the result is read back here by its own cross-reference stream, and everything in it has to be what went in.
import { deflateSync, inflateSync } from "node:zlib";
import { describe, expect, test } from "vitest";
// @ts-expect-error: plain JavaScript without type declarations
import * as compactModule from "../../../scripts/docs-pdf/compact.mjs";

const { compactPdf, paletteOf } = compactModule as unknown as {
  compactPdf: (input: Uint8Array) => Buffer;
  paletteOf: (raw: Uint8Array, limit: number) => { table: Buffer; indexes: Buffer };
};

const flate = (data: Buffer | string, entries = ""): { dict: string; data: Buffer } => {
  const packed = deflateSync(data, { level: 1 });
  return { dict: `<</Filter /FlateDecode\n${entries}/Length ${packed.length}>>`, data: packed };
};

/** A PDF with one classic cross-reference table, as Chromium prints it. */
function pdf(objects: Record<number, string | { dict: string; data: Buffer }>, trailer = "/Root 1 0 R"): Buffer {
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n%\xd3\xeb\xe9\xe1\n", "latin1")];
  const size = () => parts.reduce((sum, p) => sum + p.length, 0);
  const ids = Object.keys(objects).map(Number);
  const offsets = new Map<number, number>();
  for (const id of ids) {
    const object = objects[id]!;
    offsets.set(id, size());
    if (typeof object === "string") parts.push(Buffer.from(`${id} 0 obj\n${object}\nendobj\n`, "latin1"));
    else parts.push(Buffer.from(`${id} 0 obj\n${object.dict} stream\n`, "latin1"), object.data, Buffer.from("\nendstream\nendobj\n", "latin1"));
  }
  const start = size();
  const count = Math.max(...ids) + 1;
  const rows = Array.from({ length: count }, (_, id) => (offsets.has(id) ? `${String(offsets.get(id)).padStart(10, "0")} 00000 n \n` : "0000000000 65535 f \n"));
  parts.push(Buffer.from(`xref\n0 ${count}\n${rows.join("")}trailer\n<</Size ${count}\n${trailer}>>\nstartxref\n${start}\n%%EOF`, "latin1"));
  return Buffer.concat(parts);
}

/** Reads the compacted file through its cross-reference stream: the text of every object, and the unpacked data of the streams. */
function read(file: Buffer): Map<number, { value: string; raw?: Buffer }> {
  const text = file.toString("latin1");
  const streamAt = (offset: number): { value: string; raw: Buffer } => {
    const head = /^\d+ 0 obj\n([\s\S]*?)\nstream\n/.exec(text.slice(offset))!;
    const from = offset + head[0].length;
    const length = Number(/\/Length (\d+)/.exec(head[1]!)![1]);
    expect(text.slice(from + length, from + length + 10)).toBe("\nendstream");
    const data = file.subarray(from, from + length);
    return { value: head[1]!, raw: head[1]!.includes("/FlateDecode") ? inflateSync(data) : data };
  };
  const table = streamAt(Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)![1]));
  expect(table.value).toContain("/Type /XRef");
  const rows: Buffer[] = [];
  for (let at = 0; at < table.raw.length; at += 8) {
    expect(table.raw[at]).toBe(2);
    rows.push(Buffer.from(table.raw.subarray(at + 1, at + 8).map((v, i) => (v + (rows.at(-1)?.[i] ?? 0)) & 255)));
  }
  const out = new Map<number, { value: string; raw?: Buffer }>();
  rows.forEach((row, id) => {
    if (row[0] === 1) out.set(id, streamAt(row.readUInt32BE(1)));
    if (row[0] !== 2) return;
    const group = streamAt(rows[row.readUInt32BE(1)]!.readUInt32BE(1));
    const first = Number(/\/First (\d+)/.exec(group.value)![1]);
    const body = group.raw.toString("latin1");
    const numbers = body.slice(0, first).trim().split(" ").map(Number);
    const index = row.readUInt16BE(5);
    expect(numbers[index * 2]).toBe(id);
    out.set(id, { value: body.slice(first + numbers[index * 2 + 1]!, index * 2 + 3 < numbers.length ? first + numbers[index * 2 + 3]! : undefined).trim() });
  });
  return out;
}

const picture = (entries: string, seed: number) => flate(Buffer.from(Array.from({ length: 64 * 64 * 3 }, (_, i) => (i + (i >> 6) * seed) & 255)), `/Type /XObject /Subtype /Image /Width 64 /Height 64 /ColorSpace /DeviceRGB /BitsPerComponent 8 ${entries}`);

/** Undoes the PNG row filters, as a reader does for a predictor of 10 and above. */
function unfilter(raw: Buffer, stride: number, bpp: number): Buffer {
  const rows = raw.length / (stride + 1);
  const out = Buffer.alloc(rows * stride);
  for (let y = 0; y < rows; y++) {
    const filter = raw[y * (stride + 1)]!;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp]! : 0;
      const b = y > 0 ? out[(y - 1) * stride + x]! : 0;
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp]! : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      out[y * stride + x] = raw[y * (stride + 1) + 1 + x]! + [0, a, b, (a + b) >> 1, paeth][filter]!;
    }
  }
  return out;
}

describe("compactPdf", () => {
  const page = ".24 0 0 -.24 0 842 cm\nBT\n7.0299835 0 Td <0001> Tj\nET\n1.23456789 2.5 3 4.00049999 5 -.1234567 c\n(1.23456789 c) Tj\n";
  const source = pdf({
    1: "<</Type /Catalog /Pages 2 0 R /Names [(6 0 R) <36203020> 6 0 R]>>",
    2: "<</Type /Pages /Kids [3 0 R] /Count 1>>",
    3: "<</Type /Page /Parent 2 0 R /Contents 4 0 R /Title (a \\) 8 0 R \\\\) /Resources <</XObject <</X5 5 0 R /X6 6 0 R>>>>>>",
    4: flate(page),
    5: picture("/SMask 7 0 R", 3),
    6: picture("/SMask 8 0 R", 3),
    7: { dict: "<</Type /XObject /Subtype /Image /Filter /DCTDecode /Length 4>>", data: Buffer.from([1, 2, 3, 4]) },
    8: { dict: "<</Type /XObject /Subtype /Image /Filter /DCTDecode /Length 4>>", data: Buffer.from([1, 2, 3, 4]) },
    9: picture("", 5),
    10: "[0 1 (not a (nested) end >>) /A#20B true null]",
  });
  const result = compactPdf(source);
  const objects = read(result);

  test("every object is found at its number, small ones word for word", () => {
    expect(result.subarray(0, 9).toString("latin1")).toBe("%PDF-1.5\n");
    expect(objects.get(2)!.value).toBe("<</Type /Pages /Kids [3 0 R] /Count 1>>");
    expect(objects.get(10)!.value).toBe("[0 1 (not a (nested) end >>) /A#20B true null]");
  });

  test("equal pictures are kept once, also when only their equal masks had different numbers; texts that look like a reference stay", () => {
    expect([...objects.keys()].filter((id) => [5, 6, 7, 8].includes(id))).toEqual([5, 7]);
    expect(objects.get(5)!.value).toContain("/SMask 7 0 R");
    expect(objects.get(3)!.value).toBe("<</Type /Page /Parent 2 0 R /Contents 4 0 R /Title (a \\) 8 0 R \\\\) /Resources <</XObject <</X5 5 0 R /X6 5 0 R>>>>>>");
    expect(objects.get(1)!.value).toBe("<</Type /Catalog /Pages 2 0 R /Names [(6 0 R) <36203020> 5 0 R]>>");
    expect(objects.get(9)!.value).toContain("/Subtype /Image");
  });

  test("a picture keeps every value, a JPEG every byte", () => {
    for (const [id, seed] of [[5, 3], [9, 5]] as const) {
      const object = objects.get(id)!;
      const before = Buffer.from(Array.from({ length: 64 * 64 * 3 }, (_, i) => (i + (i >> 6) * seed) & 255));
      const after = object.value.includes("/Predictor 15") ? unfilter(object.raw!, 64 * 3, 3) : object.raw!;
      expect(after.equals(before)).toBe(true);
    }
    expect([...objects.get(7)!.raw!]).toEqual([1, 2, 3, 4]);
  });

  test("only the points of lines and boxes are rounded, texts and their places are not", () => {
    expect(objects.get(4)!.raw!.toString("latin1")).toBe(page.replace("1.23456789 2.5 3 4.00049999 5 -.1234567 c", "1.235 2.5 3 4 5 -0.123 c"));
  });

  test("a file it does not know is refused, never written damaged", () => {
    expect(() => compactPdf(result)).toThrow(/Querverweistabelle/);
    expect(() => compactPdf(pdf({ 1: "<<>>" }, "/Root 1 0 R /Encrypt 1 0 R"))).toThrow(/unverschlüsselt/);
    expect(() => compactPdf(Buffer.from("no pdf"))).toThrow(/Querverweistabelle/);
  });
});

describe("paletteOf", () => {
  test("keeps the frequent colours exactly and stays within the limit", () => {
    // Mostly white and one dark "letter" colour, then many single shades.
    const pixels = [...Array<number[]>(5000).fill([255, 255, 255]), ...Array<number[]>(1000).fill([15, 29, 42])];
    for (let i = 0; i < 600; i += 1) pixels.push([i % 256, (i >> 2) % 256, 128]);
    const { table, indexes } = paletteOf(Uint8Array.from(pixels.flat()), 16);
    expect(table.length / 3).toBeLessThanOrEqual(16);
    const colourAt = (pixel: number) => [...table.subarray(indexes[pixel]! * 3, indexes[pixel]! * 3 + 3)];
    expect(colourAt(0)).toEqual([255, 255, 255]);
    expect(colourAt(5000)).toEqual([15, 29, 42]);
  });
});
