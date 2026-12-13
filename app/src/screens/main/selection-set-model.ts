// What the selection sets of the browser tree work on and say (roadmap 3.7, Konzept 4.5 and E152): the things of a selection in the 3D view turned into what a set
// stores (references: ids and persistent names), a stored set turned back into what the view selects, and which of its things are gone. Pure and testable; the
// node itself is SelectionSetsNode.tsx and the window's part is use-selection-sets.tsx.
import { selectionSetsOf } from "../../document/selection-sets.ts";
import type { HalfCubeDocument, SelectionSet, SelectionSetMember, SketchFeature } from "../../document/types.ts";
import { allBodies } from "../../document/body-transparency.ts";
import { refKey, type EntityRef } from "../../viewport/types.ts";
import { entityNumber } from "./view-bridge.ts";

/** The part of a body of the shown model that sets read: its persistent names (`refName` when the engine has one that survives a rebuild, else `name`). */
export interface ViewNamedBody {
  readonly id: string;
  readonly preview?: boolean;
  readonly faces: readonly { readonly name: string; readonly refName?: string | undefined }[];
  readonly edges: readonly { readonly name: string; readonly refName?: string | undefined }[];
  readonly vertices?: readonly { readonly name: string; readonly refName?: string | undefined }[] | undefined;
}

const persistentName = (part: { name: string; refName?: string | undefined }): string => part.refName ?? part.name;
const hasName = (part: { name: string; refName?: string | undefined }, stored: string): boolean => (part.refName ?? part.name) === stored || part.name === stored;

/** What a row of the browser tree stands for, as far as a set reads it. */
export interface RowTarget {
  readonly kind: string;
  readonly bodyId?: string | undefined;
  readonly componentId?: string | undefined;
  readonly featureId?: string | undefined;
}

/** The member a browser row stands for (a body, a component or a sketch), or null for every other row. */
export function memberOfRow(row: RowTarget | undefined): SelectionSetMember | null {
  if (!row) return null;
  if (row.kind === "body" && row.bodyId !== undefined) return { kind: "body", body: row.bodyId };
  if (row.kind === "component" && row.componentId !== undefined) return { kind: "component", component: row.componentId };
  if (row.kind === "sketch" && row.featureId !== undefined) return { kind: "sketch", sketch: row.featureId };
  return null;
}

/** The sketch step an id of the 3D view's sketch refs names (the view's `sketchId` is the id of the step). */
const sketchMember = (sketchId: string): SelectionSetMember => ({ kind: "sketch", sketch: sketchId });

export interface SelectionMembers {
  members: SelectionSetMember[];
  /** How many things of the selection a set cannot hold (origin planes, construction geometry, a face the model does not know by name). */
  skipped: number;
}

/**
 * What a set stores for the things selected in the 3D view: a body, a component, a face, an edge or a corner by its persistent name, and a sketch for any
 * curve, point or area of it. Each thing once, in the order of the selection. Origin planes, construction geometry and anything the shown model has no name for
 * (a body that is not built) are counted in `skipped`. With nothing selected in the view the row selected in the tree stands in, when it is a body, a component or a sketch.
 */
export function membersOfSelection(selection: readonly EntityRef[], bodies: readonly ViewNamedBody[], row?: RowTarget): SelectionMembers {
  const seen = new Set<string>();
  const members: SelectionSetMember[] = [];
  let skipped = 0;
  const add = (member: SelectionSetMember | null): void => {
    if (!member) {
      skipped += 1;
      return;
    }
    const key = JSON.stringify(member);
    if (seen.has(key)) return;
    seen.add(key);
    members.push(member);
  };
  const bodyOf = (id: string): ViewNamedBody | undefined => bodies.find((b) => b.id === id && b.preview !== true);
  for (const ref of selection) {
    switch (ref.kind) {
      case "body":
        add({ kind: "body", body: ref.bodyId });
        break;
      case "component":
        add({ kind: "component", component: ref.componentId });
        break;
      case "face": {
        const part = bodyOf(ref.bodyId)?.faces[ref.faceId];
        add(part ? { kind: "face", body: ref.bodyId, face: persistentName(part) } : null);
        break;
      }
      case "edge": {
        const part = bodyOf(ref.bodyId)?.edges[ref.edgeId];
        add(part ? { kind: "edge", body: ref.bodyId, edge: persistentName(part) } : null);
        break;
      }
      case "vertex": {
        const part = bodyOf(ref.bodyId)?.vertices?.[ref.vertexId];
        add(part ? { kind: "vertex", body: ref.bodyId, vertex: persistentName(part) } : null);
        break;
      }
      case "sketch":
      case "sketchPoint":
      case "profile":
        add(sketchMember(ref.sketchId));
        break;
      case "plane":
      case "construction":
        add(null);
        break;
    }
  }
  if (members.length === 0 && skipped === 0) {
    const fromRow = memberOfRow(row);
    if (fromRow) members.push(fromRow);
  }
  return { members, skipped };
}

/** The numbers the 3D view calls the curves of a sketch step (the digits of the ids of its lines, circles, arcs, ellipses, splines, conics and texts). */
export function sketchEntityNumbers(feature: SketchFeature): number[] {
  const s = feature.sketch;
  const ids = [
    ...s.lines.map((e) => e.id),
    ...s.circles.map((e) => e.id),
    ...(s.arcs ?? []).map((e) => e.id),
    ...(s.ellipses ?? []).map((e) => e.id),
    ...(s.ellipseArcs ?? []).map((e) => e.id),
    ...(s.splines ?? []).map((e) => e.id),
    ...(s.conics ?? []).map((e) => e.id),
    ...(s.texts ?? []).map((e) => e.id),
  ];
  return ids.map(entityNumber).filter((n) => n >= 0);
}

export interface ResolvedSet {
  /** What the view selects for the things that still exist. */
  refs: EntityRef[];
  /** The things that no longer exist (or that the shown model cannot name any more): they stay in the set and are shown as missing. */
  missing: SelectionSetMember[];
}

/**
 * What selecting a set does: the things that exist become the view's selection (a face or an edge by its persistent name in the shown model), the others are
 * returned as missing. Nothing is changed or dropped from the set. A body that is hidden by an eye or by the isolation is still a present member; the view then
 * does not take it into its selection, because it is not drawn.
 */
export function resolveSet(set: SelectionSet, doc: Pick<HalfCubeDocument, "components" | "timeline">, bodies: readonly ViewNamedBody[]): ResolvedSet {
  const bodyIds = new Set(allBodies(doc).map((b) => b.id));
  const refs: EntityRef[] = [];
  const missing: SelectionSetMember[] = [];
  for (const m of set.members) {
    switch (m.kind) {
      case "body":
        if (bodyIds.has(m.body)) refs.push({ kind: "body", bodyId: m.body });
        else missing.push(m);
        break;
      case "component":
        if (doc.components.some((c) => c.id === m.component)) refs.push({ kind: "component", componentId: m.component });
        else missing.push(m);
        break;
      case "sketch": {
        const feature = doc.timeline.find((f): f is SketchFeature => f.id === m.sketch && f.type === "sketch");
        if (feature) for (const n of sketchEntityNumbers(feature)) refs.push({ kind: "sketch", sketchId: feature.id, entityId: n });
        else missing.push(m);
        break;
      }
      case "face": {
        const body = bodies.find((b) => b.id === m.body && b.preview !== true);
        const id = body ? body.faces.findIndex((f) => hasName(f, m.face)) : -1;
        if (id >= 0) refs.push({ kind: "face", bodyId: m.body, faceId: id });
        else missing.push(m);
        break;
      }
      case "edge": {
        const body = bodies.find((b) => b.id === m.body && b.preview !== true);
        const id = body ? body.edges.findIndex((e) => hasName(e, m.edge)) : -1;
        if (id >= 0) refs.push({ kind: "edge", bodyId: m.body, edgeId: id });
        else missing.push(m);
        break;
      }
      case "vertex": {
        const body = bodies.find((b) => b.id === m.body && b.preview !== true);
        const id = body?.vertices ? body.vertices.findIndex((v) => hasName(v, m.vertex)) : -1;
        if (id >= 0) refs.push({ kind: "vertex", bodyId: m.body, vertexId: id });
        else missing.push(m);
        break;
      }
    }
  }
  return { refs, missing };
}

/** Whether two selections hold the same things (the order does not matter). */
export function sameSelection(a: readonly EntityRef[], b: readonly EntityRef[]): boolean {
  if (a.length !== b.length) return false;
  const keys = new Set(a.map(refKey));
  return b.every((r) => keys.has(refKey(r)));
}

/** The set whose selection is exactly what is selected now (the row of the tree that is marked), or null. A set that has missing members is never "the selection". */
export function setOfSelection(doc: HalfCubeDocument, bodies: readonly ViewNamedBody[], selection: readonly EntityRef[]): string | null {
  if (selection.length === 0) return null;
  for (const set of selectionSetsOf(doc)) {
    const { refs, missing } = resolveSet(set, doc, bodies);
    if (missing.length === 0 && sameSelection(refs, selection)) return set.id;
  }
  return null;
}

/** The text the count of a set shows: "4", or "3/4" when something is gone. */
export function countText(set: SelectionSet, missing: number): string {
  return missing === 0 ? String(set.members.length) : `${set.members.length - missing}/${set.members.length}`;
}

/** The ids of the bodies a set stands for as a whole (its bodies and the bodies of its components), for "Ausblenden"; faces, edges, corners and sketches do not count. */
export function wholeBodiesOf(set: SelectionSet, doc: Pick<HalfCubeDocument, "components">): { bodies: string[]; components: string[] } {
  const bodies = new Set(allBodies(doc).map((b) => b.id));
  const components = new Set(doc.components.map((c) => c.id));
  return {
    bodies: set.members.flatMap((m) => (m.kind === "body" && bodies.has(m.body) ? [m.body] : [])),
    components: set.members.flatMap((m) => (m.kind === "component" && components.has(m.component) ? [m.component] : [])),
  };
}
