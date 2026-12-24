// The rules of selecting in the 3D view, as plain data and pure functions (tested in Node): which kinds of things the filters let
// through, what a click on a surface turns into, how a new pick or region combines with the selection (Shift adds, Ctrl removes),
// and the order of the hits under the pointer for "Durch auswählen". No three.js, no DOM.
import { refKey, type EntityRef, type PickResult } from "./types.ts";

/** The kinds the six filters stand for. "sketch" is the filter "Skizze, Konstruktion": the lines of finished sketches and the registered construction geometry. */
export interface SelectFilter {
  component: boolean;
  body: boolean;
  face: boolean;
  edge: boolean;
  /** The corners of bodies. */
  vertex: boolean;
  sketch: boolean;
}

export type SelectFilterKey = keyof SelectFilter;
/** The filters in the order the menu lists them. */
export const selectFilterKeys: readonly SelectFilterKey[] = ["component", "body", "face", "edge", "vertex", "sketch"];
export const ALL_SELECT_FILTERS: SelectFilter = { component: true, body: true, face: true, edge: true, vertex: true, sketch: true };

export function countFilters(filter: SelectFilter): number {
  return selectFilterKeys.filter((k) => filter[k]).length;
}

/** At least one filter is off (the count is taken from the list of filters, so a seventh filter changes nothing here). */
export function filtersRestrict(filter: SelectFilter): boolean {
  return countFilters(filter) < selectFilterKeys.length;
}

export function toggleFilter(filter: SelectFilter, key: SelectFilterKey): SelectFilter {
  return { ...filter, [key]: !filter[key] };
}

export function filtersEqual(a: SelectFilter, b: SelectFilter): boolean {
  return selectFilterKeys.every((k) => a[k] === b[k]);
}

/** A surface can be hit when any of the three kinds that come from surfaces is wanted. */
export function wantsSurfaces(filter: SelectFilter): boolean {
  return filter.face || filter.body || filter.component;
}

/**
 * What a hit on the surface of a face is, under the filters: the most specific enabled kind, face first, then the body it belongs to,
 * then its component. Null when none of the three is enabled (the surface is then only something that hides lines) or when the body
 * is in no component and only components are wanted.
 */
export function surfaceRef(filter: SelectFilter, bodyId: string, faceId: number, componentId: string | null): EntityRef | null {
  if (filter.face) return { kind: "face", bodyId, faceId };
  if (filter.body) return { kind: "body", bodyId };
  if (filter.component && componentId !== null) return { kind: "component", componentId };
  return null;
}

/** A pick result as the filters see it: a face turns into its body or component when faces are not wanted; other kinds stay. */
export function filteredRef(filter: SelectFilter, ref: EntityRef, componentOf: (bodyId: string) => string | null): EntityRef | null {
  switch (ref.kind) {
    case "face": return surfaceRef(filter, ref.bodyId, ref.faceId, componentOf(ref.bodyId));
    case "edge": return filter.edge ? ref : null;
    case "vertex": return filter.vertex ? ref : null;
    // Construction planes, axes and points belong to the filter "Skizze, Konstruktion".
    case "construction":
    case "sketchPoint":
    case "sketch": return filter.sketch ? ref : null;
    case "body":
    case "component":
    case "plane":
    case "profile":
      return ref;
  }
}

// --- combining -----------------------------------------------------------------------------------------------------

/** How a new pick or region meets the selection that is there: replace it, add to it (Shift) or take away from it (Ctrl). */
export type CombineMode = "replace" | "add" | "remove";

/** Shift adds, Ctrl removes; with both pressed removing wins (a mistake costs less than an addition nobody asked for). Same for clicks and regions. */
export function combineMode(mods: { shift: boolean; ctrl: boolean }): CombineMode {
  if (mods.ctrl) return "remove";
  return mods.shift ? "add" : "replace";
}

/** The selection after a pick or region: `hits` in the order they came, no duplicates. */
export function combineSelection<Id>(current: readonly EntityRef<Id>[], hits: readonly EntityRef<Id>[], mode: CombineMode): EntityRef<Id>[] {
  const seen = new Set<string>();
  const unique: EntityRef<Id>[] = [];
  for (const r of hits) {
    const k = refKey(r);
    if (!seen.has(k)) {
      seen.add(k);
      unique.push(r);
    }
  }
  if (mode === "replace") return unique;
  if (mode === "remove") return current.filter((r) => !seen.has(refKey(r)));
  const have = new Set(current.map(refKey));
  return [...current, ...unique.filter((r) => !have.has(refKey(r)))];
}

// --- the hits under the pointer ------------------------------------------------------------------------------------

/** One thing under the pointer: what a pick would return, and whether something solid is in front of it. */
export interface HitEntry<Id = string> extends PickResult<Id> {
  hidden: boolean;
}

/**
 * Lines count as in front of the surface they lie on: within this depth (mm) a line comes before the surface. A corner comes before the
 * lines that meet in it (it lies on them), so the order of the stack is corner, line, surface, as it is for a click.
 */
export function orderHits(entries: readonly HitEntry[], epsilon: number): HitEntry[] {
  const lineKinds = new Set<string>(["sketch", "edge", "construction"]);
  const key = (e: HitEntry) => e.depth - (e.ref.kind === "vertex" || e.ref.kind === "sketchPoint" ? 2 * epsilon : lineKinds.has(e.ref.kind) ? epsilon : 0);
  const sorted = [...entries].sort((a, b) => key(a) - key(b) || a.distancePx - b.distancePx);
  const seen = new Set<string>();
  const out: HitEntry[] = [];
  for (const e of sorted) {
    const k = refKey(e.ref);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
  }
  return out;
}

/** The stack as a string: the same under the pointer gives the same signature, so the shown hit stays when the pointer moves a pixel. */
export function hitSignature(hits: readonly HitEntry[]): string {
  return hits.map((h) => refKey(h.ref)).join("|");
}

/** The index after moving `delta` places through `count` hits, wrapping round at both ends. */
export function cycleIndex(index: number, count: number, delta: number): number {
  if (count <= 0) return 0;
  return (((index + delta) % count) + count) % count;
}

/** The refs of a selection counted by kind, for the status line and the tag at the pointer. */
export interface SelectionCounts {
  component: number;
  body: number;
  face: number;
  edge: number;
  vertex: number;
  sketch: number;
  other: number;
  total: number;
}

export function countSelection<Id>(refs: readonly EntityRef<Id>[]): SelectionCounts {
  const c: SelectionCounts = { component: 0, body: 0, face: 0, edge: 0, vertex: 0, sketch: 0, other: 0, total: refs.length };
  for (const r of refs) {
    if (r.kind === "component") c.component++;
    else if (r.kind === "body") c.body++;
    else if (r.kind === "face") c.face++;
    else if (r.kind === "edge") c.edge++;
    else if (r.kind === "vertex") c.vertex++;
    else if (r.kind === "sketch") c.sketch++;
    else c.other++;
  }
  return c;
}
