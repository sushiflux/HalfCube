// The threads of a drawing: which cosmetic threads the shown bodies have and where they lie, and the lines that show them in a view. Seen along its axis a thread is a
// thin three-quarter circle, seen from the side two thin lines and a wide one where it ends before its face does. The engine draws none of this, because such a thread is
// no geometry. Whether a line is seen is taken from the outline of the same face, never guessed: where there is no such outline, there is no line. Pure functions.
import type { DrawingView, Feature, HoleFeature, Vec3 } from "../document/types.ts";
import type { BodyFace, DrawingShape, StepStatus, ThreadGeometry } from "../engine/generated/protocol.ts";
import { profileDepth } from "../steps/thread/standards.ts";
import type { FlatCurve, FlatPoint, ViewLine, ViewLines } from "./curves.ts";
import type { PaperView } from "./dimension.ts";
import { drawnIn, paperCurve } from "./lines.ts";
import { stroke } from "./marks.ts";
import { LINE_WIDTHS, type SceneStroke, type ShownBody } from "./types.ts";
import { toView, type ViewBasis } from "./viewspace.ts";

/** Below this two places of the model are the same, in mm. */
const NEAR = 1e-3;
/** A length or a part of a direction below this is nothing. */
const TINY = 1e-6;
/** What stands behind the name of a face in that of one of its pieces. */
const PIECE = /#[^:|@#]+$/;

const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const plus = (a: Vec3, b: Vec3, by: number): Vec3 => ({ x: a.x + b.x * by, y: a.y + b.y * by, z: a.z + b.z * by });

// ------------------------------------------------------------------------------------------------ which threads there are

/** A thread as its step reported it. */
export interface ThreadSource {
  readonly step: string;
  /** The body the step made it on and the name of the round face there. */
  readonly body: string;
  readonly face: string;
  /** The size as the standard names it, such as M8. */
  readonly size: string;
  readonly pitch: number;
  readonly internal: boolean;
  /** Its groove is cut into the body, so it has edges of its own and gets no lines here. */
  readonly modelled: boolean;
  /** Over the whole length of its face, however long that is now. */
  readonly whole: boolean;
  /** It begins where the face does; it reaches the other end of it. */
  readonly fromStart: boolean;
  readonly toEnd: boolean;
  readonly faceDiameter: number;
  readonly majorDiameter: number;
  readonly minorDiameter: number;
  readonly length: number;
  readonly origin: Vec3;
  readonly direction: Vec3;
  /**
   * Where the face is now, in the coordinates of the body as it is built, with `origin` in the same; undefined when it is not known where on its face the thread lies now,
   * or the step did not report it.
   */
  readonly built?: { readonly body: string; readonly face: string };
  /** A later step put another thread on this very face; copies made before still have this one. */
  readonly replaced?: true;
}

type ThreadBody = { readonly id: string; readonly faces: readonly Pick<BodyFace, "name" | "absorbed">[] };

const ZERO: Vec3 = { x: 0, y: 0, z: 0 };
const moves = (f: Feature): readonly string[] => ((f.type === "move" || f.type === "align") && !f.copy ? f.objects : f.type === "scale" ? f.bodies : []);

type Unbuilt = Omit<ThreadSource, "built">;

/** The nominal and the core diameter: that of the size where the step stores it, as the reported one of a hole is worked out from its drill. */
function diametersOf(stored: number | undefined, reported: number, pitch: number) {
  const majorDiameter = stored ?? reported;
  return { majorDiameter, minorDiameter: majorDiameter - 2 * profileDepth(pitch) };
}

function reportedBy(feature: Feature, t: ThreadGeometry): Unbuilt | undefined {
  const thread = feature.type === "thread" ? feature : feature.type === "hole" ? feature.thread : undefined;
  if (!thread) return undefined;
  const at = {
    step: feature.id, body: t.face.body, face: t.face.face, size: thread.size, internal: t.internal, pitch: t.pitch, faceDiameter: t.faceDiameter, length: t.length, origin: t.origin, direction: t.direction,
    ...diametersOf(thread.diameter?.value, t.majorDiameter, t.pitch),
  };
  if (feature.type === "thread") return { ...at, modelled: feature.modelled, whole: feature.full, fromStart: !feature.offset?.value, toEnd: feature.full || t.clipped === true };
  const whole = !thread.length;
  // That of a hole begins at its mouth.
  return { ...at, modelled: false, whole, fromStart: true, toEnd: whole || t.clipped === true };
}

/** The walls of the holes of a step that have a thread and are not in its report, because something already there cuts them into pieces. */
function unreportedBy(feature: HoleFeature, reported: readonly ThreadGeometry[]): Unbuilt[] {
  const { id, body, placement, thread, diameter, depth } = feature;
  if (!thread) return [];
  const sites = placement.kind === "face" ? ["face"] : placement.points.flatMap((p) => (p.kind === "sketchPoint" ? [p.point] : p.kind === "sketchCurve" ? [p.curve] : []));
  const pitch = thread.pitch.value;
  return sites
    .map((site) => `${id}:hole:${site}:wall`)
    .filter((wall) => !reported.some((t) => t.face.face.startsWith(wall)))
    .map((face) => ({
      step: id, body, face, size: thread.size, internal: true, pitch, modelled: false, whole: !thread.length, fromStart: true, toEnd: !thread.length, faceDiameter: diameter.value,
      ...diametersOf(thread.diameter?.value, diameter.value + 2 * profileDepth(pitch), pitch), length: (thread.length ?? depth)?.value ?? 0, origin: ZERO, direction: ZERO,
    }));
}

/** The name of a face without the number of its piece. */
const wholeName = (face: string): string => face.replace(PIECE, "");

/** The threads of the model as it is built. `bodies`: all of them, not only the shown ones. */
export function threadSources(timeline: readonly Feature[], steps: readonly StepStatus[], bodies: readonly ThreadBody[]): ThreadSource[] {
  const states = new Map(steps.map((s) => [s.featureId, s]));
  const works = (id: string): boolean => ["ok", "warning"].includes(states.get(id)?.state ?? "");
  /** The faces that have a thread in the end. */
  const threaded = new Set(steps.flatMap((s) => (works(s.featureId) ? (s.threadsNow ?? s.threads ?? []).map((t) => wholeName(t.face.face)) : [])));
  return timeline.flatMap((feature, i) => {
    if (!works(feature.id)) return [];
    const { threads: reported = [], threadsNow } = states.get(feature.id)!;
    const placed = reported.flatMap((t): ThreadSource[] => {
      // Later steps may have moved it, put it into another body or cut a part of it away: then this says where it lies.
      const now = threadsNow?.find((n) => wholeName(n.face.face) === wholeName(t.face.face));
      const made = reportedBy(feature, now ?? t);
      if (!made) return [];
      const source = { ...made, body: t.face.body, face: t.face.face };
      // A body that was joined into another one took its faces along; pieces of the face lie on the same cylinder.
      const inBody = (b: ThreadBody) => b.faces.filter((f) => f.name === source.face || f.name.startsWith(`${source.face}#`)).map((f) => ({ body: b.id, face: f.name }))[0];
      const own = bodies.find((b) => b.id === (now ?? t).face.body), built = (own && inBody(own)) ?? bodies.flatMap((b) => inBody(b) ?? [])[0];
      // Without a word about it there a body that was moved leaves it open.
      const sure = now !== undefined || !timeline.slice(i + 1).some((f) => works(f.id) && moves(f).some((b) => b === source.body || b === built?.body));
      const replaced = threadsNow !== undefined && !now && threaded.has(wholeName(source.face));
      return [{ ...source, ...(built && sure ? { built } : {}), ...(replaced ? { replaced } : {}) }];
    });
    return feature.type === "hole" ? [...placed, ...unreportedBy(feature, reported)] : placed;
  });
}

/** A thread on a face of a shown body: the one its step made it on, or a copy of that. */
export interface ThreadPlace {
  readonly source: ThreadSource;
  /** The body, by its place in the shown bodies. */
  readonly entry: number;
  /** The names the face has now; several when it was cut into pieces. */
  readonly faces: readonly string[];
}

/** What stands behind the name of a face in that of its copies (@) and pieces (#). */
const COPY_OR_PIECE = /^(?:[@#][^:|@#]+)*$/;

/** Where the shown bodies have these threads. A pattern or a mirror image copies them with the hole although its step reports none. */
export function threadPlaces(sources: readonly ThreadSource[], shown: readonly ShownBody[], bodies: readonly ThreadBody[]): ThreadPlace[] {
  const byBody = new Map(bodies.map((b) => [b.id, b]));
  return shown.flatMap(({ body }, entry) =>
    sources.flatMap((source): ThreadPlace[] => {
      const places = new Map<string, string[]>();
      for (const { name, absorbed } of byBody.get(body)?.faces ?? []) {
        const own = name.startsWith(source.face) && COPY_OR_PIECE.test(name.slice(source.face.length));
        if (!own && !absorbed?.includes(source.face)) continue;
        const whole = wholeName(name);
        if (source.replaced && whole === wholeName(source.face)) continue;
        places.set(whole, [...(places.get(whole) ?? []), name]);
      }
      return [...places.values()].map((faces) => ({ source, entry, faces }));
    }),
  );
}

// ------------------------------------------------------------------------------------------------ where they lie

/** The shapes drawing.anchors tells of round faces; undefined: no answer. */
export interface ThreadShapes {
  /** Of ThreadSource.built, in the coordinates of the body. Only asked for a thread that does not cover its whole face. */
  readonly built: (body: string, face: string) => DrawingShape | undefined;
  /** Of a face of a place, in the space of the drawing. */
  readonly shown: (entry: number, face: string) => DrawingShape | undefined;
  /** How long a round face is, where the facts of the body say it. */
  readonly length?: (entry: number, face: string) => number | undefined;
}

/**
 * Why a thread has no lines. changed: its face has another diameter than when the thread was made, so it is not this thread any more. unplaced: it covers a part of its
 * face, and it cannot be told where that begins, because the face became one with another one or the hole was cut into pieces. noRoom: the face is as large as the thread, so its
 * line would lie on the edge.
 */
export type ThreadProblem = "changed" | "unplaced" | "noRoom";

/** A thread at the place the sheet shows it. */
export interface SheetThread extends ThreadPlace {
  readonly problem?: ThreadProblem;
  /** The axis in the space of the drawing: the point where the thread begins, any point of the axis when it covers its whole face, and the way it runs. Absent with a problem. */
  readonly axis?: { readonly at: Vec3; readonly along: Vec3 };
  /** It reaches the end of the face it runs towards. */
  readonly toEnd: boolean;
}

type Cylinder = Extract<DrawingShape, { kind: "cylinder" }>;

/** How a thread lies against the cylinder of its face. Copying, mirroring and placing a body keep that. */
function onCylinder(source: ThreadSource, cylinder: DrawingShape | undefined): { readonly from: number; readonly way: 1 | -1 } | undefined {
  if (cylinder?.kind !== "cylinder" || Math.abs(2 * cylinder.radius - source.faceDiameter) > NEAR) return undefined;
  const from = dot(plus(source.origin, cylinder.at, -1), cylinder.axis), on = plus(cylinder.at, cylinder.axis, from), way = dot(source.direction, cylinder.axis);
  if (Math.hypot(on.x - source.origin.x, on.y - source.origin.y, on.z - source.origin.z) > NEAR || Math.abs(way) < 1 - TINY) return undefined;
  return { from, way: way > 0 ? 1 : -1 };
}

/** Puts the threads where their faces are. One whose face has no answer yet is left out; one that cannot be drawn says why. */
export function threadsOnSheet(places: readonly ThreadPlace[], shapes: ThreadShapes): SheetThread[] {
  return places.flatMap((place): SheetThread[] => {
    const { source, entry, faces } = place;
    const shape = shapes.shown(entry, faces[0]!);
    if (!shape) return [];
    const known = shapes.length?.(entry, faces[0]!);
    const toEnd = source.toEnd || (known !== undefined && source.fromStart && source.length > known - NEAR);
    const without = (problem: ThreadProblem): SheetThread[] => [{ ...place, toEnd, problem }];
    if (shape.kind !== "cylinder" || Math.abs(2 * shape.radius - source.faceDiameter) > NEAR) return without("changed");
    if (source.internal ? source.majorDiameter < source.faceDiameter + NEAR : source.minorDiameter > source.faceDiameter - NEAR) return without("noRoom");
    // A face that took this one in is longer than it was.
    const own = faces[0]!.startsWith(source.face);
    if (source.whole && own) return [{ ...place, toEnd, axis: { at: shape.at, along: shape.axis } }];
    const lies = own && source.built ? onCylinder(source, shapes.built(source.built.body, source.built.face)) : undefined;
    if (!lies) return without("unplaced");
    const { at, axis }: Cylinder = shape;
    return [{ ...place, toEnd, axis: { at: plus(at, axis, lies.from), along: { x: axis.x * lies.way, y: axis.y * lies.way, z: axis.z * lies.way } } }];
  });
}

// ------------------------------------------------------------------------------------------------ their lines in a view

/** A line of a thread in the coordinates of a view, like a ViewLine. */
export interface ThreadLine {
  readonly curve: FlatCurve;
  readonly visible: boolean;
  /** As wide as a visible edge: the end of a thread. Absent: thin. */
  readonly wide?: true;
  readonly entry: number;
  readonly step: string;
}

export interface ThreadLines {
  readonly lines: readonly ThreadLine[];
  /** Threads this view sees at a slant and does not draw; said beside the view. Always empty for a pictorial view. */
  readonly slanted: readonly SheetThread[];
}

type Span = readonly [number, number];

function union(spans: readonly Span[]): Span[] {
  const out: [number, number][] = [];
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && from <= last[1] + TINY) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** The parts of `spans` that lie in `range` and in none of `taken`. */
function within(range: Span, spans: readonly Span[], taken: readonly Span[] = []): Span[] {
  const out: Span[] = [];
  for (const [low, high] of union(spans)) {
    let from = Math.max(low, range[0]);
    const to = Math.min(high, range[1]);
    for (const [a, b] of union(taken)) {
      if (b <= from || a >= to) continue;
      if (a > from + TINY) out.push([from, a]);
      from = b;
    }
    if (to > from + TINY) out.push([from, to]);
  }
  return out;
}

const TURN = 2 * Math.PI;
/** The circle of a thread leaves its upper right quarter open. */
const THREE_QUARTERS: Span = [Math.PI / 2, TURN];

/** The part of a full turn, counter-clockwise from the right, that a circle or arc covers. */
function turnOf(c: Extract<FlatCurve, { kind: "circle" | "arc" }>): Span[] {
  if (c.kind === "circle") return [[0, TURN]];
  const [first, last] = c.clockwise ? [c.end, c.start] : [c.start, c.end];
  const angle = (p: FlatPoint): number => (Math.atan2(p.y - c.center.y, p.x - c.center.x) + TURN) % TURN;
  const from = angle(first), sweep = (angle(last) - from + TURN) % TURN || TURN;
  return from + sweep > TURN ? [[from, TURN], [0, from + sweep - TURN]] : [[from, from + sweep]];
}

/** The steps and places of holes in the name of an edge or face, without the copies. */
export const holesIn = (name: string): string[] => [...name.matchAll(/(?:^|[|:])([^:|@#]+:hole:[^:|@#]+)/g)].map((m) => m[1]!);

interface LineAsk {
  readonly threads: readonly SheetThread[];
  /** Every line of the view as the engine gave it, before anything is shortened or cut out of it. */
  readonly lines: ViewLines;
  readonly basis: ViewBasis;
  /** Of a detail: the view it is taken from. */
  readonly view: DrawingView;
  readonly bodies: readonly ShownBody[];
  /** Of a section: how far towards the eye each piece of the cut lies, as it is asked (DrawingSectionLeg.at). */
  readonly cutsAt?: readonly number[];
}

/** The lines of the threads in one view. They go under the edges of the view, and through whatever is done to its curves (shortened, cut out for a detail). */
export function threadLines({ threads, lines, basis, view, bodies, cutsAt }: LineAsk): ThreadLines {
  if (view.noThreads || view.kind === "pictorial") return { lines: [], slanted: [] };
  const isDrawn = drawnIn(view, bodies);
  // An edge where a rounding runs into the hole is not drawn and still says that the hole is seen.
  const isThere = drawnIn({ ...view, hidden: true, smooth: true }, bodies);
  const leftOut = new Set(view.omitted.flatMap((l) => (l.kind === "body" ? [`${l.at.body} ${(l.at.path ?? []).join("/")}`] : [])));
  const out = new Map<string, ThreadLine>();
  const slanted: SheetThread[] = [];
  const add = (thread: SheetThread, curve: FlatCurve, visible: boolean, wide = false): void => {
    if (!visible && !view.hidden) return;
    const key = `${thread.entry} ${wide} ${JSON.stringify(curve, (_, v: unknown) => (typeof v === "number" ? Math.round(v * 1e4) + 0 : v))}`;
    // The pieces of a face can show the same line twice; the seen one counts.
    if (visible || !out.get(key)?.visible) out.set(key, { curve, visible, entry: thread.entry, step: thread.source.step, ...(wide && visible ? { wide: true as const } : {}) });
  };

  for (const thread of threads) {
    const { source, axis, entry } = thread, body = bodies[entry];
    if (source.modelled || !axis || !body || leftOut.has(`${body.body} ${body.path.join("/")}`)) continue;
    const away = dot(axis.along, basis.towards);
    const of = lines.lines.filter((l) => l.entry === entry);
    if (Math.abs(away) > 1 - TINY) alongAxis(thread, axis, away > 0, of.filter(isThere), basis, cutsAt, add);
    else if (Math.abs(away) < TINY) acrossAxis(thread, axis, of, isDrawn, basis, add);
    else slanted.push(thread);
  }
  return { lines: [...out.values()], slanted };
}

type Axis = NonNullable<SheetThread["axis"]>;
type Add = (thread: SheetThread, curve: FlatCurve, visible: boolean, wide?: boolean) => void;

/** Seen along its axis: the three-quarter circle, as far as the circle of the hole or bolt is seen. `away`: the thread runs towards the eye, which sees its far end. */
function alongAxis(thread: SheetThread, axis: Axis, away: boolean, lines: readonly ViewLine[], basis: ViewBasis, cutsAt: readonly number[] | undefined, add: Add): void {
  const { source } = thread, centre = toView(basis, axis.at), r = source.faceDiameter / 2;
  const own = new Set(holesIn(source.face));
  const seen: Span[] = [], hidden: Span[] = [], cut: Span[] = [];
  for (const { curve: c, name, visible, class: kind } of lines) {
    if ((c.kind !== "circle" && c.kind !== "arc") || Math.abs(c.radius - r) > NEAR || Math.hypot(c.center.x - centre.u, c.center.y - centre.v) > NEAR) continue;
    // Another hole may lie in the same line behind or before this one.
    const others = holesIn(name);
    if (others.length && !others.some((h) => own.has(h))) continue;
    (!visible ? hidden : kind === "cut" ? cut : seen).push(...turnOf(c));
  }
  // The eye sees the thread only where nothing of the plain hole or bolt lies before it.
  const reaches = away ? thread.toEnd : source.fromStart;
  const inThread = (w: number): boolean => {
    const at = (w - centre.w) * (away ? 1 : -1);
    return source.whole || (at > -NEAR && at < source.length + NEAR);
  };
  const cutThere = cut.length > 0 && (source.whole || (cutsAt !== undefined && cutsAt.length > 0 && cutsAt.every(inThread)));
  const visible = [...(reaches ? seen : []), ...(cutThere ? cut : [])];
  const radius = (source.internal ? source.majorDiameter : source.minorDiameter) / 2;
  const point = (angle: number): FlatPoint => ({ x: centre.u + radius * Math.cos(angle), y: centre.v + radius * Math.sin(angle) });
  const arc = ([from, to]: Span): FlatCurve => ({ kind: "arc", center: { x: centre.u, y: centre.v }, radius, start: point(from), end: point(to) });
  for (const span of within(THREE_QUARTERS, visible)) add(thread, arc(span), true);
  for (const span of within(THREE_QUARTERS, [...seen, ...cut, ...hidden], visible)) add(thread, arc(span), false);
}

/** Seen from the side: a line beside each outline of the face, and one across where the thread ends and the face goes on. */
function acrossAxis(thread: SheetThread, axis: Axis, lines: readonly ViewLine[], isDrawn: (line: ViewLine) => boolean, basis: ViewBasis, add: Add): void {
  const { source, faces } = thread, start = toView(basis, axis.at), way = toView(basis, axis.along);
  const r = source.faceDiameter / 2, thin = (source.internal ? source.majorDiameter : source.minorDiameter) / 2;
  const point = (s: number, c: number): FlatPoint => ({ x: start.u + way.u * s - way.v * c, y: start.v + way.v * s + way.u * c });
  const pieces: { readonly side: number; readonly from: number; readonly to: number; readonly visible: boolean; readonly thin: number; readonly major: number }[] = [];
  let low = Infinity, high = -Infinity;
  for (const line of lines) {
    const { curve: c } = line;
    if (c.kind !== "line" || (line.class !== "outline" && line.class !== "cut") || !faces.includes(line.name)) continue;
    const [p, q] = [c.start, c.end].map(({ x, y }) => {
      const u = x - start.u, v = y - start.v;
      return { s: u * way.u + v * way.v, c: v * way.u - u * way.v };
    }) as [{ s: number; c: number }, { s: number; c: number }];
    if (Math.abs(p.c - q.c) > NEAR || Math.abs(p.s - q.s) < TINY || Math.abs(p.c) > r + NEAR || Math.abs(p.c) < NEAR) continue;
    const from = Math.min(p.s, q.s), to = Math.max(p.s, q.s);
    low = Math.min(low, from);
    high = Math.max(high, to);
    // Beside the axis a cut meets the hole and the thread nearer to each other's middle; outside of the smaller one it does not meet that at all.
    const beside = thin * thin - r * r + p.c * p.c;
    if (!isDrawn(line) || beside <= NEAR * NEAR) continue;
    const at = Math.sqrt(beside);
    pieces.push({ side: Math.sign(p.c), from, to, visible: line.visible, thin: at, major: source.internal ? at : Math.abs(p.c) });
  }
  const threaded: Span = source.whole ? [-Infinity, Infinity] : [0, source.length];
  for (const piece of pieces)
    for (const [from, to] of within(threaded, [[piece.from, piece.to]])) add(thread, { kind: "line", start: point(from, piece.side * piece.thin), end: point(to, piece.side * piece.thin) }, piece.visible);
  if (source.whole) return;
  for (const end of [0, source.length]) {
    if (end < low + NEAR || end > high - NEAR) continue;
    // Each half belongs to the outline on its side, so one that is covered or cut away takes only its own half with it.
    const half = (side: number) => pieces.filter((p) => p.side === side && p.from < end + NEAR && p.to > end - NEAR).sort((a, b) => Number(b.visible) - Number(a.visible))[0];
    const left = half(1), right = half(-1);
    const across = (from: number, to: number, visible: boolean): void => add(thread, { kind: "line", start: point(end, from), end: point(end, to) }, visible, true);
    if (left && right && left.visible === right.visible) across(-right.major, left.major, left.visible);
    else {
      if (left) across(0, left.major, left.visible);
      if (right) across(-right.major, 0, right.visible);
    }
  }
}

/** The lines on the paper; `dash`: that of the hidden edges of the view. They belong to the view and not to an edge, so no dimension takes hold of them. */
export function threadStrokes(view: string, lines: readonly ThreadLine[], paper: PaperView, dash: readonly number[]): SceneStroke[] {
  return lines.flatMap((line) => {
    const curve = paperCurve(paper, line.curve);
    return curve ? [stroke({ kind: "view", id: view }, [curve], line.wide ? LINE_WIDTHS.edge : LINE_WIDTHS.thin, line.visible ? undefined : dash)] : [];
  });
}
