// Reads back what app/src/drawing/pdf writes, for its tests: the objects through the table of positions (so a wrong position shows), the streams unpacked, the
// painted paths of a page with their width and dash, and the text through the ToUnicode tables, the way a reader finds it.
import { unzlibSync } from "fflate";

export interface PdfObject {
  readonly dictionary: string;
  /** Unpacked; a JPEG stays as it is. */
  readonly stream?: Uint8Array;
}

const latin1 = (bytes: Uint8Array): string => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");

export function readObjects(pdf: Uint8Array): { objects: Map<number, PdfObject>; trailer: string } {
  const text = latin1(pdf);
  if (!text.startsWith("%PDF-1.7\n") || !text.endsWith("%%EOF\n")) throw new Error("not the frame of a PDF");
  const xref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)![1]);
  const head = /^xref\n0 (\d+)\n/.exec(text.slice(xref, xref + 40));
  if (!head) throw new Error("startxref does not point at the table");
  const table = text.slice(xref + head[0].length);
  const objects = new Map<number, PdfObject>();
  for (let id = 1; id < Number(head[1]); id++) {
    const offset = Number(table.slice(id * 20, id * 20 + 10));
    const intro = `${id} 0 obj\n`;
    if (!text.startsWith(intro, offset)) throw new Error(`object ${id} is not where the table says`);
    const from = offset + intro.length;
    const mark = text.indexOf("\nstream\n", from);
    const end = text.indexOf("\nendobj\n", from);
    if (mark < 0 || mark > end) {
      objects.set(id, { dictionary: text.slice(from, end) });
      continue;
    }
    const dictionary = text.slice(from, mark);
    const length = Number(/\/Length (\d+)/.exec(dictionary)![1]);
    const raw = pdf.subarray(mark + 8, mark + 8 + length);
    if (!text.startsWith("\nendstream\nendobj\n", mark + 8 + length)) throw new Error(`the length of stream ${id} is wrong`);
    objects.set(id, { dictionary, stream: dictionary.includes("/FlateDecode") ? unzlibSync(raw) : raw });
  }
  return { objects, trailer: table.slice(Number(head[1]) * 20) };
}

export type Point = readonly [number, number];
export type Matrix = readonly [number, number, number, number, number, number];

export interface Segment {
  readonly from: Point;
  /** Empty for a straight line, else the two control points. */
  readonly controls: readonly Point[];
  readonly to: Point;
}

export interface Painted {
  readonly op: "S" | "f";
  readonly segments: Segment[];
  readonly width: number;
  readonly dash: number[];
}

export interface Run {
  readonly font: string;
  readonly size: number;
  readonly matrix: Matrix;
  readonly text: string;
}

export interface PageContent {
  readonly media: number[];
  readonly content: string;
  /** In the coordinates the scene uses (mm, y down): the transforms inside the page are applied, the one of the page itself is not. */
  readonly painted: Painted[];
  readonly runs: Run[];
  readonly images: { name: string; matrix: Matrix }[];
}

const apply = (m: Matrix, x: number, y: number): Point => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

export function readPages(pdf: Uint8Array): PageContent[] {
  const { objects } = readObjects(pdf);
  const all = [...objects.values()];
  const kids = /\/Kids \[([^\]]*)\]/.exec(all.find((o) => o.dictionary.includes("/Type /Pages"))!.dictionary)![1]!;
  return [...kids.matchAll(/(\d+) 0 R/g)].map((kid) => {
    const page = objects.get(Number(kid[1]))!.dictionary;
    const unicode = new Map<string, Map<number, string>>();
    for (const [, name, id] of page.matchAll(/\/(F\d) (\d+) 0 R/g)) {
      const map = objects.get(Number(/\/ToUnicode (\d+) 0 R/.exec(objects.get(Number(id))!.dictionary)![1]))!;
      const glyphs = new Map<number, string>();
      for (const [, glyph, hex] of latin1(map.stream!).matchAll(/<([0-9a-f]{4})> <((?:[0-9a-f]{4}){1,2})>/g)) {
        const units = hex!.match(/..../g)!.map((u) => parseInt(u, 16));
        glyphs.set(parseInt(glyph!, 16), String.fromCharCode(...units));
      }
      unicode.set(name!, glyphs);
    }
    const content = latin1(objects.get(Number(/\/Contents (\d+) 0 R/.exec(page)![1]))!.stream!);
    return { media: /\/MediaBox \[([^\]]*)\]/.exec(page)![1]!.split(" ").map(Number), content, ...interpret(content, unicode) };
  });
}

function interpret(content: string, unicode: Map<string, Map<number, string>>): Omit<PageContent, "media" | "content"> {
  const painted: Painted[] = [];
  const runs: Run[] = [];
  const images: { name: string; matrix: Matrix }[] = [];
  let state = { matrix: [1, 0, 0, 1, 0, 0] as Matrix, width: 1, dash: [] as number[] };
  const stack: (typeof state)[] = [];
  let segments: Segment[] = [];
  let at: Point = [0, 0];
  let start: Point = [0, 0];
  let font = "";
  let size = 0;
  let textMatrix: Matrix = [1, 0, 0, 1, 0, 0];
  let first = true;
  const operands: string[] = [];
  const num = (): number[] => operands.map(Number);
  const tokens = content.match(/\[[^\]]*\]|<[0-9a-f]*>|[^\s[\]<>]+/g) ?? [];
  for (const token of tokens) {
    if (/^(-?\d|\[|<|\/)/.test(token)) {
      operands.push(token);
      continue;
    }
    const m = state.matrix;
    if (token === "cm") {
      // The first one turns millimetres with y down into the points of the page; everything is read in millimetres.
      if (!first) {
        const [a, b, c, d, e, f] = num() as unknown as [number, number, number, number, number, number];
        const [x, y] = apply(m, e, f);
        state = { ...state, matrix: [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, x, y] };
      }
      first = false;
    } else if (token === "q") stack.push({ ...state });
    else if (token === "Q") state = stack.pop()!;
    else if (token === "w") state.width = num()[0]!;
    else if (token === "d") state.dash = operands[0]!.slice(1, -1).split(" ").filter(Boolean).map(Number);
    else if (token === "m") {
      at = start = apply(m, num()[0]!, num()[1]!);
    } else if (token === "l" || token === "c") {
      const v = num();
      const points = Array.from({ length: v.length / 2 }, (_, i) => apply(m, v[2 * i]!, v[2 * i + 1]!));
      const to = points.pop()!;
      segments.push({ from: at, controls: points, to });
      at = to;
    } else if (token === "h") {
      if (at[0] !== start[0] || at[1] !== start[1]) segments.push({ from: at, controls: [], to: start });
      at = start;
    } else if (token === "re") {
      const [x, y, w, h] = num() as [number, number, number, number];
      const c = [apply(m, x, y), apply(m, x + w, y), apply(m, x + w, y + h), apply(m, x, y + h)];
      c.forEach((from, i) => segments.push({ from, controls: [], to: c[(i + 1) % 4]! }));
    } else if (token === "S" || token === "f") {
      painted.push({ op: token, segments, width: state.width, dash: state.dash });
      segments = [];
    } else if (token === "Tf") {
      font = operands[0]!.slice(1);
      size = Number(operands[1]);
    } else if (token === "Tm") textMatrix = num() as unknown as Matrix;
    else if (token === "Tj") {
      const text = operands[0]!.slice(1, -1).match(/..../g)!.map((g) => unicode.get(font)!.get(parseInt(g, 16))!).join("");
      runs.push({ font, size, matrix: textMatrix, text });
    } else if (token === "Do") images.push({ name: operands[0]!.slice(1), matrix: m });
    operands.length = 0;
  }
  return { painted, runs, images };
}
