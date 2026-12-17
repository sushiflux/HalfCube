// What later steps take from a sketch whose count changed, through a formula (sketch-counts.ts) or by editing the sketch: its regions and, for holes,
// its points. A region is named by the curves around it and
// around its holes (engine/src/model/profiles.hpp, "Region key"), so a frame around a pattern gets another name with every compartment that comes or
// goes, and a polygon with every side. The step would lose its region although the user changed a number and nothing else. What the rebuild made and
// took away is known here, so the names are written anew:
//   - a hole made of the curves of a copy that is gone is left out, and a hole made of the sources of a pattern gets one like it for every new copy;
//   - a loop that is the whole polygon is the polygon with its new sides;
//   - where a step takes every place of a pattern as regions of its own (all compartments cut at once), it takes the new places as well, and a place
//     that is gone is taken out;
//   - holes on the points of a pattern (a point, or the centre of a circle or arc) follow the same way: holes at every place get the new places.
// Everything else keeps its name: a region whose curves cross others, or that only touches a pattern, is found again or reported by the engine. Pure.
import type { Feature, GeomRef, HalfCubeDocument, SketchData, SketchPattern } from "./types.ts";

type Loop = readonly string[];

const loopsOf = (key: string): Loop[] => key.split("|").map((loop) => loop.split(","));

/** Ids in the order of the engine (naturalLess): by prefix, then number. Only whole curves of the sketch are compared here. */
function byNumber(a: string, b: string): number {
  const [x, y] = [a, b].map((id) => /^(\D*)(\d+)$/.exec(id));
  if (!x || !y) return a < b ? -1 : a > b ? 1 : 0;
  return x[1]! < y[1]! ? -1 : x[1]! > y[1]! ? 1 : Number(x[2]) - Number(y[2]);
}

const textOf = (loop: Loop): string => [...loop].sort(byNumber).join(",");

function keyOf([outer, ...holes]: readonly Loop[]): string {
  return [textOf(outer!), ...holes.map(textOf).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))].join("|");
}

const sidesOf = (sketch: SketchData, id: string): string[] | undefined => {
  const c = sketch.constraints.find((k) => k.id === id);
  return c?.kind === "polygon" ? c.refs.slice(1) : undefined;
};

/** The places of a pattern that have copies: what each source became there. */
function placesOf(pattern: SketchPattern | undefined): Map<string, ReadonlyMap<string, string>> {
  return new Map((pattern?.instances ?? []).filter((i) => i.suppressed !== true).map((i) => [i.index.join(","), new Map(pattern!.sources.map((s, k) => [s, i.copies[k] ?? s] as const))] as const));
}

/** Every curve and point of a sketch by its id. */
function elementsOf(sketch: SketchData): Map<string, object> {
  const out = new Map<string, object>();
  for (const list of Object.values(sketch)) if (Array.isArray(list)) for (const e of list) if (typeof e === "object" && e !== null && "id" in e) out.set(String(e.id), e);
  return out;
}

/** What each source became at a place, together with the points of the curves: a copy names its points in the same fields as its source. */
function withPoints(copies: ReadonlyMap<string, string>, from: ReadonlyMap<string, object>, to: ReadonlyMap<string, object>, points: ReadonlySet<string>): Map<string, string> {
  const out = new Map(copies);
  for (const [source, copy] of copies) {
    const there = to.get(copy) as Record<string, unknown> | undefined;
    for (const [field, value] of Object.entries(from.get(source) ?? {})) {
      const image = there?.[field];
      const pairs = Array.isArray(value) && Array.isArray(image) ? value.map((v, i) => [v, image[i]] as const) : [[value, image] as const];
      for (const [v, w] of pairs) if (field !== "id" && typeof v === "string" && typeof w === "string" && points.has(v)) out.set(v, w);
    }
  }
  return out;
}

interface Grown {
  readonly sources: ReadonlySet<string>;
  /** The copies that were there before, and the ones that came. */
  readonly kept: readonly ReadonlyMap<string, string>[];
  readonly fresh: readonly ReadonlyMap<string, string>[];
}

const moved = (loop: Loop, at: ReadonlyMap<string, string>): Loop => loop.map((id) => at.get(id) ?? id);

/** How the names of the regions of a sketch change from `before` to `after`. */
function carrier(before: SketchData, after: SketchData) {
  const gone = new Set<string>();
  const grown: Grown[] = [];
  const [was, now] = [elementsOf(before), elementsOf(after)];
  const points = new Set(before.points.map((p) => p.id));
  for (const p of before.patterns ?? []) {
    const old = placesOf(p);
    const left = placesOf(after.patterns?.find((q) => q.id === p.id));
    // A copy that is still in the sketch is not gone: its pattern was taken apart and the curves stayed.
    for (const [place, copies] of old) if (!left.has(place)) for (const id of withPoints(copies, was, was, points).values()) if (!now.has(id)) gone.add(id);
    const fresh = [...left].filter(([place]) => !old.has(place)).map(([, copies]) => withPoints(copies, was, now, points));
    if (fresh.length > 0) grown.push({ sources: new Set(p.sources), kept: [...old].filter(([place]) => left.has(place)).map(([, copies]) => withPoints(copies, was, was, points)), fresh });
  }
  const polygons = new Map<string, readonly string[]>();
  for (const c of before.constraints) {
    const old = sidesOf(before, c.id);
    const sides = sidesOf(after, c.id);
    if (old && sides && old.length !== sides.length) polygons.set(textOf(old), sides);
  }
  const isGone = (loop: Loop): boolean => loop.every((id) => gone.has(id));
  const isSource = (loop: Loop, g: Grown): boolean => loop.every((id) => g.sources.has(id));

  /** The name of one region now; null when it was a copy that is gone. */
  const key = (old: string): string | null => {
    const [outer, ...holes] = loopsOf(old).map((loop) => polygons.get(textOf(loop)) ?? loop) as [Loop, ...Loop[]];
    if (isGone(outer)) return null;
    const left = holes.filter((h) => !isGone(h));
    const added = grown.filter((g) => !isSource(outer, g)).flatMap((g) => left.filter((h) => isSource(h, g)).flatMap((h) => g.fresh.map((at) => moved(h, at))));
    // A name nothing of it changed in stays exactly as it is stored.
    return left.length === holes.length && added.length === 0 && !loopsOf(old).some((l) => polygons.has(textOf(l))) ? old : keyOf([outer, ...left, ...added]);
  };
  /** The names of the regions a step takes together. */
  const keys = (old: readonly string[]): string[] => {
    const had = new Set(old);
    const out = old.map(key).filter((k): k is string => k !== null);
    for (const g of grown) {
      for (const region of old) {
        const loops = loopsOf(region);
        if (!loops.every((l) => isSource(l, g))) continue;
        const image = (at: ReadonlyMap<string, string>): string => keyOf(loops.map((l) => moved(l, at)));
        if (g.kept.every((at) => had.has(image(at)))) out.push(...g.fresh.map(image));
      }
    }
    return [...new Set(out)];
  };
  /** The ids of the points and of the curves whose centre is meant that a hole step drills at. */
  const drilled = (old: readonly string[]): string[] => {
    const had = new Set(old);
    const out = old.filter((id) => !gone.has(id));
    for (const g of grown) {
      for (const id of old) {
        // A point all copies share (the centre they turn about) has no place of its own.
        const images = g.fresh.map((at) => at.get(id)).filter((to): to is string => to !== undefined && to !== id);
        if (images.length > 0 && g.kept.every((at) => had.has(at.get(id) ?? id))) out.push(...images);
      }
    }
    return [...new Set(out)];
  };
  return { key, keys, drilled, idle: gone.size === 0 && grown.length === 0 && polygons.size === 0 };
}

/** The document with the regions and hole points its steps take from the sketch `id` named as they are in its new form; `before` is the sketch as it was. */
export function withCarriedRegions(doc: HalfCubeDocument, id: string, before: SketchData, after: SketchData): HalfCubeDocument {
  const c = carrier(before, after);
  if (c.idle) return doc;
  const step = (f: Feature): Feature => {
    if (f.type === "extrude" && f.profile?.sketch === id) {
      const [first, ...more] = c.keys([f.profile.region, ...(f.regions ?? [])]);
      // Every region it had is gone: the step keeps its names and the engine says what it misses.
      if (first === undefined) return f;
      const { regions: _old, ...rest } = f;
      return { ...rest, profile: { ...f.profile, region: first }, ...(more.length > 0 ? { regions: more } : {}) };
    }
    if ("profiles" in f && Array.isArray(f.profiles) && f.profiles.some((p) => p.sketch === id)) {
      const named = c.keys(f.profiles.filter((p) => p.sketch === id).map((p) => p.region));
      if (named.length === 0) return f;
      return { ...f, profiles: [...f.profiles.filter((p) => p.sketch !== id), ...named.map((region) => ({ sketch: id, region }))] };
    }
    if (f.type === "loft") return { ...f, sections: f.sections.map((s) => (s.profile?.sketch === id ? { ...s, profile: { ...s.profile, region: c.key(s.profile.region) ?? s.profile.region } } : s)) };
    if (f.type === "hole" && f.placement.kind === "points") {
      const idOf = (ref: GeomRef): string | null => (ref.kind === "sketchPoint" && ref.sketch === id ? ref.point : ref.kind === "sketchCurve" && ref.sketch === id ? ref.curve : null);
      const old = new Map(f.placement.points.map((ref) => [idOf(ref), ref] as const));
      old.delete(null);
      if (old.size === 0) return f;
      const now = c.drilled([...old.keys()] as string[]);
      const others = f.placement.points.filter((ref) => idOf(ref) === null || now.includes(idOf(ref)!));
      const fresh = now.filter((p) => !old.has(p)).map((p): GeomRef => (after.points.some((q) => q.id === p) ? { kind: "sketchPoint", sketch: id, point: p } : { kind: "sketchCurve", sketch: id, curve: p }));
      const points = [...others, ...fresh];
      return points.length === 0 || (fresh.length === 0 && points.length === f.placement.points.length) ? f : { ...f, placement: { ...f.placement, points } };
    }
    return f;
  };
  return { ...doc, timeline: doc.timeline.map(step) };
}
