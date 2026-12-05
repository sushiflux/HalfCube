// A sketch with a mirror line and the helpers the tests of mirrored and patterned elements share: opening an editor, adding splines, mirrors
// and patterns, and the checks the engine makes of a copy (it must be built like its source).
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Quantity, SketchData, SketchSpline } from "../../../app/src/document/types.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink } from "./solve-link.ts";

export const mm = (value: number): Quantity => ({ value, unit: "mm" });
export const deg = (value: number): Quantity => ({ value, unit: "deg" });

/** The sketch every test starts from: a vertical mirror line l9 on x = 0 (the points p8 and p9). */
export function mirrorLineSketch(): SketchData {
  return {
    points: [{ id: "p8", x: 0, y: -100 }, { id: "p9", x: 0, y: 100 }],
    lines: [{ id: "l9", p1: "p8", p2: "p9", construction: false }],
    circles: [],
    constraints: [],
  };
}

export async function openWith(sketch: SketchData, link: EngineLink = solveLink()) {
  const store = new DocumentStore(document(sketch));
  const editor = await SketchEditorImpl.open({ link, store }, "f1", () => undefined);
  const now = (): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
  return { store, editor, now };
}

export type Opened = Awaited<ReturnType<typeof openWith>>;

/** The points of a fit point spline on the right of the mirror line, five of them in a wave. */
export const WAVE = [{ x: 10, y: 0 }, { x: 30, y: 20 }, { x: 50, y: 0 }, { x: 70, y: 20 }, { x: 90, y: 0 }];

export async function addFitSpline(s: Opened, points = WAVE): Promise<string> {
  const before = new Set((s.now().splines ?? []).map((n) => n.id));
  const out = await s.editor.addShape("spline", { kind: "fit", points });
  if (!out.ok) throw new Error(`The spline was refused: ${JSON.stringify(out)}`);
  return s.now().splines!.find((n) => !before.has(n.id))!.id;
}

export async function addControlSpline(s: Opened, points = WAVE): Promise<string> {
  const before = new Set((s.now().splines ?? []).map((n) => n.id));
  const out = await s.editor.addShape("spline", { kind: "control", points });
  if (!out.ok) throw new Error(`The spline was refused: ${JSON.stringify(out)}`);
  return s.now().splines!.find((n) => !before.has(n.id))!.id;
}

/** Mirrors the sources at l9; the ids of the new elements are those not there before. */
export async function mirrorAtL9(s: Opened, sources: string[]): Promise<void> {
  const out = await s.editor.addShape("mirror", { sources, axis: "l9" });
  if (!out.ok) throw new Error(`The mirror was refused: ${JSON.stringify(out)}`);
}

export const splineOf = (sk: SketchData, id: string): SketchSpline => sk.splines!.find((n) => n.id === id)!;

/** What the engine requires of a copy of a spline: built like its source (engine/src/sketch/sketch_relations.cpp, `congruent`). */
export function congruenceProblems(sk: SketchData, a: string, b: string): string[] {
  const x = splineOf(sk, a);
  const y = splineOf(sk, b);
  const out: string[] = [];
  // An end without the natural end condition is "free" (a tangent holds it) or "cut" (the curve was cut there): the engine reads both as free.
  const free = (n: SketchSpline) => [n.startTangent === "free" || n.startTangent === "cut", n.endTangent === "free" || n.endTangent === "cut"];
  if (x.degree !== y.degree) out.push("degree");
  if (x.poles.length !== y.poles.length) out.push("poles");
  if (JSON.stringify(x.mults) !== JSON.stringify(y.mults)) out.push("mults");
  if (Boolean(x.periodic) !== Boolean(y.periodic)) out.push("periodic");
  if ((x.fit?.length ?? 0) !== (y.fit?.length ?? 0)) out.push("fit");
  if (JSON.stringify(free(x)) !== JSON.stringify(free(y))) out.push("free ends");
  if (x.knots.length !== y.knots.length) out.push("knot count");
  else if (x.knots.some((k, i) => Math.abs(k - y.knots[i]!) > 1e-9 * Math.max(1, Math.abs(k)))) out.push("knots");
  return out;
}

const pointAt = (sk: SketchData, id: string) => sk.points.find((p) => p.id === id)!;

/** The largest distance between the poles of the copy and `image` applied to the poles of the source (mm). */
export function poleDistance(sk: SketchData, source: string, copy: string, image: (p: { x: number; y: number }) => { x: number; y: number }): number {
  const a = splineOf(sk, source).poles.map((id) => image(pointAt(sk, id)));
  const b = splineOf(sk, copy).poles.map((id) => pointAt(sk, id));
  if (a.length !== b.length) return Infinity;
  return Math.max(0, ...a.map((p, i) => Math.hypot(p.x - b[i]!.x, p.y - b[i]!.y)));
}

export const mirrorX = (p: { x: number; y: number }) => ({ x: -p.x, y: p.y });
