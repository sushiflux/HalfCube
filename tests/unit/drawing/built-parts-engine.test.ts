// Every statement of a sheet against the part as it was built, on random blocks the real engine makes: holes and pockets cut from all six sides, through and blind, of
// equal and unequal depths, counterbores and steps. Count, diameter, depth, position, size and the view it stands in have to be those of the part, each opening has to
// be stated once, and what is not stated has to be named by a warning. Then angles on random slanted plates (every pair of sides, all four fields, the drawn arc) and
// the thickness behind a clicked face. HALFCUBE_DRAWING_PARTS asks for more parts than the usual few.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlainViewKind } from "../../../app/src/document/drawings.ts";
import type { DrawingAnchor, DrawingDimension } from "../../../app/src/document/types.ts";
import type { DrawingAnchorResult, DrawingShape } from "../../../app/src/engine/generated/protocol.ts";
import { sectorAt } from "../../../app/src/drawing/angle.ts";
import { arcPlaceAt, drawAngle, paperView, type Segment } from "../../../app/src/drawing/dimension.ts";
import { viewAxes } from "../../../app/src/drawing/features.ts";
import { anchorRequestOf } from "../../../app/src/drawing/requests.ts";
import { readDimension } from "../../../app/src/drawing/state.ts";
import { dimensionText, estimateWidth } from "../../../app/src/drawing/text.ts";
import { basisOf, measureAngle, measureDimension, thicknessFaces, thicknessPartner, toView, type ViewKind } from "../../../app/src/drawing/viewspace.ts";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { clashes, outsideFrame } from "./scene-geometry.ts";
import { AXIS_OF, blockDocument, plateDocument, workshop, type Cut, type Finished, type OriginPlane, type Side, type Size, type Workshop } from "./real-parts.ts";
import { random } from "./generated-parts.ts";

const PARTS = Number(process.env.HALFCUBE_DRAWING_PARTS ?? 36);
const WAYS = ["base", "chain", "table"] as const;
const AXES = ["x", "y", "z"] as const;
const SIDES: readonly Side[] = ["top", "bottom", "front", "back", "left", "right"];
/** The two axes of a face, in the order of the places of a cut. */
const FACE_AXES: Readonly<Record<Side, readonly [0 | 1 | 2, 0 | 1 | 2]>> = { top: [0, 1], bottom: [0, 1], front: [0, 2], back: [0, 2], left: [1, 2], right: [1, 2] };
/** The view that shows a through opening, and the one that looks at a blind one. */
const THROUGH_VIEW = ["left", "front", "top"] as const;
const BLIND_VIEW: Readonly<Record<Side, PlainViewKind>> = { top: "top", bottom: "bottom", front: "front", back: "back", left: "left", right: "right" };
const HIGH: readonly Side[] = ["top", "back", "right"];

type Box = [number, number][];

function boxOf(cut: Cut, size: Size): Box {
  const axis = AXIS_OF[cut.side];
  const [a, b] = FACE_AXES[cut.side];
  const box: Box = [[0, 0], [0, 0], [0, 0]];
  box[a] = cut.kind === "hole" ? [cut.at[0] - cut.r, cut.at[0] + cut.r] : [cut.from[0], cut.to[0]];
  box[b] = cut.kind === "hole" ? [cut.at[1] - cut.r, cut.at[1] + cut.r] : [cut.from[1], cut.to[1]];
  const deep = cut.depth ?? size[axis];
  box[axis] = HIGH.includes(cut.side) ? [size[axis] - deep, size[axis]] : [0, deep];
  return box;
}

const apart = (p: Box, q: Box, gap: number): boolean => p.some(([low, high], i) => high + gap <= q[i]![0] || q[i]![1] + gap <= low);

/**
 * Whether a slab leaves a hole that goes through as it was meant: beside it, or wholly within its outline, where the hole only gets shorter. A slab that cuts into the
 * outline would leave a notch, and one as long as the hole would take all of it away.
 */
function spares(slab: Box, cut: Box, axis: number, length: number): boolean {
  const across = [0, 1, 2].filter((i) => i !== axis);
  const beside = across.some((i) => cut[i]![1] + 3 <= slab[i]![0] || slab[i]![1] + 3 <= cut[i]![0]);
  const within = across.every((i) => cut[i]![0] >= slab[i]![0] + 3 && cut[i]![1] <= slab[i]![1] - 3);
  return beside || (within && (slab[axis]![0] > 0 || slab[axis]![1] < length));
}

interface Made {
  readonly size: Size;
  /** The openings, in the order they are cut. */
  readonly openings: readonly Cut[];
  /** Slabs cut away along one side: they make steps, no openings. */
  readonly steps: readonly { readonly cut: Cut; readonly faces: readonly [0 | 1 | 2, number][] }[];
}

function generate(seed: number): Made {
  const next = random(seed);
  const whole = (from: number, to: number) => Math.round(from + next() * (to - from));
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  const size: Size = [whole(160, 260), whole(120, 180), whole(40, 70)];
  const [w, d, h] = size;
  const openings: Cut[] = [];
  const boxes: Box[] = [];
  const steps: Made["steps"][number][] = [];
  // A step along the bottom, the front or the left side.
  if (next() < 0.45) {
    const deep = whole(8, 18);
    const which = pick(["bottom", "front", "left"] as const);
    const X = whole(w * 0.55, w * 0.8), Y = whole(d * 0.55, d * 0.8), Z = whole(h * 0.45, h * 0.65);
    const cut: Cut =
      which === "bottom" ? { kind: "pocket", side: "bottom", from: [X, -5], to: [w + 5, d + 5], depth: deep }
      : which === "front" ? { kind: "pocket", side: "front", from: [X, Z], to: [w + 5, h + 5], depth: deep }
      : { kind: "pocket", side: "left", from: [Y, -5], to: [d + 5, h + 5], depth: deep };
    const faces: [0 | 1 | 2, number][] = which === "bottom" ? [[0, X], [2, deep]] : which === "front" ? [[0, X], [2, Z], [1, deep]] : [[1, Y], [0, deep]];
    steps.push({ cut, faces });
  }
  // Few sizes and depths, so that equal ones and unequal ones both happen.
  const wanted = whole(1, 6);
  const depths = [5, 8, 8, 14];
  for (let tries = 0; tries < 200 && openings.length < wanted; tries++) {
    const side = pick(SIDES);
    const [a, b] = FACE_AXES[side];
    const circle = next() < 0.55;
    const depth = next() < 0.4 ? undefined : pick(depths);
    const deep = depth === undefined ? {} : { depth };
    let cut: Cut;
    const extra: Cut[] = [];
    if (circle) {
      const r = pick([3, 4, 4, 5]);
      const at = [whole(r + 4, size[a] - r - 4), whole(r + 4, size[b] - r - 4)] as const;
      cut = { kind: "hole", side, at, r, ...deep };
      // A counterbore: a wider shallow hole around one that goes through.
      if (depth === undefined && next() < 0.35 && at[0] > r + 7 && at[0] < size[a] - r - 7 && at[1] > r + 7 && at[1] < size[b] - r - 7) extra.push({ kind: "hole", side, at, r: r + 3, depth: pick([4, 6]) });
    } else {
      const wide = whole(14, 46), high = whole(10, Math.min(30, size[b] - 12));
      const from = [whole(4, size[a] - wide - 4), whole(4, size[b] - high - 4)] as const;
      cut = { kind: "pocket", side, from, to: [from[0] + wide, from[1] + high], ...deep };
    }
    const all = [...extra, cut];
    const own = all.map((c) => boxOf(c, size));
    const clear = own.every((box, i) => {
      const cut = all[i]!;
      const axis = AXIS_OF[cut.side];
      return boxes.every((other) => apart(box, other, 3)) && steps.every((s) => (cut.depth === undefined ? spares(boxOf(s.cut, size), box, axis, size[axis]) : apart(box, boxOf(s.cut, size), 3)));
    });
    if (!clear) continue;
    openings.push(...all);
    boxes.push(...own);
  }
  return { size, openings, steps };
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
const numberOf = (text: string) => Number(text.replace(",", "."));

/** The coordinate of an anchor's shape along an axis, where it has one place there. */
function along(shape: DrawingShape, axis: "x" | "y" | "z"): number | undefined {
  if (shape.kind === "line") return near(shape.start[axis], shape.end[axis]) ? shape.start[axis] : undefined;
  if (shape.kind === "circle") return shape.center[axis];
  if (shape.kind === "plane") return Math.abs(shape.normal[axis]) > 0.5 ? shape.at[axis] : undefined;
  return undefined;
}

/** What one part's sheet says wrong, and what it leaves to a warning. */
function judge(made: Made, way: (typeof WAYS)[number], f: Finished): { wrong: string[]; named: number; stated: number } {
  const wrong: string[] = [];
  let named = 0, stated = 0;
  const { size, openings } = made;
  const { sheet, scene, input } = f;
  const allThrough = openings.every((o) => o.depth === undefined);
  const viewOf = (o: Cut): PlainViewKind => (o.depth === undefined ? THROUGH_VIEW[AXIS_OF[o.side]] : BLIND_VIEW[o.side]);
  const kindOf = new Map(sheet.views.map((v) => [v.id, v.kind]));
  const depthWord = (o: Cut) => (o.depth === undefined ? "durch" : `${o.depth} tief`);

  // ------------------------------------------------------------------ what a warning names
  const bare = scene.warnings.flatMap((w) => (w.kind === "openingWithoutDimension" ? [w] : []));
  const isNamed = (o: Cut): boolean =>
    bare.some((w) =>
      f.facts.openings.some((raw) => {
        if (raw.face !== w.face || !raw.edges.some((e) => w.edges.includes(e.edge))) return false;
        const [a, b] = FACE_AXES[o.side];
        const box = boxOf(o, size);
        return raw.axis === AXES[AXIS_OF[o.side]] && near(raw.min[AXES[a]], box[a]![0]) && near(raw.max[AXES[a]], box[a]![1]) && near(raw.min[AXES[b]], box[b]![0]) && near(raw.max[AXES[b]], box[b]![1]);
      }),
    );

  // ------------------------------------------------------------------ the table
  const cells = (id: string) => scene.marks.flatMap((m) => (m.kind === "text" && m.owner.kind === "table" && m.owner.id === id ? [m.text] : []));
  const rows: string[][] = [];
  // The first text of a number is the one in its circle on the view; the row follows it.
  if (cells("head").length) for (let i = 1; cells(String(i)).length > 1; i++) rows.push(cells(String(i)).slice(-7));
  const tabled = new Set<Cut>();
  for (const row of rows) {
    const [, , left, front, sizeText, deep] = row;
    const found = openings.find((o) => {
      if (tabled.has(o) || viewOf(o) !== "top") return false;
      const at = o.kind === "hole" ? o.at : o.from;
      const own = o.kind === "hole" ? `⌀${2 * o.r}` : near(o.to[0] - o.from[0], o.to[1] - o.from[1]) ? `□${o.to[0] - o.from[0]}` : `${o.to[0] - o.from[0]} × ${o.to[1] - o.from[1]}`;
      return near(numberOf(left!), at[0]) && near(numberOf(front!), at[1]) && sizeText === own && deep === (o.depth === undefined ? "durch" : String(o.depth));
    });
    if (found) tabled.add(found);
    else wrong.push(`table row ${row.join(" | ")} is no opening seen from above`);
  }

  // ------------------------------------------------------------------ the diameters
  const counted = new Map<Cut, number>();
  for (const s of f.stated()) {
    if (s.dimension.kind !== "diameter") continue;
    const match = /^(?:(\d+)× )?⌀([\d,]+)(?: × (.+) tief| (durch))?$/.exec(s.text);
    if (!match) {
      wrong.push(`diameter text "${s.text}" cannot be read`);
      continue;
    }
    const answers = input.answers.anchors.get(s.dimension.id)!;
    const shapes = [answers.a, ...(answers.more ?? [])].map((r) => (r.state === "ok" ? r.shape : undefined));
    if (Number(match[1] ?? 1) !== shapes.length) wrong.push(`"${s.text}" counts ${shapes.length} places`);
    for (const shape of shapes) {
      if (shape?.kind !== "circle") {
        wrong.push(`"${s.text}" points at no circle`);
        continue;
      }
      const hole = openings.find((o) => {
        if (o.kind !== "hole" || !near(o.r, shape.radius)) return false;
        const [a, b] = FACE_AXES[o.side];
        const axis = AXIS_OF[o.side];
        const span = boxOf(o, size)[axis]!;
        return near(shape.center[AXES[a]], o.at[0]) && near(shape.center[AXES[b]], o.at[1]) && shape.center[AXES[axis]] > span[0] - 1e-3 && shape.center[AXES[axis]] < span[1] + 1e-3;
      });
      if (!hole || hole.kind !== "hole") {
        wrong.push(`"${s.text}" points at no hole of the part`);
        continue;
      }
      counted.set(hole, (counted.get(hole) ?? 0) + 1);
      stated++;
      if (numberOf(match[2]!) !== 2 * hole.r) wrong.push(`"${s.text}" for a hole of ${2 * hole.r}`);
      const said = match[3] !== undefined ? `${numberOf(match[3])} tief` : match[4];
      const due = allThrough ? undefined : depthWord(hole);
      if (said !== due) wrong.push(`"${s.text}" for a hole that is ${depthWord(hole)} (${hole.side})`);
      if (s.view !== viewOf(hole)) wrong.push(`"${s.text}" stands in ${s.view}, the hole is seen in ${viewOf(hole)}`);
    }
  }

  // ------------------------------------------------------------------ the distances: every number is true, and every place can be read
  // By view and axis: which places are linked by dimensions.
  const links = new Map<string, [number, number][]>();
  for (const s of f.stated()) {
    if (s.dimension.kind !== "distance") continue;
    const answers = input.answers.anchors.get(s.dimension.id)!;
    const axes = viewAxes(s.view);
    const axis = AXES[["x", "y", "z"].indexOf((s.dimension.axis === "horizontal" ? axes.h : axes.v).axis)]!;
    const value = numberOf(s.text.replace(/[()]/g, ""));
    const ends = [answers.a, answers.b!].map((r, i) => {
      if (r.state !== "ok") return undefined;
      const anchor = i === 0 ? s.dimension.a : s.dimension.b!;
      if (anchor.kind === "extent" && r.shape.kind === "range") return anchor.end === "low" ? r.shape.low : r.shape.high;
      return along(r.shape, axis);
    });
    if (ends[0] === undefined || ends[1] === undefined) {
      wrong.push(`distance ${s.text} in ${s.view} has an end without a place along ${axis}`);
      continue;
    }
    if (!near(Math.abs(ends[1] - ends[0]), value)) wrong.push(`distance ${s.text} in ${s.view} measures ${Math.abs(ends[1] - ends[0])}`);
    const key = `${s.view} ${axis}`;
    (links.get(key) ?? links.set(key, []).get(key)!).push([ends[0], ends[1]]);
  }
  /** Whether a place along an axis follows from the dimensions of a view, starting at the low end of the part. */
  const follows = (view: string, axis: number, place: number): boolean => {
    const reached = [0];
    const list = links.get(`${view} ${AXES[axis]}`) ?? [];
    for (let i = 0; i < reached.length; i++)
      for (const [p, q] of list)
        for (const [from, to] of [[p, q], [q, p]] as const) if (near(from, reached[i]!) && !reached.some((r) => near(r, to))) reached.push(to);
    return reached.some((r) => near(r, place));
  };

  // ------------------------------------------------------------------ every opening: place, size, depth, once
  const factor = scene.scale.paper / scene.scale.model;
  const onPaper = (view: PlainViewKind, o: Cut): { x: number; y: number; width: number; height: number } | undefined => {
    const v = sheet.views.find((x) => x.kind === view);
    const outline = v && scene.views.get(v.id);
    const lines = v && input.answers.views.get(v.id);
    if (!outline || !lines?.box) return undefined;
    const axes = viewAxes(view);
    const box = boxOf(o, size);
    const span = (a: { axis: "x" | "y" | "z"; sign: number }) => box[AXES.indexOf(a.axis)]!.map((n) => n * a.sign).sort((p, q) => p - q);
    const [u0, u1] = span(axes.h), [v0, v1] = span(axes.v);
    return { x: outline.x + (u0! - lines.box.minU) * factor, y: outline.y + (lines.box.maxV - v1!) * factor, width: (u1! - u0!) * factor, height: (v1! - v0!) * factor };
  };
  for (const o of openings) {
    const view = viewOf(o);
    const [a, b] = FACE_AXES[o.side];
    if (tabled.has(o)) continue;
    const missing = isNamed(o);
    if (o.kind === "hole") {
      const times = counted.get(o) ?? 0;
      if (times > 1) wrong.push(`a hole (${o.side}, ⌀${2 * o.r} at ${o.at.join("/")}) is counted ${times} times`);
      if (times === 0) {
        if (missing) named++;
        else wrong.push(`a hole (${o.side}, ⌀${2 * o.r} at ${o.at.join("/")}, ${depthWord(o)}) is stated nowhere and not named`);
        continue;
      }
    }
    const places: [number, number][] = o.kind === "hole" ? [[a, o.at[0]], [b, o.at[1]]] : [[a, o.from[0]], [a, o.to[0]], [b, o.from[1]], [b, o.to[1]]];
    const unread = places.filter(([axis, at]) => !follows(view, axis, at));
    if (unread.length) {
      if (missing) named++;
      else wrong.push(`the place ${unread.map(([axis, at]) => `${AXES[axis]}=${at}`).join(" ")} of a ${o.kind} from ${o.side} (${depthWord(o)}) cannot be read in ${view}, and nothing says so`);
    } else stated++;
    if (o.kind === "pocket" && !allThrough) {
      const box = onPaper(view, o);
      const id = sheet.views.find((v) => v.kind === view)?.id;
      const phrase = depthWord(o);
      const own = scene.marks.filter((m) => m.owner.kind === "view" && m.owner.id === id);
      const centre = box && { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const inside = box && own.some((m) => m.kind === "text" && m.text === phrase && m.at.x > box.x && m.at.x < box.x + box.width && m.at.y > box.y && m.at.y - 2 < box.y + box.height);
      const pointed =
        centre &&
        own.some((m) => m.kind === "text" && m.text === phrase) &&
        own.some((m) => m.kind === "stroke" && m.curves.some((c) => c.kind === "line" && Math.abs(c.start.x - centre.x) < box.width / 2 && Math.abs(c.start.y - centre.y) < box.height / 2));
      if (!inside && !pointed) {
        if (missing) named++;
        else wrong.push(`the depth of a pocket from ${o.side} (${phrase}) is not said at it in ${view}`);
      } else stated++;
    }
  }
  // Words at pockets that no pocket has.
  for (const view of sheet.views) {
    const said = scene.marks.filter((m) => m.kind === "text" && m.owner.kind === "view" && m.owner.id === view.id && /^(\d+ tief|durch)$/.test(m.text));
    for (const phrase of new Set(said.map((m) => (m.kind === "text" ? m.text : "")))) {
      const due = openings.filter((o) => o.kind === "pocket" && !tabled.has(o) && viewOf(o) === view.kind && depthWord(o) === phrase).length;
      const there = said.filter((m) => m.kind === "text" && m.text === phrase).length;
      if (there > due) wrong.push(`${there} times "${phrase}" in ${view.kind}, ${due} such pockets`);
    }
  }
  if (allThrough && openings.length > tabled.size && !scene.marks.some((m) => m.kind === "text" && m.text === "Ausschnitte gehen ganz durch.")) wrong.push("everything goes through and no note says so");
  if (!allThrough && scene.marks.some((m) => m.kind === "text" && m.text === "Ausschnitte gehen ganz durch.")) wrong.push("the note says everything goes through, and it does not");

  // ------------------------------------------------------------------ steps
  for (const step of made.steps)
    for (const [axis, at] of step.faces) {
      if (sheet.views.some((v) => follows(v.kind, axis, at))) stated++;
      else if (scene.warnings.some((w) => w.kind === "tooFine" || w.kind === "doesNotFit")) named++;
      else wrong.push(`the step at ${AXES[axis]}=${at} has no place on any view, and nothing says so`);
    }
  for (const view of sheet.views) if (view.kind !== "pictorial" && !kindOf.has(view.id)) wrong.push("unknown view");
  // With a decimal comma two numbers with a comma between them read as one: "⌀8, 5" is taken for 8,5.
  for (const m of scene.marks) if (m.kind === "text" && /,\s+\d/.test(m.text)) wrong.push(`"${m.text}" reads as one number`);
  if (way === "table" && openings.some((o) => viewOf(o) === "top") && !rows.length && !scene.warnings.length) wrong.push("no table");
  return { wrong, named, stated };
}

// ------------------------------------------------------------------------------------------------ angles

const PLANE_VIEWS: Readonly<Record<OriginPlane, readonly [ViewKind, ViewKind]>> = { xy: ["top", "bottom"], xz: ["front", "back"], yz: ["left", "right"] };
const ALL_VIEWS: readonly ViewKind[] = ["top", "bottom", "front", "back", "left", "right"];
const BODIES = [{ body: "b900", path: [], name: "Platte" }];

type P2 = readonly [number, number];
type P3 = { readonly x: number; readonly y: number; readonly z: number };

/** A convex outline with slanted sides; every fourth one a parallelogram, so that some sides run the same way. */
function outlineOf(seed: number, rnd: () => number): P2[] {
  const r = (n: number) => Math.round(n * 10) / 10;
  if (seed % 4 === 0) {
    const w = r(60 + rnd() * 200), d = r(40 + rnd() * 100), lean = seed % 8 === 0 ? 0 : r(10 + rnd() * 60);
    return [[0, 0], [w, 0], [r(w + lean), d], [lean, d]];
  }
  const n = 3 + Math.floor(rnd() * 4), a = 40 + rnd() * 200, b = 30 + rnd() * 120;
  return Array.from({ length: n }, (_, i): P2 => {
    const at = ((i + 0.15 + rnd() * 0.7) / n) * 2 * Math.PI;
    return [r(a * Math.cos(at)), r(b * Math.sin(at))];
  });
}

const minus = (p: P2, q: P2): P2 => [p[0] - q[0], p[1] - q[1]];
const between = (p: P2, q: P2): number => (Math.atan2(Math.abs(p[0] * q[1] - p[1] * q[0]), p[0] * q[0] + p[1] * q[1]) * 180) / Math.PI;

async function angleProblems(shop: Workshop, seed: number): Promise<{ wrong: string[]; fields: number; refused: number }> {
  const rnd = random(seed * 977 + 5);
  const points = outlineOf(seed, rnd), n = points.length;
  const plane = (["xy", "xz", "yz"] as const)[seed % 3]!;
  const request = await shop.build(plateDocument(plane, points, 6 + Math.floor(rnd() * 30)));
  const at = { body: "b900" };
  const edge = (i: number): DrawingAnchor => ({ kind: "edge", at, edge: `f2:end:l${20 + i}` });
  const face = (i: number): DrawingAnchor => ({ kind: "face", at, face: `f2:side:l${20 + i}` });
  const anchors = points.flatMap((_, i) => [edge(i), face(i)]);
  const results = (await request({ type: "drawing.anchors", bodies: ["b900"], anchors: anchors.map((a) => anchorRequestOf(a, BODIES)!) }).reply).message.anchors;
  const shapes = results.map((r: DrawingAnchorResult) => {
    if (r.state !== "ok") throw new Error(`an anchor is ${r.state}`);
    return r.shape;
  });
  const edges = points.map((_, i) => shapes[2 * i]!), faces = points.map((_, i) => shapes[2 * i + 1]!);
  // Corner i, between side i - 1 and side i: the end both edges share.
  const ends = (i: number): P3[] => {
    const shape = edges[i]!;
    if (shape.kind !== "line") throw new Error("a side is not straight");
    return [shape.start, shape.end];
  };
  const corners = points.map((_, i) => ends(i).find((p) => ends((i + n - 1) % n).some((q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 1e-6))!);

  const wrong: string[] = [];
  let fields = 0, refused = 0;
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  for (const view of ALL_VIEWS) {
    const flat = PLANE_VIEWS[plane].includes(view);
    const basis = basisOf(view);
    const seen = corners.map((c) => toView(basis, c));
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const pick = Math.floor(rnd() * 3);
        const a = pick === 1 ? face(i) : edge(i), b = pick === 0 ? edge(j) : face(j);
        const sa = pick === 1 ? faces[i]! : edges[i]!, sb = pick === 0 ? edges[j]! : faces[j]!;
        const name = `${view} of ${plane}, sides ${i} and ${j} (${a.kind}, ${b.kind})`;
        const di = minus(points[(i + 1) % n]!, points[i]!), dj = minus(points[(j + 1) % n]!, points[j]!);
        const theta = between(di, dj), least = Math.min(theta, 180 - theta);
        const first = measureAngle(view, sa, sb);
        if (!flat) {
          // Seen from the side a slanted side is foreshortened: no number may come of it.
          const slanted = [di, dj].some((d) => Math.abs(d[0]) > 1e-3 && Math.abs(d[1]) > 1e-3);
          if (slanted && typeof first !== "string") wrong.push(`${name}: ${first.value} from a view that does not show the sides truly`);
          else refused++;
          continue;
        }
        if (least < 0.01) {
          if (first !== "parallel") wrong.push(`${name}: parallel sides give ${JSON.stringify(first)}`);
          else refused++;
          continue;
        }
        const values: number[] = [];
        for (let sector = 0; sector < 4; sector++) {
          const place = { kind: "arc" as const, radius: 6 + rnd() * 30, sector };
          const measured = measureDimension({ kind: "angle", a, b, place }, view, sa, sb);
          if (!measured || measured.geometry.kind !== "angle") {
            wrong.push(`${name}: field ${sector} is not measured`);
            continue;
          }
          const g = measured.geometry;
          fields++;
          values.push(measured.value);
          if (!near(measured.value, least) && !near(measured.value, 180 - least)) wrong.push(`${name}: ${measured.value} where the sides stand at ${least}`);
          const dimension: DrawingDimension = { id: "z1", view: "z2", kind: "angle", a, b, place, was: measured.value };
          const answers = { a: { state: "ok" as const, shape: sa }, b: { state: "ok" as const, shape: sb } };
          if (readDimension(dimension, view, BODIES, answers).state !== "ok") wrong.push(`${name}: the accepted value is not ok`);
          if (readDimension({ ...dimension, was: measured.value + 0.01 }, view, BODIES, answers).state !== "changed") wrong.push(`${name}: another value is not changed`);

          // On paper: the arc runs from line to line through its own field, and both ends meet an edge or a line that leads to it.
          const box = { minU: Math.min(...seen.map((p) => p.u)), maxU: Math.max(...seen.map((p) => p.u)), minV: Math.min(...seen.map((p) => p.v)), maxV: Math.max(...seen.map((p) => p.v)) };
          const paper = paperView(box, 60, 60, 120 / Math.max(box.maxU - box.minU, box.maxV - box.minV));
          const text = dimensionText(dimension, measured.value, (mm) => String(mm).replace(".", ","));
          const centre = paper.at(g.u, g.v);
          // The outline of the plate as the view shows it, each side.
          const outline = points.map((_, side): Segment => {
            const [p, q] = ends(side).map((c) => toView(basis, c));
            return [paper.at(p!.u, p!.v), paper.at(q!.u, q!.v)];
          });
          const drawn = drawAngle(paper, g, place.radius, text, estimateWidth(text, 3.5), outline);
          // No extension line runs on beyond the arc or further back than the crossing or what it starts from.
          if (drawn.extensions.some(([p, q]) => Math.max(Math.hypot(p.x - centre.x, p.y - centre.y), Math.hypot(q.x - centre.x, q.y - centre.y)) > Math.max(place.radius, ...outline.flat().map((o) => Math.hypot(o.x - centre.x, o.y - centre.y))) + 2 + 1e-6))
            wrong.push(`${name}: an extension line runs off`);
          const arc = drawn.curves![0]!;
          if (arc.kind !== "arc") throw new Error("no arc");
          const way = (p: { x: number; y: number }) => Math.atan2(centre.y - p.y, p.x - centre.x);
          const sweep = (from: number, to: number) => (((to - from) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
          const middle = way(arc.start) + sweep(way(arc.start), way(arc.end)) / 2;
          const half = { x: centre.x + place.radius * Math.cos(middle), y: centre.y - place.radius * Math.sin(middle) };
          const again = arcPlaceAt(paper, g, half);
          if (again.sector !== sector || Math.abs(again.radius - place.radius) > 0.06) wrong.push(`${name}: field ${sector} at ${place.radius} is taken for ${again.sector} at ${again.radius}`);
          for (const tip of drawn.arrows.map((x) => x.tip)) {
            if (Math.abs(Math.hypot(tip.x - centre.x, tip.y - centre.y) - place.radius) > 1e-6) wrong.push(`${name}: an arrow is not on the arc`);
            const onLine = g.legs.findIndex((leg) => Math.abs((tip.x - centre.x) * -leg.dv - (tip.y - centre.y) * leg.du) < 1e-6);
            if (onLine < 0) {
              wrong.push(`${name}: an arrow of field ${sector} is on neither line`);
              continue;
            }
            const reaches = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.abs(Math.hypot(tip.x - p.x, tip.y - p.y) + Math.hypot(tip.x - q.x, tip.y - q.y) - Math.hypot(q.x - p.x, q.y - p.y)) < 1e-6;
            const real = [i, j].some((side) => reaches(...outline[side]!));
            // Near a corner the arrow may stand in the gap the extension line leaves.
            const gap = [i, j].some((side) => ends(side).map((c) => toView(basis, c)).some((c) => Math.hypot(paper.at(c.u, c.v).x - tip.x, paper.at(c.u, c.v).y - tip.y) <= 2 + 1e-6));
            if (!real && !gap && !drawn.extensions.some(([p, q]) => reaches(p, q))) wrong.push(`${name}: an arrow of field ${sector} hangs in the air`);
          }
          const t = drawn.textBox;
          const nearest = Math.hypot(Math.max(t.x - centre.x, 0, centre.x - t.x - t.width), Math.max(t.y - centre.y, 0, centre.y - t.y - t.height));
          if (nearest < place.radius + 1 - 1e-6) wrong.push(`${name}: the text lies on its arc`);
        }
        if (values.length === 4 && !(near(values[0]!, values[2]!) && near(values[1]!, values[3]!) && near(values[0]! + values[1]!, 180))) wrong.push(`${name}: the fields are ${values.join(", ")}`);
        // Neighbouring sides: the field inside the corner is the corner of the outline.
        const corner = j === i + 1 ? j : i === 0 && j === n - 1 ? 0 : null;
        if (corner === null || typeof first === "string" || first.geometry.kind !== "angle") continue;
        const g = first.geometry;
        const here = seen[corner]!, back = seen[(corner + n - 1) % n]!, on = seen[(corner + 1) % n]!;
        if (Math.hypot(g.u - here.u, g.v - here.v) > 1e-6) wrong.push(`${name}: the arc is not about the corner`);
        const inside = sectorAt(g, { u: here.u + (back.u + on.u - 2 * here.u) / 4, v: here.v + (back.v + on.v - 2 * here.v) / 4 });
        const found = measureAngle(view, sa, sb, inside);
        const meant = between(minus(points[(corner + n - 1) % n]!, points[corner]!), minus(points[(corner + 1) % n]!, points[corner]!));
        if (typeof found === "string" || !near(found.value, meant)) wrong.push(`${name}: inside the corner of ${meant} stands ${JSON.stringify(found)}`);
      }
  }
  return { wrong, fields, refused };
}

// ------------------------------------------------------------------------------------------------ the thickness behind a clicked face

interface Feature {
  readonly cuts: readonly Cut[];
  readonly side: "top" | "bottom";
  /** How deep it is at a place of the face; 0 beside it, null near a border, where nothing is checked. */
  readonly deep: (x: number, y: number) => number | null;
}

/** One thing in a cell of the board: nothing, a cut-out from below or above, a blind hole or a counterbore from below, a blind hole from above. */
function featureOf(rnd: () => number, x0: number, y0: number, w: number, d: number, depths: readonly [number, number]): Feature | null {
  const kind = Math.floor(rnd() * 6);
  const depth = depths[Math.floor(rnd() * 2)]!;
  const near = (distance: number) => (Math.abs(distance) < 0.5 ? null : distance < 0);
  if (kind === 0) return null;
  const side = kind === 2 || kind === 5 ? "top" : "bottom";
  if (kind <= 2) {
    const from = [x0 + 10, y0 + 10] as const, to = [x0 + w - 10, y0 + d - 10] as const;
    const deep = (x: number, y: number) => {
      const inside = near(Math.max(from[0] - x, x - to[0], from[1] - y, y - to[1]));
      return inside === null ? null : inside ? depth : 0;
    };
    return { cuts: [{ kind: "pocket", side, from, to, depth }], side, deep };
  }
  const at = [x0 + w / 2, y0 + d / 2] as const, r = 4 + Math.floor(rnd() * 8);
  const shallow = Math.min(depths[0], depths[1]) - 1, wide = r + 8;
  const counterbore = kind === 4;
  const cuts: Cut[] = [{ kind: "hole", side, at, r, depth }];
  if (counterbore) cuts.unshift({ kind: "hole", side, at, r: wide, depth: shallow });
  const deep = (x: number, y: number) => {
    const distance = Math.hypot(x - at[0], y - at[1]);
    const inHole = near(distance - r), inBore = counterbore ? near(distance - wide) : false;
    if (inHole === null || inBore === null) return null;
    return inHole ? depth : inBore ? shallow : 0;
  };
  return { cuts, side, deep };
}

/**
 * A board of four cells with cut-outs and holes from both faces, often of equal depth. A click anywhere on an upper face must give the true thickness there or say that
 * it cannot tell, and it may say so only where another cut from below is as deep as the one behind the place.
 */
async function thicknessProblems(shop: Workshop, seed: number): Promise<{ wrong: string[]; right: number; unclear: number }> {
  const rnd = random(seed * 131 + 9);
  const w = 200 + Math.floor(rnd() * 400), d = 120 + Math.floor(rnd() * 200), h = 19 + Math.floor(rnd() * 30);
  const depths = [3 + Math.floor(rnd() * (h / 2 - 3)), 3 + Math.floor(rnd() * (h / 2 - 3))] as const;
  const features = [[0, 0], [w / 2, 0], [0, d / 2], [w / 2, d / 2]].flatMap(([x, y]) => featureOf(rnd, x!, y!, w / 2, d / 2, depths) ?? []);
  const request = await shop.build(blockDocument([w, d, h], features.flatMap((f) => f.cuts)));
  const facts = (await request({ type: "drawing.facts", body: "b900" }).reply).message;
  const all = [...facts.levels.flatMap((l) => l.faces), ...facts.unexplained.flatMap((u) => u.faces)];
  const answers = (await request({ type: "drawing.anchors", bodies: ["b900"], anchors: all.map((f) => anchorRequestOf({ kind: "face", at: { body: "b900" }, face: f }, BODIES)!) }).reply).message.anchors;
  const shapeOf = (f: string): DrawingShape | undefined => {
    const r = answers[all.indexOf(f)];
    return r?.state === "ok" ? r.shape : undefined;
  };
  const below = features.filter((f) => f.side === "bottom");
  // How many cuts from below end at a depth: with more than one, their floors cannot be told apart.
  const floors = below.flatMap((f) => f.cuts.map((c) => c.depth!));
  const wrong: string[] = [];
  let right = 0, unclear = 0;
  const places = [...[0.25, 0.75].flatMap((i) => [0.25, 0.75].map((j) => [i * w, j * d])), ...Array.from({ length: 40 }, () => [1 + rnd() * (w - 2), 1 + rnd() * (d - 2)])];
  for (const [x, y] of places as [number, number][]) {
    const up = features.filter((f) => f.side === "top").map((f) => f.deep(x, y));
    const under = below.map((f) => f.deep(x, y));
    if (up.includes(null) || under.includes(null)) continue;
    const top = h - Math.max(0, ...(up as number[])), bottom = Math.max(0, ...(under as number[]));
    const clicked = facts.levels.find((l) => l.axis === "z" && Math.abs(l.at - top) < 1e-6)?.faces.map(shapeOf).find((s) => s?.kind === "plane" && s.normal.z > 0);
    if (!clicked) throw new Error(`no face at ${top}`);
    const asked = thicknessFaces("top", clicked, facts);
    const found = thicknessPartner("top", clicked, facts, (f) => (asked.includes(f) ? shapeOf(f) : undefined), toView(basisOf("top"), { x, y, z: top }));
    const where = `${x.toFixed(1)}/${y.toFixed(1)} of ${w} x ${d} x ${h} with ${JSON.stringify(features.flatMap((f) => f.cuts))}`;
    if (typeof found !== "string" && Math.abs(found.value - (top - bottom)) < 1e-6) right++;
    else if (found === "unclear" && bottom > 0 && floors.filter((f) => f === bottom).length > 1) unclear++;
    else wrong.push(`${JSON.stringify(found)} instead of ${top - bottom} at ${where}`);
  }
  return { wrong, right, unclear };
}

describeUnless(skipUnlessNativeRelease, "the sheets of random built parts", () => {
  let shop: Workshop;
  beforeAll(async () => {
    shop = await workshop();
  }, 60_000);
  afterAll(async () => {
    await shop.close();
  });

  describe("say only what is true and leave nothing out without saying so", () => {
    it(`of ${PARTS} parts in every way of dimensioning`, { timeout: 30_000 + PARTS * 3000 }, async () => {
      const problems: string[] = [];
      const warnings = new Map<string, number>();
      let openings = 0, stated = 0, named = 0, overlapping = 0, outside = 0, built = 0;
      for (let seed = 1; seed <= PARTS; seed++) {
        const made = generate(seed);
        const way = WAYS[seed % WAYS.length]!;
        let finished: Finished;
        try {
          finished = await shop.sheet(made.size, [...made.openings, ...made.steps.map((s) => s.cut)], way);
        } catch (error) {
          problems.push(`seed ${seed}: ${String(error).slice(0, 200)}`);
          continue;
        }
        built++;
        openings += made.openings.length;
        const result = judge(made, way, finished);
        stated += result.stated;
        named += result.named;
        for (const w of finished.scene.warnings) warnings.set(w.kind, (warnings.get(w.kind) ?? 0) + 1);
        const fits = !finished.scene.warnings.some((w) => w.kind === "doesNotFit" || w.kind === "overlap");
        if (fits && clashes(finished.scene).length) overlapping++;
        if (fits && outsideFrame(finished.scene).length) outside++;
        for (const line of result.wrong) problems.push(`seed ${seed} (${way}): ${line}`);
      }
      if (process.env.HALFCUBE_DRAWING_PARTS)
        console.log(JSON.stringify({ parts: built, openings, stated, named, overlapping, outside, warnings: Object.fromEntries(warnings), problems: problems.length }), `\n${problems.slice(0, 60).join("\n")}`);
      expect(problems).toEqual([]);
      expect(shop.engine.schemaErrors).toEqual([]);
      expect(overlapping + outside).toBeLessThanOrEqual(Math.ceil(PARTS / 50));
    });
  });

  it(`measure the angles of ${PARTS} slanted plates as they were drawn, in all four fields`, { timeout: 30_000 + PARTS * 1500 }, async () => {
    const problems: string[] = [];
    let fields = 0, refused = 0;
    for (let seed = 1; seed <= PARTS; seed++) {
      const result = await angleProblems(shop, seed);
      fields += result.fields;
      refused += result.refused;
      problems.push(...result.wrong.map((line) => `seed ${seed}: ${line}`));
    }
    if (process.env.HALFCUBE_DRAWING_PARTS) console.log(JSON.stringify({ plates: PARTS, fields, refused, problems: problems.length }), `\n${problems.slice(0, 40).join("\n")}`);
    expect(problems).toEqual([]);
    expect(fields).toBeGreaterThan(PARTS * 8);
    expect(shop.engine.schemaErrors).toEqual([]);
  });

  it("find the thickness behind a clicked face, or say that it cannot be told", { timeout: 60_000 + PARTS * 1500 }, async () => {
    const problems: string[] = [];
    let right = 0, unclear = 0;
    for (let seed = 1; seed <= PARTS; seed++) {
      const result = await thicknessProblems(shop, seed);
      right += result.right;
      unclear += result.unclear;
      problems.push(...result.wrong.map((line) => `seed ${seed}: ${line}`));
    }
    if (process.env.HALFCUBE_DRAWING_PARTS) console.log(JSON.stringify({ boards: PARTS, right, unclear, problems: problems.length }), `\n${problems.slice(0, 25).join("\n")}`);
    expect(problems).toEqual([]);
    expect(right).toBeGreaterThan(unclear * 5);
  });
});
