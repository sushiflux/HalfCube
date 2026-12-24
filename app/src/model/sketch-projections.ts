// The projections of a sketch (SketchFeature.projections) on the model side: writing them into the document, checking a
// source before it is projected, finding which projection a projected element came from (the engine tags every element with it,
// protocol ProjectedOrigin), and undoing the link of one source ("Verknüpfung lösen"): its curves and points become own geometry of the
// sketch, held where they are by fix constraints, and every constraint that named them names the copy. Pure functions, tested in Node.
import { meshBodyIds } from "../document/analysis-resolve.ts";
import { bodiesBefore } from "../document/extrude-input.ts";
import type { HalfCubeDocument, ProjectionSource, SketchData, SketchFeature, SketchProjection } from "../document/types.ts";
import type { ProjectedGeometry, ProjectedPoint } from "../engine/generated/protocol.ts";
import type { ModifyDraft } from "./sketch-modify.ts";
import { Invalid } from "./sketch-shape.ts";

/** The document with the projections of the sketch featureId replaced; none (empty) leaves the field out, as a sketch without projections has it. */
export function withProjections(doc: HalfCubeDocument, featureId: string, projections: readonly SketchProjection[]): HalfCubeDocument {
  return {
    ...doc,
    timeline: doc.timeline.map((f) => {
      if (f.id !== featureId || f.type !== "sketch") return f;
      const { projections: _old, ...rest } = f;
      return projections.length > 0 ? { ...rest, projections: projections.map((p) => ({ ...p, sources: [...p.sources] })) } : rest;
    }),
  };
}

/** The body a source lies on. */
export function sourceBody(source: ProjectionSource): string {
  return source.kind === "bodyEdge" ? source.edge.body : source.kind === "bodyFace" ? source.face.body : source.body;
}

/** True when both lists of projections are the same (absent counts as empty). */
export function sameProjections(a: readonly SketchProjection[] | undefined, b: readonly SketchProjection[] | undefined): boolean {
  if (a === b) return true;
  return JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
}

/**
 * Why a source cannot be projected into the sketch featureId, or null: its body must be made by a step before the sketch (the engine
 * reads the bodies as the steps before the sketch left them; a later body would be a reference from the future), and it must have exact edges and
 * faces, which a mesh body has not, wherever its step is.
 */
export function projectionRefusal(doc: HalfCubeDocument, featureId: string, source: ProjectionSource): "projectLate" | "projectMesh" | null {
  if (meshBodyIds(doc).has(sourceBody(source))) return "projectMesh";
  return bodiesBefore(doc, featureId, null).includes(sourceBody(source)) ? null : "projectLate";
}

/** The projections without the source at index source of the entry at index entry; an entry left without sources goes. */
export function removeSourceAt(projections: readonly SketchProjection[], entry: number, source: number): readonly SketchProjection[] {
  const at = projections[entry];
  if (!at || source < 0 || source >= at.sources.length) return projections;
  const sources = at.sources.filter((_, k) => k !== source);
  return sources.length > 0 ? projections.map((p, k) => (k === entry ? { ...p, sources } : p)) : projections.filter((_, k) => k !== entry);
}

/** Which projection (index in projections) and which of its sources a projected element came from. */
export interface ProjectionIndex {
  projection: number;
  source: number;
}

type Tagged = { id: string; projection?: number; source?: number };

/** Every element of the projected geometry, curves first, then points. */
function elementsOf(g: ProjectedGeometry): Tagged[] {
  return [...g.lines, ...g.circles, ...g.arcs, ...(g.ellipses ?? []), ...(g.ellipseArcs ?? []), ...(g.splines ?? []), ...g.points];
}

/**
 * The projection a projected point or curve came from, or null: the edges and corners of the face a sketch lies on (they have none) and
 * ids the projected geometry does not have. Only what a projection brought in can have its link undone.
 */
export function projectionOf(projected: ProjectedGeometry | null | undefined, id: string): ProjectionIndex | null {
  if (!projected) return null;
  const e = elementsOf(projected).find((x) => x.id === id);
  return e && e.projection !== undefined && e.source !== undefined ? { projection: e.projection, source: e.source } : null;
}

/** True when the projected geometry has something that came from the source at (entry, source). */
export function hasGeometryOf(projected: ProjectedGeometry | null | undefined, entry: number, source: number): boolean {
  return projected ? elementsOf(projected).some((x) => x.projection === entry && x.source === source) : false;
}

/**
 * The ids of the projected geometry that goes away with the source (entry, source) when that source leaves the projections: its curves,
 * and its points that no curve of another source (or of the face the sketch lies on) still uses. A point shared with another source names
 * the first source that uses it (protocol ProjectedOrigin), so it can carry this source's tag and still stay; the engine names it after the
 * other source at the next rebuild.
 */
export function idsOfSource(projected: ProjectedGeometry, entry: number, source: number): ReadonlySet<string> {
  const mine = (x: Tagged) => x.projection === entry && x.source === source;
  const curves: (Tagged & { ends: (string | undefined)[] })[] = [
    ...projected.lines.map((l) => ({ ...l, ends: [l.p1, l.p2] })),
    ...projected.circles.map((c) => ({ ...c, ends: [c.center] })),
    ...projected.arcs.map((a) => ({ ...a, ends: [a.center, a.start, a.end] })),
    ...(projected.ellipses ?? []).map((e) => ({ ...e, ends: [e.center] })),
    ...(projected.ellipseArcs ?? []).map((e) => ({ ...e, ends: [e.center, e.start, e.end] })),
    ...(projected.splines ?? []).map((s) => ({ ...s, ends: [s.start, s.end] })),
  ];
  const out = new Set<string>();
  const used = new Set<string>();
  for (const c of curves) {
    if (mine(c)) out.add(c.id);
    else for (const end of c.ends) if (end !== undefined) used.add(end);
  }
  for (const p of projected.points) if (mine(p) && !used.has(p.id)) out.add(p.id);
  return out;
}

/** The projected geometry without the elements of ids (what the sketch is solved with until the engine answers again). */
export function withoutProjected(projected: ProjectedGeometry, ids: ReadonlySet<string>): ProjectedGeometry {
  const stays = (x: { id: string }) => !ids.has(x.id);
  return {
    points: projected.points.filter(stays),
    lines: projected.lines.filter(stays),
    circles: projected.circles.filter(stays),
    arcs: projected.arcs.filter(stays),
    ...(projected.ellipses ? { ellipses: projected.ellipses.filter(stays) } : {}),
    ...(projected.ellipseArcs ? { ellipseArcs: projected.ellipseArcs.filter(stays) } : {}),
    ...(projected.splines ? { splines: projected.splines.filter(stays) } : {}),
  };
}

/** The ids of the constraints and dimensions of the sketch that name one of ids (they go with a removed projection, as with a removed curve). */
export function constraintsOn(sketch: SketchData, ids: ReadonlySet<string>): ReadonlySet<string> {
  return new Set(sketch.constraints.filter((c) => c.refs.some((r) => ids.has(r))).map((c) => c.id));
}

/** The parts of the draft the copy of a projection needs. */
export type UnlinkDraft = Pick<ModifyDraft, "newPoint" | "line" | "circle" | "arc" | "ellipse" | "ellipseArc" | "spline" | "constraint" | "rewriteRefs">;

/** What undoing the link of one source did. */
export interface Unlinked {
  /** Projected id -> id of its own copy, for everything that leaves the projected geometry with it (the references were rewritten). */
  copies: ReadonlyMap<string, string>;
  /** The projected geometry without what came from that source (what the sketch is solved with until the engine answers again). */
  projected: ProjectedGeometry;
}

const isOne = (w: number) => Math.abs(w - 1) <= 1e-12;
/** A spline with weights other than 1 has no exact form as own geometry: own splines are not rational. */
export const isRational = (s: { weights?: readonly number[] }): boolean => s.weights?.some((w) => !isOne(w)) ?? false;

/**
 * Turns everything the source (entry, source) brought into the sketch into own geometry of the draft: every curve of it is copied (with
 * new points for its points) and held where it is by fix constraints (it stays exactly where the projection put it, the copy is no longer
 * worked out from the body), and the constraints that named a projected curve or a projected point that goes with it name the copy
 * instead. A point of it that another curve still uses (a corner shared with another source, or a corner of the face the sketch lies on)
 * stays projected; the copy gets a point of its own at the same place. A projected spline with weights other than 1 has no exact own form
 * (own splines are not rational) and refuses the whole change (Invalid unlinkRational): nothing is guessed.
 *
 * Every parameter of the copy is held exactly once. The solver counts a second hold of a point as a redundant constraint and refuses the
 * sketch (sketch_redundant), and a whole-body projection is made of curves that share their corners: the four edges of a box's outline
 * share four points, so a "fix" on each line would hold every corner twice. The holds are shared out as the comment "the holds" below says.
 */
export function unlinkSource(draft: UnlinkDraft, projected: ProjectedGeometry, entry: number, source: number): Unlinked {
  const mine = (x: Tagged) => x.projection === entry && x.source === source;
  const lines = projected.lines.filter(mine);
  const circles = projected.circles.filter(mine);
  const arcs = projected.arcs.filter(mine);
  const ellipses = (projected.ellipses ?? []).filter(mine);
  const ellipseArcs = (projected.ellipseArcs ?? []).filter(mine);
  const splines = (projected.splines ?? []).filter(mine);
  if (splines.some(isRational)) {
    throw new Invalid("A projected rational spline has no exact form as own geometry of the sketch; its link cannot be undone.", "unlinkRational");
  }
  const leaving = new Set<string>([...lines, ...circles, ...arcs, ...ellipses, ...ellipseArcs, ...splines].map((c) => c.id));
  // The points the curves that stay still use: they stay projected.
  const used = new Set<string>();
  const markUsed = (...ids: (string | undefined)[]) => ids.forEach((id) => id !== undefined && used.add(id));
  for (const l of projected.lines) if (!leaving.has(l.id)) markUsed(l.p1, l.p2);
  for (const c of projected.circles) if (!leaving.has(c.id)) markUsed(c.center);
  for (const a of projected.arcs) if (!leaving.has(a.id)) markUsed(a.center, a.start, a.end);
  for (const e of projected.ellipses ?? []) if (!leaving.has(e.id)) markUsed(e.center);
  for (const e of projected.ellipseArcs ?? []) if (!leaving.has(e.id)) markUsed(e.center, e.start, e.end);
  for (const s of projected.splines ?? []) if (!leaving.has(s.id)) markUsed(s.start, s.end);
  const pointById = new Map(projected.points.map((p) => [p.id, p] as const));
  // A point leaves when it came from this source and no curve that stays uses it.
  const pointLeaves = (p: ProjectedPoint) => mine(p) && !used.has(p.id);

  // An open spline that runs through its first and last pole (clamped) takes the projected end points as those poles; else they become
  // points of their own (held like the rest).
  const clampedEnd = (s: (typeof splines)[number], k: number): string | undefined => {
    const end = k === 0 ? s.start : k === s.poles.length - 1 ? s.end : undefined;
    const q = end !== undefined ? pointById.get(end) : undefined;
    const p = s.poles[k]!;
    return end !== undefined && q && Math.abs(q.x - p.x) <= 1e-9 && Math.abs(q.y - p.y) <= 1e-9 ? end : undefined;
  };

  // ---- the holds
  // A "fix" on a circle, an arc, an ellipse (arc) or a spline holds every point that determines it (an arc: centre, start and end), a
  // "fix" on a line both of its ends. `taken` is the set of projected points whose own copy is held already. The curves that are held as a
  // whole come first. One of them that shares a point with an earlier one cannot leave that point out, so it gets a point of its own there
  // (the profiles are found from the geometry, so the two curves still meet). The lines come last: a line whose two ends are free is held
  // with one "fix", any other line holds only the end that is still free, and a line between two held points needs no hold.
  const taken = new Set<string>();
  /** For a curve held as a whole: the projected points it shares with a curve held before it, which it copies privately. */
  const privateOf = new Map<object, ReadonlySet<string>>();
  const holdWhole = (curve: object, shared: readonly string[]) => {
    const own = new Set(shared.filter((id) => taken.has(id)));
    for (const id of shared) if (!own.has(id)) taken.add(id);
    privateOf.set(curve, own);
  };
  for (const c of circles) holdWhole(c, [c.center]);
  for (const a of arcs) holdWhole(a, [a.center, a.start, a.end]);
  for (const e of ellipses) holdWhole(e, [e.center]);
  for (const e of ellipseArcs) holdWhole(e, [e.center, e.start, e.end]);
  for (const s of splines) holdWhole(s, s.poles.flatMap((_, k) => clampedEnd(s, k) ?? []));

  const copies = new Map<string, string>();
  const ownPoint = new Map<string, string>();
  /** The own point for a projected one: the same for every curve, except for a curve that must have a point of its own there (privateOf). */
  const pointCopy = (id: string, curve?: object): string => {
    const p = pointById.get(id);
    if (!p) throw new Error(`The projected geometry has no point "${id}".`);
    if (curve && privateOf.get(curve)?.has(id)) return draft.newPoint(p.x, p.y);
    const known = ownPoint.get(id);
    if (known) return known;
    const own = draft.newPoint(p.x, p.y);
    ownPoint.set(id, own);
    if (pointLeaves(p)) copies.set(id, own);
    return own;
  };
  const at = (x: number, y: number) => draft.newPoint(x, y);
  const copyOf = new Map<object, string>();
  // A line between the same two points as one copied before is that line: the outline of a body can name an edge twice, and two own lines
  // on top of each other would be a duplicate.
  const lineOfEnds = new Map<string, string>();
  const heldLines: { line: (typeof lines)[number]; id: string }[] = [];
  for (const l of lines) {
    const key = l.p1 < l.p2 ? `${l.p1}|${l.p2}` : `${l.p2}|${l.p1}`;
    const twin = lineOfEnds.get(key);
    if (twin !== undefined) {
      copies.set(l.id, twin);
      continue;
    }
    const id = draft.line(pointCopy(l.p1), pointCopy(l.p2));
    lineOfEnds.set(key, id);
    copies.set(l.id, id);
    heldLines.push({ line: l, id });
  }
  for (const c of circles) {
    const id = draft.circle(pointCopy(c.center, c), c.radius);
    copies.set(c.id, id);
    copyOf.set(c, id);
  }
  for (const a of arcs) {
    const id = draft.arc(pointCopy(a.center, a), pointCopy(a.start, a), pointCopy(a.end, a));
    copies.set(a.id, id);
    copyOf.set(a, id);
  }
  // The own ellipse is given by its centre and the ends of its axes, the minor one a quarter turn counter-clockwise from the major one.
  const axes = (center: string, e: { majorAxis: { x: number; y: number }; majorRadius: number; minorRadius: number }) => {
    const c = pointById.get(center);
    if (!c) throw new Error(`The projected geometry has no point "${center}".`);
    const { x: ux, y: uy } = e.majorAxis;
    return {
      major: at(c.x + ux * e.majorRadius, c.y + uy * e.majorRadius),
      minor: at(c.x - uy * e.minorRadius, c.y + ux * e.minorRadius),
    };
  };
  for (const e of ellipses) {
    const center = pointCopy(e.center, e);
    const { major, minor } = axes(e.center, e);
    const id = draft.ellipse(center, major, minor);
    copies.set(e.id, id);
    copyOf.set(e, id);
  }
  for (const e of ellipseArcs) {
    const center = pointCopy(e.center, e);
    const { major, minor } = axes(e.center, e);
    const id = draft.ellipseArc(center, major, minor, pointCopy(e.start, e), pointCopy(e.end, e));
    copies.set(e.id, id);
    copyOf.set(e, id);
  }
  for (const s of splines) {
    const poles = s.poles.map((p, k) => {
      const end = clampedEnd(s, k);
      return end !== undefined ? pointCopy(end, s) : at(p.x, p.y);
    });
    const id = draft.spline({ degree: s.degree, poles, knots: [...s.knots], mults: [...s.mults], ...(s.periodic ? { periodic: true as const } : {}) });
    copies.set(s.id, id);
    copyOf.set(s, id);
  }
  // Points of the source that no curve of it has (the crossing points of an edge with the plane, an edge seen end-on).
  const loose: string[] = [];
  for (const p of projected.points) if (pointLeaves(p) && !ownPoint.has(p.id)) loose.push(pointCopy(p.id));

  for (const group of [circles, arcs, ellipses, ellipseArcs, splines] as readonly object[][]) {
    for (const c of group) draft.constraint("fix", [copyOf.get(c)!]);
  }
  const free = (id: string) => !taken.has(id);
  const partial: typeof heldLines = [];
  for (const h of heldLines) {
    if (free(h.line.p1) && free(h.line.p2)) {
      draft.constraint("fix", [h.id]);
      taken.add(h.line.p1);
      taken.add(h.line.p2);
    } else {
      partial.push(h);
    }
  }
  for (const h of partial) {
    for (const end of [h.line.p1, h.line.p2]) {
      if (!free(end)) continue;
      draft.constraint("fix", [ownPoint.get(end)!]);
      taken.add(end);
    }
  }
  for (const id of loose) draft.constraint("fix", [id]);
  if (copies.size > 0) draft.rewriteRefs(copies);

  const stays = (x: Tagged) => !copies.has(x.id) && !leaving.has(x.id);
  const rest: ProjectedGeometry = {
    points: projected.points.filter(stays),
    lines: projected.lines.filter(stays),
    circles: projected.circles.filter(stays),
    arcs: projected.arcs.filter(stays),
    ...(projected.ellipses ? { ellipses: projected.ellipses.filter(stays) } : {}),
    ...(projected.ellipseArcs ? { ellipseArcs: projected.ellipseArcs.filter(stays) } : {}),
    ...(projected.splines ? { splines: projected.splines.filter(stays) } : {}),
  };
  return { copies, projected: rest };
}

export type ProjectionMode = SketchProjection["mode"];

/** The two tools: "Projizieren" (edges exactly, faces as their edges, bodies as their outline) and "Schnittmenge" (the section with the sketch plane). */
export type ProjectionTool = "project" | "intersect";

/**
 * How a source picked with a tool is projected. "Projizieren" takes a whole body as its outline (silhouette), the boundary of its
 * shadow on the sketch plane; an edge or a face is projected as it is. "Schnittmenge" cuts everything with the plane.
 */
export function modeFor(tool: ProjectionTool, source: ProjectionSource): ProjectionMode {
  if (tool === "intersect") return "intersect";
  return source.kind === "body" ? "silhouette" : "project";
}

/** A key that is equal for the same source (the same edge, face or body of the same body). */
export function sourceKey(source: ProjectionSource): string {
  switch (source.kind) {
    case "bodyEdge": return `edge ${source.edge.body} ${source.edge.edge}`;
    case "bodyFace": return `face ${source.face.body} ${source.face.face}`;
    case "body": return `body ${source.body}`;
  }
}

/**
 * The projections after adding sources picked with a tool: every source not yet projected in its mode joins the first linked entry
 * of that mode (a new entry when there is none). A source already projected in that mode is left alone, so picking it again changes
 * nothing. Returns the same array when nothing is new.
 */
export function addSources(projections: readonly SketchProjection[], tool: ProjectionTool, sources: readonly ProjectionSource[]): readonly SketchProjection[] {
  const out = projections.map((p) => ({ ...p, sources: [...p.sources] }));
  let changed = false;
  for (const source of sources) {
    const mode = modeFor(tool, source);
    const key = sourceKey(source);
    if (out.some((p) => p.mode === mode && p.sources.some((s) => sourceKey(s) === key))) continue;
    const entry = out.find((p) => p.mode === mode && p.linked);
    if (entry) entry.sources.push(source);
    else out.push({ mode, sources: [source], linked: true });
    changed = true;
  }
  return changed ? out : projections;
}

/** The projections without a source (in every entry); an entry left without sources is removed. Returns the same array when it was not there. */
export function removeSource(projections: readonly SketchProjection[], source: ProjectionSource): readonly SketchProjection[] {
  const key = sourceKey(source);
  if (!projections.some((p) => p.sources.some((s) => sourceKey(s) === key))) return projections;
  return projections
    .map((p) => ({ ...p, sources: p.sources.filter((s) => sourceKey(s) !== key) }))
    .filter((p) => p.sources.length > 0);
}

/** The projections without every source on a body (the body was deleted from the timeline before the sketch, for example). */
export function removeBody(projections: readonly SketchProjection[], body: string): readonly SketchProjection[] {
  const on = (s: ProjectionSource): boolean => (s.kind === "bodyEdge" ? s.edge.body : s.kind === "bodyFace" ? s.face.body : s.body) === body;
  if (!projections.some((p) => p.sources.some(on))) return projections;
  return projections.map((p) => ({ ...p, sources: p.sources.filter((s) => !on(s)) })).filter((p) => p.sources.length > 0);
}

/** Where a source is projected in a mode: the index of its entry and its index there, or null when it is not. */
export function sourceIndex(projections: readonly SketchProjection[], mode: ProjectionMode, source: ProjectionSource): ProjectionIndex | null {
  const key = sourceKey(source);
  for (let e = 0; e < projections.length; e++) {
    const p = projections[e]!;
    if (p.mode !== mode) continue;
    const k = p.sources.findIndex((s) => sourceKey(s) === key);
    if (k >= 0) return { projection: e, source: k };
  }
  return null;
}

/** The sketch's projections, never undefined. */
export const projectionsOf = (f: SketchFeature): readonly SketchProjection[] => f.projections ?? [];
