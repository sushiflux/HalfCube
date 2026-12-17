// Makes a PDF printed by Chromium smaller without changing anything in it. Chromium writes every object on its own and
// uncompressed (a tagged manual has tens of thousands of structure elements), a plain-text cross-reference table, the
// streams with a fast compression and the same picture once per use. This rewrites the file container only:
//
//   - objects without a stream go into compressed object streams, the cross-reference table becomes a stream (PDF 1.5)
//   - Flate streams are compressed again at the highest level; pictures also with the PNG row filters
//   - streams with the same content are kept once
//   - the points of drawn lines and boxes keep three decimals (well below a thousandth of a millimetre)
//
// No picture is encoded again with loss, no text, tag, link or bookmark changes. The input must have one classic
// cross-reference table (what Chromium writes); anything else is an error, never a silently damaged file.
import { createHash } from "node:crypto";
import { deflateSync, inflateSync } from "node:zlib";

const LEVEL = { level: 9, memLevel: 9 };
/** Objects per object stream: large enough to compress well, small enough to open a page quickly. */
const GROUP = 200;

const isSpace = (c) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;

/** The position behind the string, dictionary, array, name or number that starts at `at` (Latin-1 text of the file). */
function skipValue(text, at) {
  let i = at;
  while (isSpace(text.charCodeAt(i))) i += 1;
  let depth = 0;
  for (;;) {
    if (i >= text.length) throw new Error("PDF: ein Objekt endet nicht.");
    const c = text[i];
    if (c === "(") {
      let open = 0;
      for (; i < text.length; i += 1) {
        if (text[i] === "\\") i += 1;
        else if (text[i] === "(") open += 1;
        else if (text[i] === ")" && (open -= 1) === 0) break;
      }
      i += 1;
    } else if (text.startsWith("<<", i) || c === "[") {
      depth += 1;
      i += c === "[" ? 1 : 2;
      continue;
    } else if (text.startsWith(">>", i) || c === "]") {
      depth -= 1;
      i += c === "]" ? 1 : 2;
    } else if (c === "<") {
      i = text.indexOf(">", i) + 1;
    } else if (isSpace(text.charCodeAt(i))) {
      i += 1;
      continue;
    } else {
      i += 1;
      while (i < text.length && !/[\s<>[\]()/%\0]/.test(text[i])) i += 1;
    }
    if (depth === 0) return i;
  }
}

/** Calls `change` for everything outside of strings, so a reference-like text inside a string stays as it is. */
function outsideStrings(text, change) {
  let out = "";
  let from = 0;
  for (let i = 0; i < text.length; i += 1) {
    const literal = text[i] === "(";
    const hex = text[i] === "<" && text[i + 1] !== "<" && text[i - 1] !== "<";
    if (!literal && !hex) continue;
    const end = skipValue(text, i);
    out += change(text.slice(from, i)) + text.slice(i, end);
    from = end;
    i = end - 1;
  }
  return out + change(text.slice(from));
}

const numberOf = (dict, key) => {
  const match = new RegExp(`/${key}\\s+(\\d+)(?!\\s+\\d+\\s+R)`).exec(dict);
  return match ? Number(match[1]) : undefined;
};

function readObjects(bytes, text) {
  const start = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text.slice(-64))?.[1] ?? Number.NaN);
  if (!text.startsWith("%PDF-1.") || !text.startsWith("xref", start)) throw new Error("PDF: keine einfache Querverweistabelle gefunden.");
  const trailerAt = text.indexOf("trailer", start);
  const trailer = text.slice(trailerAt + 7, text.lastIndexOf("startxref")).trim();
  if (/\/(Prev|XRefStm|Encrypt)\b/.test(trailer)) throw new Error("PDF: nur eine einzelne, unverschlüsselte Querverweistabelle wird unterstützt.");
  const lines = text.slice(start + 4, trailerAt).trim().split(/\r\n|\n|\r/);
  const offsets = new Map();
  for (let line = 0; line < lines.length; ) {
    const [first, count] = lines[line].trim().split(/\s+/).map(Number);
    for (let i = 0; i < count; i += 1) {
      const [offset, generation, kind] = lines[line + 1 + i].trim().split(/\s+/);
      if (kind !== "n") continue;
      if (Number(generation) !== 0) throw new Error("PDF: Objekte mit einer anderen Generation als 0 werden nicht unterstützt.");
      offsets.set(first + i, Number(offset));
    }
    line += 1 + count;
  }
  const objects = new Map();
  for (const [id, offset] of offsets) {
    const head = `${id} 0 obj`;
    if (!text.startsWith(head, offset)) throw new Error(`PDF: Objekt ${id} steht nicht an seiner Stelle.`);
    const from = offset + head.length;
    const end = skipValue(text, from);
    const value = text.slice(from, end).trim();
    const stream = /^\s*stream(\r\n|\n)/.exec(text.slice(end, end + 32));
    objects.set(id, stream ? { value, dataAt: end + stream[0].length } : { value });
  }
  for (const [id, object] of objects) {
    if (object.dataAt === undefined) continue;
    const reference = /\/Length\s+(\d+)\s+0\s+R/.exec(object.value);
    const length = reference ? Number(objects.get(Number(reference[1]))?.value) : numberOf(object.value, "Length");
    if (!Number.isInteger(length)) throw new Error(`PDF: die Länge des Datenstroms ${id} fehlt.`);
    object.data = bytes.subarray(object.dataAt, object.dataAt + length);
    if (!/^\s*endstream/.test(text.slice(object.dataAt + length, object.dataAt + length + 12))) throw new Error(`PDF: der Datenstrom ${id} endet nicht an seiner Stelle.`);
    object.value = object.value.replace(/\/Length\s+\d+(\s+\d+\s+R)?/, "").trim();
  }
  return { objects, trailer };
}

/** The rows of a picture with the PNG filter that gives the smallest sum of differences (the usual choice of PNG writers). */
function pngRows(raw, stride, bpp) {
  const rows = raw.length / stride;
  const out = Buffer.alloc(rows * (stride + 1));
  const tries = [0, 1, 2, 3, 4].map(() => Buffer.alloc(stride));
  for (let y = 0; y < rows; y += 1) {
    const at = y * stride;
    const sums = [0, 0, 0, 0, 0];
    for (let x = 0; x < stride; x += 1) {
      const value = raw[at + x];
      const a = x >= bpp ? raw[at + x - bpp] : 0;
      const b = y > 0 ? raw[at + x - stride] : 0;
      const c = x >= bpp && y > 0 ? raw[at + x - stride - bpp] : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      const guesses = [0, a, b, (a + b) >> 1, paeth];
      for (let f = 0; f < 5; f += 1) {
        const d = (value - guesses[f]) & 255;
        tries[f][x] = d;
        sums[f] += d < 128 ? d : 256 - d;
      }
    }
    const best = sums.indexOf(Math.min(...sums));
    out[y * (stride + 1)] = best;
    tries[best].copy(out, y * (stride + 1) + 1);
  }
  return out;
}

/**
 * The page drawing with at most three decimals in its path points: Chromium draws every rounded box with dozens of short curves and writes up to nine
 * digits per number. Text positions stay as they are.
 */
function roundPaths(raw) {
  const short = (number) => String(Math.round(Number(number) * 1000) / 1000);
  const lines = raw.toString("latin1").split("\n");
  return Buffer.from(lines.map((line) => (/^[-\d. ]+ (?:c|l|m|re)$/.test(line) ? line.replace(/-?\d*\.\d{4,}/g, short) : line)).join("\n"), "latin1");
}

/** Compresses a Flate stream again; keeps the old data when that is not smaller. Other filters (JPEG) are never touched. */
function recompress(object) {
  if (!/\/Filter\s*\/FlateDecode\b/.test(object.value) || /\/DecodeParms\b/.test(object.value)) return;
  let raw = inflateSync(object.data);
  // Only a page's content stream has nothing in its dictionary but the length and the filter, and starts with the page's scale.
  if (/^<<\s*\/Filter\s*\/FlateDecode\s*>>$/.test(object.value) && /^[-\d. ]+ cm\n/.test(raw.toString("latin1", 0, 80))) raw = roundPaths(raw);
  const plain = deflateSync(raw, LEVEL);
  if (plain.length < object.data.length) object.data = plain;
  if (!/\/Subtype\s*\/Image\b/.test(object.value) || numberOf(object.value, "BitsPerComponent") !== 8) return;
  const colors = /\/ColorSpace\s*\/DeviceRGB\b/.test(object.value) ? 3 : /\/ColorSpace\s*\/DeviceGray\b/.test(object.value) ? 1 : 0;
  const columns = numberOf(object.value, "Width");
  if (colors === 0 || raw.length !== columns * colors * numberOf(object.value, "Height")) return;
  const filtered = deflateSync(pngRows(raw, columns * colors, colors), LEVEL);
  if (filtered.length >= object.data.length) return;
  object.data = filtered;
  object.value = object.value.replace(/>>$/, `/DecodeParms <</Predictor 15 /Colors ${colors} /Columns ${columns}>>>>`);
}

/** Streams with the same dictionary and data: every reference goes to the first one. Repeated, because equal pictures may differ only in the mask they name. */
function mergeEqualStreams(objects) {
  for (;;) {
    const first = new Map();
    const moved = new Map();
    for (const [id, object] of objects) {
      if (!object.data) continue;
      const key = createHash("sha256").update(object.value, "latin1").update("\0").update(object.data).digest("hex");
      if (first.has(key)) moved.set(id, first.get(key));
      else first.set(key, id);
    }
    if (moved.size === 0) return;
    for (const id of moved.keys()) objects.delete(id);
    for (const object of objects.values()) {
      object.value = outsideStrings(object.value, (part) => part.replace(/\b(\d+) 0 R\b/g, (all, id) => (moved.has(Number(id)) ? `${moved.get(Number(id))} 0 R` : all)));
    }
  }
}

/** @param {Uint8Array} input a PDF as Chromium prints it @returns {Buffer} the same document in a smaller file */
export function compactPdf(input) {
  const bytes = Buffer.from(input);
  const { objects, trailer } = readObjects(bytes, bytes.toString("latin1"));
  for (const object of objects.values()) if (object.data) recompress(object);
  mergeEqualStreams(objects);

  const parts = [Buffer.from("%PDF-1.5\n%\xd3\xeb\xe9\xe1\n", "latin1")];
  let position = parts[0].length;
  const entries = new Map();
  const write = (id, dict, data) => {
    const head = Buffer.from(`${id} 0 obj\n${dict.replace(/>>$/, `/Length ${data.length}>>`)}\nstream\n`, "latin1");
    const tail = Buffer.from("\nendstream\nendobj\n", "latin1");
    entries.set(id, [1, position, 0]);
    parts.push(head, data, tail);
    position += head.length + data.length + tail.length;
  };
  for (const [id, object] of objects) if (object.data) write(id, object.value, object.data);

  let next = Math.max(...objects.keys()) + 1;
  const small = [...objects].filter(([, object]) => !object.data);
  for (let from = 0; from < small.length; from += GROUP) {
    const group = small.slice(from, from + GROUP);
    let index = "";
    let body = "";
    group.forEach(([id, object], i) => {
      index += `${id} ${body.length} `;
      body += `${object.value}\n`;
      entries.set(id, [2, next, i]);
    });
    write(next, `<</Type /ObjStm /N ${group.length} /First ${index.length} /Filter /FlateDecode>>`, deflateSync(Buffer.from(index + body, "latin1"), LEVEL));
    next += 1;
  }

  const size = next + 1;
  const startxref = position;
  entries.set(next, [1, position, 0]);
  const table = Buffer.alloc(size * 7);
  for (let id = 0; id < size; id += 1) {
    const [kind, where, index] = entries.get(id) ?? [0, 0, id === 0 ? 65535 : 0];
    table.writeUInt8(kind, id * 7);
    table.writeUInt32BE(where, id * 7 + 1);
    table.writeUInt16BE(index, id * 7 + 5);
  }
  const rest = trailer.replace(/^<</, "").replace(/>>$/, "").replace(/\/Size\s+\d+/, "").trim();
  write(next, `<</Type /XRef /Size ${size} /W [1 4 2] /Filter /FlateDecode /DecodeParms <</Predictor 12 /Columns 7>> ${rest}>>`, deflateSync(upRows(table, 7), LEVEL));
  parts.push(Buffer.from(`startxref\n${startxref}\n%%EOF\n`, "latin1"));
  return Buffer.concat(parts);
}

/** Every row as the difference to the row above (PNG filter 2). */
function upRows(raw, stride) {
  const out = Buffer.alloc((raw.length / stride) * (stride + 1));
  for (let y = 0; y * stride < raw.length; y += 1) {
    out[y * (stride + 1)] = 2;
    for (let x = 0; x < stride; x += 1) out[y * (stride + 1) + 1 + x] = (raw[y * stride + x] - (y > 0 ? raw[(y - 1) * stride + x] : 0)) & 255;
  }
  return out;
}
