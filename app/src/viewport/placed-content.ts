// The content of the 3D view at the places it is shown at: what the host hands over in the ids and coordinates of the document becomes one thing per place,
// named by its scene id (scene-id.ts). Bodies carry their placement and keep their arrays, so the view draws every place of a part from one mesh; what is small
// (the curves of a sketch, construction geometry, the lines of an analysis) gets its coordinates worked out here. A document without occurrences goes
// through unchanged: the same objects come back. Pure functions, no three.js, tested in Node.
import { applyDirection, applyPlacement, type Placement } from "../assembly/placement.ts";
import type { ConstructionPickable } from "./construction-pick.ts";
import type { Vec3 } from "./math.ts";
import type { PaleContent } from "./pale.ts";
import { xyzFrom, type XyzArray } from "./render-origin.ts";
import { sceneIdOf, type SceneId } from "./scene-id.ts";
import type { CosmeticThread } from "./thread-cosmetic.ts";
import type { AnalysisContent, AnalysisGuide, AnalysisMarker, AnalysisNumber, BodyData, GuideVec, NumberPlace, PlaneFrame, PreviewData, ProfileData, SketchData } from "./types.ts";

/** What an id names: a body, a step of the timeline (a sketch, construction geometry) or a component. */
export type SceneKind = "body" | "step" | "component";

/** A place something is shown at. */
export interface ShownPlace {
  /** The way to it ("i7/i3"); "" in the space of the document. */
  path: string;
  /** Where the coordinates of its space lie in those of the view; undefined where they are the same. */
  at: Placement | undefined;
  /** An eye on the way to it is off. */
  hidden: boolean;
}

/** At which places things are shown and which space they lie in (worked out from the document by screens/main/scene-places.ts). */
export interface ScenePlaces {
  /** Nothing is placed: every thing is shown once, under its own id. */
  plain: boolean;
  all: readonly ShownPlace[];
  /** Every place of a thing, hidden ones included. */
  placesOf: (kind: SceneKind, id: string) => readonly ShownPlace[];
  /** The component whose space a thing lies in. */
  spaceOf: (kind: SceneKind, id: string) => string;
  /** The component placed at a path, or undefined when there is no such place. */
  spaceAt: (path: string) => string | undefined;
  /** The place whose coordinates the view works in: its origin is the origin of the view, with its planes and axes, and its XY plane carries the grid. */
  view: ViewPlace;
  /** What is shown at another place than the one that is worked at, although its component is the one that is worked on or lies in it. */
  elsewhere: { bodies: readonly SceneId[]; steps: readonly SceneId[] };
}

export interface ViewPlace {
  path: string;
  /** Where its coordinates lie in those of the document, and the other way round; undefined in the space of the document. */
  at: Placement | undefined;
  inverse: Placement | undefined;
}

const unchanged = <T>(content: unknown): T => content as T;

export const placedPoint = (at: Placement | undefined, p: Vec3): Vec3 => (at ? applyPlacement(at, p) : p);
export const placedDirection = (at: Placement | undefined, d: Vec3): Vec3 => (at ? applyDirection(at, d) : d);
export const placedFrame = (at: Placement | undefined, f: PlaneFrame): PlaneFrame => (at ? { origin: applyPlacement(at, f.origin), xAxis: applyDirection(at, f.xAxis), yAxis: applyDirection(at, f.yAxis) } : f);

/** Every triple turned, and moved by `move`. A mesh has many points, so the turn is applied as its three columns and no point becomes an object. */
function turned(at: Placement, xyz: ArrayLike<number>, move: Vec3, out: Float32Array | Float64Array): void {
  writePlaced(at, xyz, move, out, { first: 0, stride: 3 });
}

/** Where triples go in an array that holds other things too: the first number, and how many numbers further the next triple begins. */
export interface TripleSlots {
  first: number;
  stride: number;
}

/** Writes triples turned to a place and moved by `move` into an array that is there already; `at` null: not turned. */
export function writePlaced(at: Placement | null, xyz: ArrayLike<number>, move: Vec3, out: Float32Array | Float64Array, { first, stride }: TripleSlots): void {
  const [x0, x1, x2] = at ? applyDirection(at, [1, 0, 0]) : [1, 0, 0], [y0, y1, y2] = at ? applyDirection(at, [0, 1, 0]) : [0, 1, 0], [z0, z1, z2] = at ? applyDirection(at, [0, 0, 1]) : [0, 0, 1];
  const [m0, m1, m2] = move;
  for (let i = 0, o = first; i + 2 < xyz.length; i += 3, o += stride) {
    const a = xyz[i]!, b = xyz[i + 1]!, c = xyz[i + 2]!;
    out[o] = m0 + (x0 * a + y0 * b + z0 * c);
    out[o + 1] = m1 + (x1 * a + y1 * b + z1 * c);
    out[o + 2] = m2 + (x2 * a + y2 * b + z2 * c);
  }
}

/** xyz triples moved to a place, in as many digits as they need there. */
export function placedXyz(at: Placement, xyz: ArrayLike<number>): XyzArray {
  const out = new Float64Array(xyz.length);
  turned(at, xyz, at.move, out);
  return xyzFrom(out);
}

/** Unit vectors turned to a place. */
export function placedNormals(at: Placement, normals: ArrayLike<number>): Float32Array {
  const out = new Float32Array(normals.length);
  turned(at, normals, [0, 0, 0], out);
  return out;
}

/** The body with its placement worked into its arrays: what the view draws for the placed one, the slow way. The measure the shared meshes are tested against. */
export function bakedBody<Id>(body: BodyData<Id>): BodyData<Id> {
  const { at, ...rest } = body;
  if (!at) return body;
  return {
    ...rest,
    positions: placedXyz(at, body.positions),
    normals: placedNormals(at, body.normals),
    ...(body.edges ? { edges: { ...body.edges, positions: placedXyz(at, body.edges.positions) } } : {}),
    ...(body.vertices ? { vertices: placedXyz(at, body.vertices) } : {}),
  };
}

/** One thing per place it is shown at (the hidden ones left out), each made by `make`. */
const each = <T>(scene: ScenePlaces, kind: SceneKind, id: string, make: (id: SceneId, place: ShownPlace) => T): T[] =>
  scene.placesOf(kind, id).flatMap((p) => (p.hidden ? [] : [make(sceneIdOf(id, p.path), p)]));

export function placedBodies(bodies: readonly BodyData[], scene: ScenePlaces): readonly BodyData<SceneId>[] {
  if (scene.plain) return unchanged(bodies);
  return bodies.flatMap((b) =>
    each(scene, "body", b.id, (id, p): BodyData<SceneId> => {
      const { component, ...rest } = b;
      return { ...rest, id, ...(component === undefined ? {} : { component: sceneIdOf(component, p.path) }), ...(p.at ? { at: p.at } : {}) };
    }),
  );
}

export function placedSketches(sketches: readonly SketchData[], scene: ScenePlaces): readonly SketchData<SceneId>[] {
  if (scene.plain) return unchanged(sketches);
  return sketches.flatMap((s) => each(scene, "step", s.id, (id, p) => ({ ...s, id, plane: placedFrame(p.at, s.plane) })));
}

export const placedPreview = (preview: PreviewData | null, scene: ScenePlaces): PreviewData<SceneId> | null =>
  preview === null || scene.plain
    ? unchanged(preview)
    : { ...(preview.sketches ? { sketches: placedSketches(preview.sketches, scene) } : {}), ...(preview.bodies ? { bodies: placedBodies(preview.bodies, scene) } : {}) };

export function placedProfiles(profiles: readonly ProfileData[] | null, scene: ScenePlaces): readonly ProfileData<SceneId>[] | null {
  if (profiles === null || scene.plain) return unchanged(profiles);
  return profiles.flatMap((f) => each(scene, "step", f.sketchId, (sketchId, p) => ({ ...f, sketchId, plane: placedFrame(p.at, f.plane) })));
}

export function placedConstruction(items: readonly ConstructionPickable[] | null, scene: ScenePlaces): readonly ConstructionPickable<SceneId>[] | null {
  if (items === null || scene.plain) return unchanged(items);
  return items.flatMap((item) =>
    each(scene, "step", item.stepId, (stepId, { at }): ConstructionPickable<SceneId> => {
      switch (item.type) {
        case "point":
          return { ...item, stepId, point: placedPoint(at, item.point) };
        case "axis":
          return { ...item, stepId, from: placedPoint(at, item.from), to: placedPoint(at, item.to) };
        case "plane":
          return { ...item, stepId, frame: placedFrame(at, item.frame) };
        case "curve":
          return { ...item, stepId, polylines: item.polylines.map((l) => l.map((p) => placedPoint(at, p))) };
      }
    }),
  );
}

export function placedThreads(items: readonly CosmeticThread[] | null, scene: ScenePlaces): readonly CosmeticThread<SceneId>[] | null {
  if (items === null || scene.plain) return unchanged(items);
  return items.flatMap(({ bodyId, ...t }) =>
    each(scene, "step", t.stepId, (stepId, p) => ({ ...t, stepId, ...(bodyId === undefined ? {} : { bodyId: sceneIdOf(bodyId, p.path) }), origin: placedPoint(p.at, t.origin), direction: placedDirection(p.at, t.direction) })),
  );
}

/** The ids at all their places, hidden or not: what is said about a thing holds wherever it is. */
export const everywhere = (scene: ScenePlaces, kind: SceneKind, id: string): SceneId[] => scene.placesOf(kind, id).map((p) => sceneIdOf(id, p.path));

/** What is pale, at all its places; and the other places of the part that is worked on. */
export function placedPale(pale: PaleContent, scene: ScenePlaces): PaleContent<SceneId> {
  if (scene.plain) return unchanged(pale);
  return {
    bodies: new Set([...[...pale.bodies].flatMap((id) => everywhere(scene, "body", id)), ...scene.elsewhere.bodies]),
    sketches: new Set([...[...pale.sketches].flatMap((id) => everywhere(scene, "step", id)), ...scene.elsewhere.steps]),
  };
}

/** A map by body, with what it says of a body said at each of its places. */
export const placedByBody = <T>(map: ReadonlyMap<string, T>, scene: ScenePlaces): ReadonlyMap<SceneId, T> =>
  scene.plain ? unchanged(map) : new Map([...map].flatMap(([id, value]) => everywhere(scene, "body", id).map((at) => [at, value] as const)));

const vecOf = (v: GuideVec): Vec3 => ("x" in v ? [v.x, v.y, v.z] : v);

function placedNumber(n: AnalysisNumber, bodyId: SceneId, { at, path }: ShownPlace): AnalysisNumber<SceneId> {
  const { bodyId: _body, ...rest } = n;
  const there = (p: NumberPlace): NumberPlace => ({ point: placedPoint(at, p.point), normal: placedDirection(at, p.normal) });
  const { triangles } = n;
  return {
    ...rest,
    key: path === "" ? n.key : `${n.key}@${path}`,
    bodyId,
    ...there(n),
    ...(n.others ? { others: n.others.map(there) } : {}),
    ...(triangles ? { triangles: () => triangles().map((t) => [placedPoint(at, t[0]), placedPoint(at, t[1]), placedPoint(at, t[2])] as const) } : {}),
  };
}

/**
 * The displays of the analyses at every place of the bodies they are about. What names no body (the plane of a cut, a centre of mass of several parts) was worked
 * out in the coordinates of the document, and stays where it is there.
 */
export function placedAnalysis(content: AnalysisContent | null, scene: ScenePlaces): AnalysisContent<SceneId> | null {
  if (content === null || scene.plain) return unchanged(content);
  const whole = scene.view.inverse;
  const document: ShownPlace = { path: "", at: whole, hidden: false };
  const onBody = <T extends { key: string }, R>(item: T, body: string | undefined, make: (id: SceneId, place: ShownPlace, key: string) => R): R[] =>
    body === undefined ? [whole ? make(unchanged<SceneId>(undefined), document, item.key) : unchanged<R>(item)] : each(scene, "body", body, (id, p) => make(id, p, p.path === "" ? item.key : `${item.key}@${p.path}`));
  const xyz = (at: Placement | undefined, array: XyzArray): XyzArray => (at ? placedXyz(at, array) : array);
  const bodies = (ids: readonly string[]): SceneId[] => ids.flatMap((id) => everywhere(scene, "body", id));
  return {
    surfaces: content.surfaces.flatMap((s) => onBody(s, s.bodyId, (bodyId, { at }, key) => ({ ...s, key, bodyId, positions: xyz(at, s.positions), normals: at ? placedNormals(at, s.normals) : s.normals }))),
    // A comb on a sketch lies where the sketch does.
    combs: content.combs.flatMap((c) =>
      c.sketchId !== undefined ? each(scene, "step", c.sketchId, (_id, { at, path }) => ({ key: path === "" ? c.key : `${c.key}@${path}`, teeth: xyz(at, c.teeth), envelope: c.envelope && xyz(at, c.envelope) })) : onBody(c, c.bodyId, (bodyId, { at }, key) => ({ ...c, key, bodyId, teeth: xyz(at, c.teeth), envelope: c.envelope && xyz(at, c.envelope) })),
    ),
    ...(content.lines ? { lines: content.lines.flatMap((l) => onBody(l, l.bodyId, (bodyId, { at }, key) => ({ ...l, key, bodyId, segments: xyz(at, l.segments) }))) } : {}),
    ...(content.markers
      ? { markers: content.markers.flatMap((m) => onBody(m, m.bodies?.[0], (_id, { at, path }, key): AnalysisMarker<SceneId> => {
            const { bodies: named, ...rest } = m;
            return { ...rest, key, ...(named ? { bodies: named.map((b) => sceneIdOf(b, path)) } : {}), point: placedPoint(at, m.point) };
          })) }
      : {}),
    ...(content.volumes
      ? {
          volumes: content.volumes.flatMap((v) =>
            onBody(v, v.bodies[0], (first, { at, path }, key) => ({ ...v, key, bodies: [first, sceneIdOf(v.bodies[1], path)] as const, positions: xyz(at, v.positions), normals: at ? placedNormals(at, v.normals) : v.normals })),
          ),
        }
      : {}),
    ...(content.sections ? { sections: content.sections.map(({ leaves, ...s }) => ({ ...s, point: placedPoint(whole, s.point), normal: placedDirection(whole, s.normal), bodies: bodies(s.bodies), ...(leaves ? { leaves: bodies(leaves) } : {}) })) } : {}),
    ...(content.guides
      ? {
          guides: content.guides.flatMap((g): AnalysisGuide<SceneId>[] =>
            g.look === "ring"
              ? onBody(g, g.bodyId, (bodyId, { at }, key) => ({ key, look: g.look, ...(g.bodyId === undefined ? {} : { bodyId }), point: placedPoint(at, vecOf(g.point)) }))
              : onBody(g, g.bodyId, (_id, { at }, key) => ({ key, look: g.look, point: placedPoint(at, vecOf(g.point)), direction: placedDirection(at, vecOf(g.direction)) })),
          ),
        }
      : {}),
    ...(content.numbers ? { numbers: content.numbers.flatMap((n) => onBody(n, n.bodyId, (bodyId, place) => (place.at === undefined ? { ...n, bodyId } : placedNumber(n, bodyId, place)))) } : {}),
  };
}
