// The rules of thread lines with lines made by hand: what is covered in part, other holes in the same line, names of copies and pieces, and the strokes on the paper.
import { describe, expect, it } from "vitest";
import type { Feature } from "../../../app/src/document/types.ts";
import type { LineClass, ViewLine, ViewLines } from "../../../app/src/drawing/curves.ts";
import { paperView } from "../../../app/src/drawing/dimension.ts";
import { threadLines, threadPlaces, threadSources, threadStrokes, threadsOnSheet, type SheetThread, type ThreadSource } from "../../../app/src/drawing/threads.ts";
import { basisOf } from "../../../app/src/drawing/viewspace.ts";
import type { StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { mm, viewOf } from "./threaded-parts.ts";

const WALL = "f6:hole:p5:wall";
const source = (more: Partial<ThreadSource> = {}): ThreadSource => ({
  step: "f6", body: "b1", face: WALL, size: "M8", pitch: 1.25, internal: true, modelled: false, whole: false, fromStart: true, toEnd: false,
  faceDiameter: 6.75, majorDiameter: 8, minorDiameter: 6.647, length: 16, origin: { x: 0, y: 0, z: 30 }, direction: { x: 0, y: 0, z: -1 }, built: { body: "b1", face: WALL }, ...more,
});
/** Down from z = 30 at the origin. */
const placed = (more: Partial<ThreadSource> = {}): SheetThread => ({ source: source(more), entry: 0, faces: [WALL], toEnd: more.toEnd ?? false, axis: { at: { x: 0, y: 0, z: 30 }, along: { x: 0, y: 0, z: -1 } } });
const line = (curve: ViewLine["curve"], name = WALL, visible = true, kind: LineClass = "outline"): ViewLine => ({ curve, class: kind, visible, entry: 0, name });
const upright = (x: number, from: number, to: number, visible = true, kind: LineClass = "outline") => line({ kind: "line", start: { x, y: from }, end: { x, y: to } }, WALL, visible, kind);
const all = (lines: ViewLine[]): ViewLines => ({ trust: "exact", doubts: [], leftOut: [], box: undefined, lines });
const shown = [{ body: "b1", path: [], name: "Teil" }];
const drawn = (lines: ViewLine[], kind: "front" | "top", thread = placed(), hidden = false) =>
  threadLines({ threads: [thread], lines: all(lines), basis: basisOf(kind), view: viewOf(kind, hidden ? { hidden: true } : {}), bodies: shown }).lines;
const R = 3.375;

describe("the lines of a thread", () => {
  it("stop where the outline of the hole is covered, on its side alone", () => {
    const lines = [upright(-R, 30, 20), upright(-R, 20, 10, false), upright(R, 30, 10)];
    const ys = drawn(lines, "front").map((l) => (l.curve.kind === "line" ? [l.wide ?? false, l.curve.start.x, l.curve.start.y, l.curve.end.x, l.curve.end.y].map((n) => (typeof n === "number" ? Math.round(n * 1000) / 1000 + 0 : n)) : []));
    expect(ys).toHaveLength(3);
    expect(ys).toContainEqual([false, -4, 30, -4, 20]);
    expect(ys).toContainEqual([false, 4, 30, 4, 14]);
    // The end is drawn on the seen side only, from the axis to the edge of the thread.
    const end = ys.find(([wide]) => wide)!;
    expect(end[2]).toBe(14);
    expect(end[4]).toBe(14);
    expect(new Set([end[1], end[3]])).toEqual(new Set([0, 4]));
    expect(drawn(lines, "front", placed(), true).filter((l) => !l.visible)).toHaveLength(2);
  });

  it("follow what is seen of the circle", () => {
    // The left half is covered.
    const arc = (from: number, to: number, visible: boolean) => line({ kind: "arc", center: { x: 0, y: 0 }, radius: R, start: { x: R * Math.cos(from), y: R * Math.sin(from) }, end: { x: R * Math.cos(to), y: R * Math.sin(to) } }, "f6:hole:p5:rim", visible, "sharp");
    const lines = [arc(-Math.PI / 2, Math.PI / 2, true), arc(Math.PI / 2, 1.5 * Math.PI, false)];
    const at = (l: ReturnType<typeof drawn>[number]) => (l.curve.kind === "arc" ? [l.curve.start, l.curve.end].map((p) => [Math.round(p.x) + 0, Math.round(p.y) + 0]) : []);
    expect(drawn(lines, "top").map(at)).toEqual([[[0, -4], [4, 0]]]);
    expect(drawn(lines, "top", placed(), true).map((l) => [l.visible, at(l)])).toEqual([[true, [[0, -4], [4, 0]]], [false, [[0, 4], [0, -4]]]]);
  });

  it("do not take the circle of another hole in the same line, or of another size or body, for theirs", () => {
    const circle = (radius: number, name: string) => line({ kind: "circle", center: { x: 0, y: 0 }, radius }, name, true, "sharp");
    expect(drawn([circle(R, "f9:hole:p5:rim")], "top", placed(), true)).toEqual([]);
    expect(drawn([circle(3.4, "f6:hole:p5:rim")], "top", placed(), true)).toEqual([]);
    expect(drawn([{ ...circle(R, "f6:hole:p5:rim"), entry: 1 }], "top", placed(), true)).toEqual([]);
    expect(drawn([circle(R, "f12:edge:f2:end|f6:hole:p5:wall@f7.1")], "top")).toHaveLength(1);
    expect(drawn([circle(R, "f3:end:c4")], "top")).toHaveLength(1);
  });

  it("are left out with the outline they stand beside", () => {
    const view = viewOf("front", { omitted: [{ kind: "outline", at: { body: "b1" }, face: WALL }] });
    expect(threadLines({ threads: [placed()], lines: all([upright(R, 30, 10)]), basis: basisOf("front"), view, bodies: shown }).lines).toEqual([]);
  });

  it("lie on the paper in their widths and belong to the view", () => {
    const paper = paperView({ minU: -10, maxU: 10, minV: 0, maxV: 30 }, 100, 50, 2), lines = drawn([upright(-R, 30, 10), upright(R, 30, 10)], "front");
    const strokes = threadStrokes("z1", lines, paper, [1, 0.5]);
    expect(strokes.map((s) => [s.width, s.dash, s.owner])).toEqual([[0.25, undefined, { kind: "view", id: "z1" }], [0.25, undefined, { kind: "view", id: "z1" }], [0.5, undefined, { kind: "view", id: "z1" }]]);
    const [curve] = strokes[2]!.curves;
    expect(curve).toMatchObject({ kind: "line", start: { y: 82 }, end: { y: 82 } });
    expect(threadStrokes("z1", [{ ...lines[0]!, visible: false }], paper, [1, 0.5])[0]!.dash).toEqual([1, 0.5]);
  });
});

describe("which threads a body has", () => {
  it("are those on the face of the step, its copies and its pieces, and on no other face", () => {
    const names = [WALL, `${WALL}@f7.1`, `${WALL}@f7.1@f8.m`, `${WALL}@f7.2#1`, `${WALL}@f7.2#2`, "f6:hole:p51:wall", "f6:hole:p5:tip", `${WALL}:seam`];
    const places = threadPlaces([source()], shown, [{ id: "b1", faces: names.map((name) => ({ name })) }]);
    expect(places.map((p) => p.faces)).toEqual([[WALL], [`${WALL}@f7.1`], [`${WALL}@f7.1@f8.m`], [`${WALL}@f7.2#1`, `${WALL}@f7.2#2`]]);
  });

  it("come from steps that worked, with the diameter their size has", () => {
    const hole = { id: "f6", type: "hole", name: "", component: "root", placement: { kind: "points", points: [{ kind: "sketchPoint", sketch: "f5", point: "p5" }] }, holeType: "simple", diameter: mm(6.75), depth: mm(20), body: "b1", thread: { standard: "ISO metric", size: "M8", pitch: mm(1.25), diameter: mm(8), fit: "6H", length: mm(16) } } as Feature;
    const reported = { face: { body: "b1", face: WALL }, origin: { x: 0, y: 0, z: 30 }, direction: { x: 0, y: 0, z: -1 }, length: 16, faceDiameter: 6.75, majorDiameter: 8.103, minorDiameter: 6.75, pitch: 1.25, internal: true };
    const steps = (state: StepStatus["state"]): StepStatus[] => [{ featureId: "f6", state, cached: false, ms: 1, threads: [reported] }];
    const bodies = [{ id: "b1", faces: [{ name: WALL }] }];
    expect(threadSources([hole], steps("warning"), bodies)).toEqual([expect.objectContaining({ size: "M8", majorDiameter: 8, length: 16, whole: false, built: { body: "b1", face: WALL } })]);
    for (const state of ["error", "skipped", "suppressed", "rolledBack"] as const) expect(threadSources([hole], steps(state), bodies)).toEqual([]);
    // One that went into another round face covers only a part of it now.
    const [taken] = threadPlaces(threadSources([hole], steps("ok"), bodies), shown, [{ id: "b1", faces: [{ name: "f4:side:c1", absorbed: [WALL] }] }]);
    const shape = { kind: "cylinder" as const, at: { x: 0, y: 0, z: 0 }, axis: { x: 0, y: 0, z: 1 }, radius: R };
    expect(threadsOnSheet([taken!], { built: () => shape, shown: () => shape })).toEqual([expect.objectContaining({ problem: "unplaced" })]);
    expect(threadsOnSheet([taken!], { built: () => undefined, shown: () => undefined })).toEqual([]);
  });

  it("lie where the model says they are in the end, and at no sure place in a moved body when it says nothing", () => {
    const thread = { id: "f6", type: "thread", name: "", component: "root", face: { body: "b1", face: WALL }, standard: "isoMetric", size: "M8", pitch: mm(1.25), diameter: mm(8), full: false, length: mm(16), modelled: false, internal: true } as Feature;
    const move = { id: "f9", type: "move", name: "", component: "root", objects: ["b1"], transform: { kind: "translate", vector: { x: mm(0), y: mm(0), z: mm(5) } }, copy: false } as Feature;
    const made = { face: { body: "b1", face: WALL }, origin: { x: 0, y: 0, z: 30 }, direction: { x: 0, y: 0, z: -1 }, length: 16, faceDiameter: 6.75, majorDiameter: 8, minorDiameter: 6.75, pitch: 1.25, internal: true };
    // It went into another body, and 4 mm of it were cut away.
    const now = { ...made, face: { body: "b2", face: `${WALL}#1` }, origin: { x: 0, y: 0, z: 31 }, length: 12 };
    const read = (threadsNow?: (typeof made)[]) => threadSources([thread, move], [{ featureId: "f6", state: "ok", cached: false, ms: 1, threads: [made], ...(threadsNow ? { threadsNow } : {}) }, { featureId: "f9", state: "ok", cached: false, ms: 1 }], [{ id: "b1", faces: [{ name: WALL }] }, { id: "b2", faces: [{ name: `${WALL}#1` }] }]);
    expect(read([now])).toEqual([expect.objectContaining({ face: WALL, origin: now.origin, length: 12, built: { body: "b2", face: `${WALL}#1` } })]);
    for (const unsure of [read(), read([])]) expect(unsure[0]).not.toHaveProperty("built");
  });

  it("reach the end of a face that is just as long", () => {
    const shape = { kind: "cylinder" as const, at: { x: 0, y: 0, z: 30 }, axis: { x: 0, y: 0, z: -1 }, radius: R }, place = { source: source(), entry: 0, faces: [WALL] };
    const ends = (length?: number) => threadsOnSheet([place], { built: () => shape, shown: () => shape, ...(length ? { length: () => length } : {}) }).map((t) => t.toEnd);
    expect([ends(), ends(16), ends(20)]).toEqual([[false], [true], [false]]);
  });
});
