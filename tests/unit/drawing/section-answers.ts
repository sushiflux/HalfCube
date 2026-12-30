// A small section written by hand in exactly the form of the protocol (drawingSectionResult with its payload), and read back like one of the engine: a cabinet corner of
// a side panel and a board, cut along the axis of the dowel that joins them. Test help only.
import { readSection, type FlatCurve, type LineClass, type SectionLines } from "../../../app/src/drawing/curves.ts";
import type { ShownBody } from "../../../app/src/drawing/types.ts";
import type { DrawingSectionResult } from "../../../app/src/engine/generated/protocol.ts";

export interface WrittenLine {
  readonly curve: FlatCurve;
  readonly class: LineClass;
  readonly visible?: false;
  readonly entry: number;
  readonly name: string;
}
export interface WrittenArea {
  readonly entry: number;
  readonly border: readonly FlatCurve[];
}

export const CODES = { point: 0, line: 1, circle: 2, arc: 3, ellipse: 4, ellipseArc: 5, spline: 6 } as const;
export const CLASSES = { sharp: 0, smooth: 1, outline: 2, cut: 3, break: 4 } as const;

export function numbersOf(c: FlatCurve): number[] {
  const p = (q: { x: number; y: number }) => [q.x, q.y];
  switch (c.kind) {
    case "point":
      return p(c.at);
    case "line":
      return [...p(c.start), ...p(c.end)];
    case "circle":
      return [...p(c.center), c.radius];
    case "arc":
      return [...p(c.center), c.radius, ...p(c.start), ...p(c.end)];
    case "ellipse":
      return [...p(c.center), ...p(c.major), c.longRadius, c.shortRadius];
    case "ellipseArc":
      return [...p(c.center), ...p(c.major), c.longRadius, c.shortRadius, ...p(c.start), ...p(c.end)];
    case "spline":
      return [c.degree, c.periodic ? 1 : 0, c.poles.length, c.knots.length, ...c.poles.flatMap(p), ...c.weights, ...c.knots, ...c.multiplicities];
  }
}

export function writtenSection(box: { minU: number; minV: number; maxU: number; maxV: number }, lines: readonly WrittenLine[], areas: readonly WrittenArea[], covers: readonly WrittenArea[] = []): { message: DrawingSectionResult; payload: ArrayBuffer } {
  const names: string[] = [], numbers: number[] = [];
  const row = (l: WrittenLine): number[] => {
    if (!names.includes(l.name)) names.push(l.name);
    const own = numbersOf(l.curve), from = numbers.length;
    numbers.push(...own);
    return [CODES[l.curve.kind], CLASSES[l.class], l.visible === false ? 0 : 1, l.entry, names.indexOf(l.name), from, own.length];
  };
  const table = lines.flatMap(row), borders: number[] = [];
  const listed = (list: readonly WrittenArea[]) =>
    list.map((a) => {
      const from = borders.length / 7;
      for (const curve of a.border) borders.push(...row({ curve, class: "cut", entry: a.entry, name: "border" }));
      return { entry: a.entry, from, count: a.border.length };
    });
  const [cut, hidden] = [listed(areas), listed(covers)];
  const at = Math.ceil(((table.length + borders.length) * 4) / 8) * 8, payload = new ArrayBuffer(at + numbers.length * 8);
  new Uint32Array(payload, 0, table.length + borders.length).set([...table, ...borders]);
  new Float64Array(payload, at).set(numbers);
  const message: DrawingSectionResult = {
    type: "drawingSectionResult",
    replyTo: 1,
    revision: 1,
    bodies: [],
    names,
    view: { trust: "exact", doubts: [], leftOut: [], box, count: lines.length, table: { offset: 0, byteLength: table.length * 4 }, numbers: { offset: at, byteLength: numbers.length * 8 }, timeMs: 1 },
    borders: { offset: table.length * 4, byteLength: borders.length * 4 },
    areas: cut,
    covers: hidden,
    timeMs: 1,
  };
  return { message, payload };
}

/** The straight lines around corners. */
export const polygon = (...corners: readonly (readonly [number, number])[]): FlatCurve[] =>
  corners.map(([x, y], i) => {
    const [u, v] = corners[(i + 1) % corners.length]!;
    return { kind: "line", start: { x, y }, end: { x: u, y: v } };
  });

export const CORNER_BODIES: readonly ShownBody[] = [
  { body: "b1", path: [], name: "Seite" },
  { body: "b2", path: [], name: "Boden" },
  { body: "b3", path: [], name: "Dübel" },
];
export const CORNER_BOX = { minU: 0, minV: 0, maxU: 219, maxV: 160 };

const panel = polygon([0, 0], [19, 0], [19, 5.5], [7, 5.5], [7, 13.5], [19, 13.5], [19, 160], [0, 160]);
const board = polygon([19, 0], [219, 0], [219, 19], [19, 19], [19, 13.5], [39, 13.5], [39, 5.5], [19, 5.5]);
const dowel = polygon([7, 5.5], [37, 5.5], [37, 13.5], [7, 13.5]);

/** Seen from the front, x to the right and z up: a panel of 19 mm, a board of 200 mm beside its foot, and a dowel of 8 × 30 mm in a hole that is 2 mm too deep in the board. */
export const cornerAnswer = () =>
  writtenSection(
    CORNER_BOX,
    [
      ...panel.map((curve, i): WrittenLine => ({ curve, class: "cut", entry: 0, name: `f1:side${i}` })),
      ...board.map((curve, i): WrittenLine => ({ curve, class: "cut", entry: 1, name: `f2:side${i}` })),
      ...dowel.map((curve, i): WrittenLine => ({ curve, class: i % 2 ? "sharp" : "outline", entry: 2, name: `f3:${i}` })),
    ],
    [{ entry: 0, border: panel }, { entry: 1, border: board }],
    [{ entry: 2, border: dowel }],
  );

export function cornerSection(): SectionLines {
  const { message, payload } = cornerAnswer();
  return readSection(message, payload);
}
