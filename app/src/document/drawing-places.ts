// A drawing names a body at a place by the occurrences on the way to it (DrawingBodyRef.path) from the drawn component. When a change of the document gives the same
// place another path (a part gets its first occurrence, goes back into the space around it, is moved into an assembly), the paths the drawings have stored follow in the
// same commit. A place that is deleted leaves its references behind as they are: they are lost then, never taken over by another place. A body every place of which a
// view or the parts list leaves out stays left out at places it gets later, and one that is never cut stays whole there. What becomes of a place that gets bodies of its
// own (an independent copy) is known only to whoever makes them: drawingsOverToCopy. Pure functions.
import { relativePlacement } from "../assembly/placement.ts";
import { hasComponent, subtreeIds } from "./components.ts";
import { bodyRefsOfDrawing, drawingReferenceCount, drawingsOf, referenceCount, targetOfSheet, withDrawingList } from "./drawings.ts";
import { expandPlaces, spaceOf, spacesOf, storedPlace } from "./occurrences.ts";
import type { Body, Drawing, DrawingAnchor, DrawingBodyRef, DrawingBend, DrawingBrokenOut, DrawingDimension, DrawingHold, DrawingLines, DrawingSheet, DrawingView, HalfCubeDocument } from "./types.ts";
import { MAX_DRAWING_ANCHORS, MAX_DRAWING_REFERENCES, type OccurrencePlace } from "../engine/generated/protocol.ts";

/** A body at one place inside a component. */
export interface BodyPlace {
  /** The component that lists the body. */
  readonly component: string;
  readonly body: Body;
  /** The occurrences on the way from the drawn component. */
  readonly path: readonly string[];
  /** Where it lies from there; absent: where it was built. */
  readonly place?: OccurrencePlace | undefined;
}

/** Every body of a component at every place it has inside it, whatever its eye or its step says; in the order of the places. */
export function bodyPlaces(doc: HalfCubeDocument, target: string): BodyPlace[] {
  if (!hasComponent(doc, target)) return [];
  const within = new Set(subtreeIds(doc, target));
  const spaces = spacesOf(doc);
  const occurrences = new Map((doc.occurrences ?? []).map((o) => [o.id, o]));
  const places = expandPlaces(doc);
  const base = places.find((p) => p.component === spaceOf(doc, target));
  if (!base) return [];
  const out: BodyPlace[] = [];
  for (const p of places) {
    if (p !== base && base.path !== "" && !p.path.startsWith(`${base.path}/`)) continue;
    const way = p.occurrences.slice(base.occurrences.length);
    // A place reached through something outside the drawn component does not belong to it.
    if (way.length > 0 && !within.has(occurrences.get(way[0]!)!.in)) continue;
    const place = way.length === 0 ? undefined : storedPlace(relativePlacement(base.at, p.at));
    for (const component of doc.components) {
      if (!within.has(component.id) || spaces.get(component.id) !== p.component) continue;
      for (const body of component.bodies) out.push({ component: component.id, body, path: way, place });
    }
  }
  return out;
}

export const bodyRefKey = (body: string, path: readonly string[] | undefined): string => `${(path ?? []).join("/")}|${body}`;

export const bodyRefAt = (body: string, path: readonly string[]): DrawingBodyRef => ({ body, ...(path.length > 0 ? { path: [...path] } : {}) });

/** The reference with the path of the first place of its body, when it names none and the body has no place without one: a reference is stored with its full way. */
export function placedRef(ref: DrawingBodyRef, places: readonly { readonly body: string; readonly path: readonly string[] }[]): DrawingBodyRef {
  if (ref.path?.length || places.some((p) => p.body === ref.body && p.path.length === 0)) return ref;
  const first = places.find((p) => p.body === ref.body);
  return first ? bodyRefAt(ref.body, first.path) : ref;
}

export function anchorWithRefs(anchor: DrawingAnchor, change: (ref: DrawingBodyRef) => DrawingBodyRef): DrawingAnchor {
  if (anchor.kind !== "extent") return { ...anchor, at: change(anchor.at) };
  return anchor.bodies ? { ...anchor, bodies: anchor.bodies.map(change) } : anchor;
}

const dimensionWithRefs = (d: DrawingDimension, change: (ref: DrawingBodyRef) => DrawingBodyRef): DrawingDimension => ({
  ...d,
  a: anchorWithRefs(d.a, change),
  ...(d.b ? { b: anchorWithRefs(d.b, change) } : {}),
  ...(d.more ? { more: d.more.map((m) => anchorWithRefs(m, change)) } : {}),
});

/** Where the bodies are and how their places are reached: nothing else decides the paths. */
const structureOf = (doc: HalfCubeDocument): string =>
  JSON.stringify([doc.components.map((c) => [c.id, c.parent ?? "", c.bodies.map((b) => b.id)]), (doc.occurrences ?? []).map((o) => [o.id, o.component, o.in])]);

const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
const samePlace = (a: OccurrencePlace | undefined, b: OccurrencePlace | undefined): boolean =>
  a === undefined || b === undefined
    ? a === b
    : (["x", "y", "z"] as const).every((k) => near(a.move[k], b.move[k]) && near(a.turn[k], b.turn[k])) && near(a.turn.w, b.turn.w);

/** How the references inside a component go on after a change. */
interface Way {
  /** The same place under its new path; the reference as it is when the place kept its path or is gone. */
  readonly follow: (ref: DrawingBodyRef) => DrawingBodyRef;
  /** A list of bodies that are left out or left whole: it follows, and grows by the new places of a body it had everywhere. */
  readonly bodies: (refs: readonly DrawingBodyRef[], room: number) => DrawingBodyRef[];
}

function wayOf(component: string, before: HalfCubeDocument, doc: HalfCubeDocument): Way {
  const old = bodyPlaces(before, component), now = bodyPlaces(doc, component);
  const oldKeys = new Set(old.map((e) => bodyRefKey(e.body.id, e.path))), nowKeys = new Set(now.map((e) => bodyRefKey(e.body.id, e.path)));
  // Only paths that did not exist before can take over: a reference never goes to a place that was there beside the one it named.
  const fresh = now.filter((e) => !oldKeys.has(bodyRefKey(e.body.id, e.path)));
  const moved = new Map<string, DrawingBodyRef>();
  for (const e of old) {
    const key = bodyRefKey(e.body.id, e.path);
    if (nowKeys.has(key)) continue;
    const same = fresh.find((n) => n.body.id === e.body.id && samePlace(n.place, e.place));
    if (same) moved.set(key, bodyRefAt(same.body.id, same.path));
  }
  const follow = (ref: DrawingBodyRef): DrawingBodyRef => moved.get(bodyRefKey(ref.body, ref.path)) ?? ref;

  const bodies = (refs: readonly DrawingBodyRef[], room: number): DrawingBodyRef[] => {
    const had = new Set(refs.map((r) => bodyRefKey(r.body, r.path)));
    const next = refs.map(follow);
    const listed = new Set(next.map((r) => bodyRefKey(r.body, r.path)));
    for (const e of now) {
      const key = bodyRefKey(e.body.id, e.path);
      const places = old.filter((o) => o.body.id === e.body.id);
      if (next.length - refs.length >= room || listed.has(key) || places.length === 0 || !places.every((o) => had.has(bodyRefKey(o.body.id, o.path)))) continue;
      next.push(bodyRefAt(e.body.id, e.path));
      listed.add(key);
    }
    return next;
  };
  return { follow, bodies };
}

const holdWithRefs = <T extends { hold?: DrawingHold }>(x: T, change: (ref: DrawingBodyRef) => DrawingBodyRef): T => (x.hold ? { ...x, hold: { ...x.hold, anchor: anchorWithRefs(x.hold.anchor, change) } } : x);

const brokenOutWithRefs = (b: DrawingBrokenOut, change: (ref: DrawingBodyRef) => DrawingBodyRef): DrawingBrokenOut => ({
  ...holdWithRefs(b, change),
  ...(b.depthHold ? { depthHold: anchorWithRefs(b.depthHold, change) } : {}),
});

const bendWithRefs = (b: DrawingBend, change: (ref: DrawingBodyRef) => DrawingBodyRef): DrawingBend => ({
  ...holdWithRefs(b, change),
  ...(b.toHold ? { toHold: { ...b.toHold, anchor: anchorWithRefs(b.toHold.anchor, change) } } : {}),
});

/** `room`: how many more references the sheet may get. */
function sheetFollowed(sheet: DrawingSheet, { follow, bodies }: Way, room: number): DrawingSheet {
  let left = room;
  const view = (v: DrawingView): DrawingView => {
    const leftOut = v.omitted.flatMap((l) => (l.kind === "body" ? [l.at] : []));
    const next = bodies(leftOut, left);
    left -= next.length - leftOut.length;
    let at = 0;
    const omitted = v.omitted.map((l): DrawingLines => ({ ...l, at: l.kind === "body" ? next[at++]! : follow(l.at) }));
    for (const ref of next.slice(at)) omitted.push({ kind: "body", at: ref });
    return {
      ...v,
      omitted,
      shown: v.shown.map((l) => ({ ...l, at: follow(l.at) })),
      sight: v.sight.map((l) => ({ ...l, at: follow(l.at) })),
      ...(v.cut ? { cut: { ...v.cut, legs: v.cut.legs.map((leg) => holdWithRefs(leg, follow)), ...(v.cut.half ? { half: holdWithRefs(v.cut.half, follow) } : {}), ...(v.cut.bend ? { bend: bendWithRefs(v.cut.bend, follow) } : {}) } } : {}),
      ...(v.circle ? { circle: holdWithRefs(v.circle, follow) } : {}),
      ...(v.brokenOut ? { brokenOut: v.brokenOut.map((b) => brokenOutWithRefs(b, follow)) } : {}),
      ...(v.facing ? { facing: { ...v.facing, face: { ...v.facing.face, at: follow(v.facing.face.at) } } } : {}),
      ...(v.explode?.noGuide ? { explode: { ...v.explode, noGuide: v.explode.noGuide.map(follow) } } : {}),
    };
  };
  return {
    ...sheet,
    views: sheet.views.map(view),
    dimensions: sheet.dimensions.map((d) => dimensionWithRefs(d, follow)),
    ...(sheet.balloons ? { balloons: sheet.balloons.map((b) => ({ ...b, at: follow(b.at) })) } : {}),
    ...(sheet.callouts ? { callouts: sheet.callouts.map((c) => ({ ...c, spot: { ...c.spot, at: follow(c.spot.at) } })) } : {}),
    ...(sheet.centres ? { centres: sheet.centres.map((c) => ({ ...c, a: anchorWithRefs(c.a, follow), ...(c.b ? { b: anchorWithRefs(c.b, follow) } : {}), ...(c.more ? { more: c.more.map((m) => anchorWithRefs(m, follow)) } : {}) })) } : {}),
    ...(sheet.symbols ? { symbols: sheet.symbols.map((x) => ({ ...x, spot: { ...x.spot, at: follow(x.spot.at) } })) } : {}),
    ...(sheet.holeTables
      ? {
          holeTables: sheet.holeTables.map((t) => ({
            ...t,
            originX: anchorWithRefs(t.originX, follow),
            ...(t.originY ? { originY: anchorWithRefs(t.originY, follow) } : {}),
            holes: t.holes.map((h) => ({ ...h, at: anchorWithRefs(h.at, follow) })),
          })),
        }
      : {}),
    ...(sheet.sketches
      ? { sketches: sheet.sketches.map((x) => (x.refs ? { ...x, refs: x.refs.map((r) => ({ ...r, anchor: { ...r.anchor, at: follow(r.anchor.at) } })) } : x)) }
      : {}),
  };
}

/** Each sheet counts its ways from what it shows itself; the bodies that are never cut and those the parts list leaves out count theirs from what the drawing shows. */
function followed(drawing: Drawing, wayIn: (component: string) => Way): Drawing {
  // A drawing and a sheet hold only so many references.
  let room = MAX_DRAWING_REFERENCES - drawingReferenceCount(drawing);
  const sheets = drawing.sheets.map((s) => {
    const target = targetOfSheet(drawing, s);
    if (target.kind !== "component") return s;
    const count = referenceCount(s);
    const next = sheetFollowed(s, wayIn(target.component), Math.min(room, MAX_DRAWING_ANCHORS - count));
    room -= referenceCount(next) - count;
    return next;
  });
  const { target } = drawing;
  const list = (refs: readonly DrawingBodyRef[] | undefined): DrawingBodyRef[] | undefined => {
    if (!refs || target.kind !== "component") return refs && [...refs];
    const next = wayIn(target.component).bodies(refs, room);
    room -= next.length - refs.length;
    return next;
  };
  const whole = list(drawing.whole), leftOut = list(drawing.leftOut);
  return { ...drawing, sheets, ...(whole ? { whole } : {}), ...(leftOut ? { leftOut } : {}) };
}

/** Whether something in a drawing names a body by a way through this occurrence. */
export const passesThrough = (drawing: Drawing, occurrence: string): boolean => bodyRefsOfDrawing(drawing).some((r) => r.path?.includes(occurrence));

/**
 * The drawing after the occurrence `through` got an independent copy of its part: everything that names a body behind it names the same thing of the copy, with the names
 * the copy gives its edges and faces: dimensions, notes, numbers, cutting lines, lines and bodies that are left out or never cut. `twin`: the drawing renumbered exactly
 * like the copy (renumberDocument). The ids of the drawing itself and all that lies elsewhere stay.
 */
export function drawingsOverToCopy(drawing: Drawing, twin: Drawing, through: string): Drawing {
  type Thing = Record<string, unknown>;
  const isThing = (v: unknown): v is Thing => v !== null && typeof v === "object" && !Array.isArray(v);
  const overRef = (ref: Thing, to: Thing): Thing => {
    const path = ref["path"] as string[], at = path.indexOf(through);
    return { ...to, path: [...path.slice(0, at + 1), ...(to["path"] as string[]).slice(at + 1)] };
  };
  const passes = (v: unknown): v is Thing => isThing(v) && typeof v["body"] === "string" && Array.isArray(v["path"]) && v["path"].includes(through);
  const over = (value: unknown, to: unknown): unknown => {
    if (Array.isArray(value)) return value.map((v, i) => over(v, (to as unknown[])[i]));
    if (!isThing(value) || !isThing(to)) return value;
    if (passes(value)) return overRef(value, to);
    const out = Object.fromEntries(Object.entries(value).map(([key, v]) => [key, over(v, to[key])]));
    // The name of an edge, corner or face stands beside the reference to its body.
    if (passes(value["at"])) for (const name of ["edge", "vertex", "face"]) if (name in value) out[name] = to[name];
    return out;
  };
  return over(drawing, twin) as Drawing;
}

/** The document with the paths of its drawings as they are after the change from `before`; the same object when none has to change. */
export function settleDrawingPlaces(doc: HalfCubeDocument, before: HalfCubeDocument): HalfCubeDocument {
  const drawings = drawingsOf(doc);
  if (drawings.length === 0 || (doc.components === before.components && doc.occurrences === before.occurrences) || structureOf(doc) === structureOf(before)) return doc;
  const ways = new Map<string, Way>();
  const wayIn = (component: string): Way => {
    const way = ways.get(component) ?? wayOf(component, before, doc);
    ways.set(component, way);
    return way;
  };
  const next = drawings.map((d) => {
    const changed = followed(d, wayIn);
    return JSON.stringify(changed) === JSON.stringify(d) ? d : changed;
  });
  return next.every((d, i) => d === drawings[i]) ? doc : withDrawingList(doc, next);
}
