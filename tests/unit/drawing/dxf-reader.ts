// The way back for the DXF tests: a small reader of the files the writer makes, strict about their form, and the measures the tests take on the result.
import type { FlatCurve, FlatPoint, LineClass, SplineCurve, ViewLine } from "../../../app/src/drawing/curves.ts";

export type Read =
  | { readonly kind: "LINE"; readonly layer: string; readonly a: FlatPoint; readonly b: FlatPoint; readonly raw: readonly string[] }
  | { readonly kind: "CIRCLE"; readonly layer: string; readonly center: FlatPoint; readonly radius: number }
  | { readonly kind: "ARC"; readonly layer: string; readonly center: FlatPoint; readonly radius: number; readonly from: number; readonly to: number }
  | { readonly kind: "POLYLINE"; readonly layer: string; readonly points: readonly FlatPoint[]; readonly closed: boolean };

export interface Drawing {
  readonly entities: readonly Read[];
  readonly layers: readonly string[];
  readonly low: FlatPoint;
  readonly high: FlatPoint;
}

/** Group codes whose values are whole numbers; every other number has to have a decimal point. */
const WHOLE = new Set([62, 66, 70, 72, 73]);
const TEXT = new Set([0, 2, 3, 6, 8, 9, 1]);

interface Group {
  readonly code: number;
  readonly value: string;
}

export function readDxf(bytes: Uint8Array): Drawing {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (!/^[\x20-\x7e\r\n]*$/.test(text)) throw new Error("not plain ASCII");
  const rows = text.split("\r\n");
  if (rows.pop() !== "" || rows.length % 2 !== 0) throw new Error("not pairs of lines");
  const groups: Group[] = [];
  for (let i = 0; i < rows.length; i += 2) {
    const code = Number(rows[i]);
    const value = rows[i + 1]!;
    if (!/^\d+$/.test(rows[i]!)) throw new Error(`group code ${rows[i]}`);
    if (WHOLE.has(code)) {
      if (!/^\d+$/.test(value)) throw new Error(`${code}: whole number expected, got ${value}`);
    } else if (!TEXT.has(code) && !/^-?\d+\.\d+$/.test(value)) throw new Error(`${code}: number with a decimal point expected, got ${value}`);
    groups.push({ code, value });
  }
  const last = groups[groups.length - 1];
  if (last?.code !== 0 || last.value !== "EOF") throw new Error("no EOF");

  // Records: each starts with a group 0.
  const records: Group[][] = [];
  for (const g of groups) {
    if (g.code === 0) records.push([g]);
    else records[records.length - 1]!.push(g);
  }
  const value = (r: readonly Group[], code: number): string => {
    const found = r.find((g) => g.code === code);
    if (!found) throw new Error(`group ${code} is missing in ${r[0]!.value}`);
    return found.value;
  };
  const num = (r: readonly Group[], code: number) => Number(value(r, code));
  const at = (r: readonly Group[], code: number): FlatPoint => ({ x: num(r, code), y: num(r, code + 10) });

  const header = records.find((r) => r.some((g) => g.code === 2 && g.value === "HEADER"))!;
  const variable = (name: string): FlatPoint => {
    const from = header.findIndex((g) => g.code === 9 && g.value === name);
    return at(header.slice(from), 10);
  };

  const entities: Read[] = [];
  const layers: string[] = [];
  let section = "";
  for (let i = 0; i < records.length; i++) {
    const r = records[i]!;
    const kind = r[0]!.value;
    if (kind === "SECTION") section = value(r, 2);
    else if (kind === "ENDSEC") section = "";
    else if (kind === "LAYER" && section === "TABLES") layers.push(value(r, 2));
    else if (section !== "ENTITIES") continue;
    else {
      const layer = value(r, 8);
      if (!layers.includes(layer)) throw new Error(`layer ${layer} is not in the table`);
      if (kind === "LINE") entities.push({ kind, layer, a: at(r, 10), b: at(r, 11), raw: [value(r, 10), value(r, 20), value(r, 11), value(r, 21)] });
      else if (kind === "CIRCLE") entities.push({ kind, layer, center: at(r, 10), radius: num(r, 40) });
      else if (kind === "ARC") entities.push({ kind, layer, center: at(r, 10), radius: num(r, 40), from: num(r, 50), to: num(r, 51) });
      else if (kind === "POLYLINE") {
        const points: FlatPoint[] = [];
        for (i++; records[i]![0]!.value === "VERTEX"; i++) points.push(at(records[i]!, 10));
        if (records[i]![0]!.value !== "SEQEND") throw new Error("no SEQEND");
        entities.push({ kind, layer, points, closed: value(r, 70) === "1" });
      } else throw new Error(`unknown entity ${kind}`);
    }
  }
  return { entities, layers, low: variable("$EXTMIN"), high: variable("$EXTMAX") };
}

export const onArc = (center: FlatPoint, radius: number, degrees: number): FlatPoint => ({
  x: center.x + radius * Math.cos((degrees * Math.PI) / 180),
  y: center.y + radius * Math.sin((degrees * Math.PI) / 180),
});

export const sweepOf = (from: number, to: number): number => (((to - from) % 360) + 360) % 360;

const between = (p: FlatPoint, a: FlatPoint, b: FlatPoint): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const square = dx * dx + dy * dy;
  const t = square === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / square));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
};

export const segmentsOf = (points: readonly FlatPoint[], closed: boolean): [FlatPoint, FlatPoint][] =>
  points.slice(closed ? 0 : 1).map((p, i): [FlatPoint, FlatPoint] => (closed ? [p, points[(i + 1) % points.length]!] : [points[i]!, p]));

/** How far p is from what is written. */
export function away(p: FlatPoint, entities: readonly Read[]): number {
  let best = Infinity;
  for (const e of entities) {
    if (e.kind === "LINE") best = Math.min(best, between(p, e.a, e.b));
    else if (e.kind === "POLYLINE") for (const [a, b] of segmentsOf(e.points, e.closed)) best = Math.min(best, between(p, a, b));
    else {
      const round = Math.abs(Math.hypot(p.x - e.center.x, p.y - e.center.y) - e.radius);
      const angle = (Math.atan2(p.y - e.center.y, p.x - e.center.x) * 180) / Math.PI;
      if (e.kind === "CIRCLE" || sweepOf(e.from, angle) <= sweepOf(e.from, e.to)) best = Math.min(best, round);
      else for (const end of [e.from, e.to]) best = Math.min(best, Math.hypot(p.x - onArc(e.center, e.radius, end).x, p.y - onArc(e.center, e.radius, end).y));
    }
  }
  return best;
}

/** Points along what is written. */
export function walk(e: Read, count = 24): FlatPoint[] {
  if (e.kind === "LINE") return Array.from({ length: count + 1 }, (_, i) => ({ x: e.a.x + ((e.b.x - e.a.x) * i) / count, y: e.a.y + ((e.b.y - e.a.y) * i) / count }));
  if (e.kind === "POLYLINE") return segmentsOf(e.points, e.closed).flatMap(([a, b]) => [a, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, b]);
  const from = e.kind === "ARC" ? e.from : 0;
  const sweep = e.kind === "ARC" ? sweepOf(e.from, e.to) : 360;
  return Array.from({ length: count + 1 }, (_, i) => onArc(e.center, e.radius, from + (sweep * i) / count));
}

export const line = (curve: FlatCurve, lineClass: LineClass = "sharp", visible = true, name = "e1", entry = 0): ViewLine => ({ curve, class: lineClass, visible, entry, name });

export const straight = (ax: number, ay: number, bx: number, by: number, lineClass: LineClass = "sharp", visible = true, name = "e1"): ViewLine =>
  line({ kind: "line", start: { x: ax, y: ay }, end: { x: bx, y: by } }, lineClass, visible, name);

/** De Boor, for a spline that is not periodic: the truth the polyline is held to. */
export function splineAt(s: SplineCurve): (t: number) => FlatPoint {
  const flat = s.knots.flatMap((k, i) => Array<number>(s.multiplicities[i]!).fill(k));
  const p = s.degree;
  const low = flat[p]!;
  const high = flat[s.poles.length]!;
  return (share) => {
    const u = low + (high - low) * share;
    let k = p;
    while (k < s.poles.length - 1 && flat[k + 1]! <= u) k++;
    const d = Array.from({ length: p + 1 }, (_, j) => {
      const i = k - p + j;
      return [s.poles[i]!.x * s.weights[i]!, s.poles[i]!.y * s.weights[i]!, s.weights[i]!];
    });
    for (let r = 1; r <= p; r++)
      for (let j = p; j >= r; j--) {
        const i = k - p + j;
        const a = (u - flat[i]!) / (flat[i + p - r + 1]! - flat[i]!);
        d[j] = d[j]!.map((v, n) => (1 - a) * d[j - 1]![n]! + a * v);
      }
    return { x: d[p]![0]! / d[p]![2]!, y: d[p]![1]! / d[p]![2]! };
  };
}
