// Occurrences: one component at several places (HalfCubeDocument.occurrences).
//
// A component without occurrences lies once in the space of the component around it and shares its coordinate system; that is every component of a document
// that has none. With its first occurrence a component gets a space of its own, shared by the components below it: its geometry is computed once, in its own
// coordinates, and shown at every place. So a step may only work with things of its own space, and a component can be given one only when it is closed: no step
// in it uses anything outside, and none outside uses anything in it (closednessOf). This rule is never loosened: a place is no step of the timeline, and no
// step ever sees what it moves.
//
// `in` names a component, not one of its occurrences: what lies in an assembly that is at two places is at both. A place is therefore the way to it, the ids
// of the occurrences from the top ("i7/i3"); the document itself only knows the occurrences, the paths are worked out here (expandPlaces).
//
// Pure functions of the document; none of them commits, has a command or a text. What a document has to keep is in occurrence-rules.ts.
import { composePlacements, IDENTITY_PLACEMENT, isValidPlacement, normalisePlacement, type Placement } from "../assembly/placement.ts";
import { MAX_OCCURRENCE_PLACES } from "../engine/generated/protocol.ts";
import { bodiesWorkedOn } from "./component-steps.ts";
import { componentOf, componentOfBody, containmentOf, isWithin, MAX_COMPONENT_DEPTH, parentOf, ROOT_COMPONENT, withParent, type Containment } from "./components.ts";
import { withCurrentFormat } from "./create.ts";
import { jointsWithOwnSpace, jointsWithoutOwnSpace, settleJoints, withJointsMoved } from "./joints.ts";
import { stepNeeds, usedBodies } from "./kinds/derive.ts";
import { withinModelExtent } from "./model-limits.ts";
import type { Component, Feature, HalfCubeDocument, Occurrence, OccurrencePlace } from "./types.ts";

export { MAX_OCCURRENCE_PLACES };

type Tree = Pick<HalfCubeDocument, "components" | "occurrences">;
type Doc = Tree & Pick<HalfCubeDocument, "timeline">;

export const occurrencesOf = (doc: Pick<HalfCubeDocument, "occurrences">): readonly Occurrence[] => doc.occurrences ?? [];

/** The occurrences of one component, in the order of the list. */
export const occurrencesOfComponent = (doc: Pick<HalfCubeDocument, "occurrences">, component: string): Occurrence[] => occurrencesOf(doc).filter((o) => o.component === component);

// ------------------------------------------------------------------------------------------------ spaces

/** Whether the component has a space of its own: it has an occurrence, or it is the top one, whose space is that of the document. */
export const hasOwnSpace = (doc: Pick<HalfCubeDocument, "occurrences">, component: string): boolean =>
  component === ROOT_COMPONENT || occurrencesOf(doc).some((o) => o.component === component);

/** The component whose space each component lies in, by id: itself when it has its own, otherwise that of the component around it. */
export function spacesOf(doc: Tree, { order }: Pick<Containment, "order"> = containmentOf(doc)): Map<string, string> {
  const placed = new Set(occurrencesOf(doc).map((o) => o.component));
  const out = new Map<string, string>();
  for (const c of order) {
    const parent = parentOf(doc, c);
    out.set(c.id, parent === null || placed.has(c.id) ? c.id : (out.get(parent) ?? c.id));
  }
  return out;
}

/** The component whose space a component lies in (spacesOf); root for one the document does not have. */
export function spaceOf(doc: Tree, component: string): string {
  const seen = new Set<string>();
  for (let at = component; !seen.has(at); ) {
    if (hasOwnSpace(doc, at)) return at;
    seen.add(at);
    const c = componentOf(doc, at);
    at = (c && parentOf(doc, c)) ?? ROOT_COMPONENT;
  }
  return ROOT_COMPONENT;
}

// ------------------------------------------------------------------------------------------------ closed components

export interface HoldingStep {
  step: string;
  /** The components outside that the step ties it to, in the order of the document. */
  components: string[];
}

export interface Closedness {
  /** Nothing ties the component (with what is below it) to anything outside, so it can have a space of its own. */
  closed: boolean;
  /** The steps that do tie it, in timeline order. */
  holding: HoldingStep[];
  /**
   * The smallest set of components that is closed together and has this one in it, named by the components at its top, in the order of the document: putting
   * these into one component makes one that can have its own space. Only the component itself when it is closed; null when the top component would
   * have to be in it, so there is no such set.
   */
  together: string[] | null;
}

/** Every component a step has to do with: its own, those of the bodies it makes, changes, ends or reads, and those of the steps it needs. */
function componentsTiedBy(doc: Doc, step: Feature, componentOfStep: ReadonlyMap<string, string>): Set<string> {
  const out = new Set([step.component]);
  for (const body of [...bodiesWorkedOn(doc, step), ...usedBodies(step)]) {
    const component = componentOfBody(doc, body);
    if (component) out.add(component.id);
  }
  for (const needed of stepNeeds(step, doc)) {
    const component = componentOfStep.get(needed);
    if (component !== undefined) out.add(component);
  }
  return out;
}

/** Whether a component can have a space of its own, and if not, what ties it and what would have to come along. Null for root and for an unknown id. */
export function closednessOf(doc: Doc, id: string): Closedness | null {
  if (id === ROOT_COMPONENT || !componentOf(doc, id)) return null;
  const position = new Map(doc.components.map((c, i) => [c.id, i]));
  const inOrder = (ids: Iterable<string>): string[] => [...ids].sort((a, b) => position.get(a)! - position.get(b)!);
  // The components that share the space of one and lie below it: what has occurrences has a space of its own already and is tied to nothing.
  const below = new Map<string, string[]>();
  for (const c of doc.components) {
    const parent = parentOf(doc, c);
    if (parent !== null && !hasOwnSpace(doc, c.id)) (below.get(parent) ?? below.set(parent, []).get(parent)!).push(c.id);
  }
  const set = new Set<string>();
  const take = (component: string): void => {
    const open = [component];
    for (let at = open.pop(); at !== undefined; at = open.pop()) {
      if (set.has(at)) continue;
      set.add(at);
      open.push(...(below.get(at) ?? []));
    }
  };
  take(id);
  const componentOfStep = new Map(doc.timeline.map((f) => [f.id, f.component]));
  const ties = doc.timeline.map((f) => ({ step: f.id, components: componentsTiedBy(doc, f, componentOfStep) }));
  const crossing = (): typeof ties => ties.filter((t) => [...t.components].some((c) => set.has(c)) && [...t.components].some((c) => !set.has(c)));
  const holding = crossing().map((t) => ({ step: t.step, components: inOrder([...t.components].filter((c) => !set.has(c))) }));
  // Whatever a tying step touches has to be in the set as well, which can make another step a tying one.
  for (let open = crossing(); open.length > 0 && !set.has(ROOT_COMPONENT); open = crossing()) for (const t of open) for (const c of t.components) take(c);
  const tops = [...set].filter((c) => !set.has(parentOf(doc, componentOf(doc, c)!) ?? ""));
  return { closed: holding.length === 0, holding, together: set.has(ROOT_COMPONENT) ? null : inOrder(tops) };
}

// ------------------------------------------------------------------------------------------------ places

/** Where an occurrence lies in the component it is in, for computing with it. */
export const placementOf = (occurrence: Pick<Occurrence, "place">): Placement => {
  const { place } = occurrence;
  return place === undefined ? IDENTITY_PLACEMENT : { move: [place.move.x, place.move.y, place.move.z], turn: [place.turn.x, place.turn.y, place.turn.z, place.turn.w] };
};

/** A placement in the one stored form: the turn of length 1 with w not below 0, no negative zeros, and undefined when nothing is moved or turned. */
export function storedPlace(placement: Placement): OccurrencePlace | undefined {
  const { move, turn } = normalisePlacement(placement);
  // A sum with 0 makes 0 of -0.
  const [x, y, z] = move.map((v) => v + 0) as [number, number, number];
  const [tx, ty, tz, tw] = turn.map((v) => v + 0) as [number, number, number, number];
  if ([x, y, z, tx, ty, tz].every((v) => v === 0)) return undefined;
  return { move: { x, y, z }, turn: { x: tx, y: ty, z: tz, w: tw } };
}

/** The occurrence at another place; without the field when the place is none. */
function withPlacement(occurrence: Occurrence, placement: Placement): Occurrence {
  const { place: _place, ...rest } = occurrence;
  const place = storedPlace(placement);
  return place === undefined ? rest : { ...rest, place };
}

export interface PlaceCount {
  /** The places of all occurrences: each counted once for each place of the component it lies in. */
  places: number;
  /** The bodies shown: each counted once for each place of its component. */
  bodies: number;
}

/** How many places a document has, worked out without laying them out. Counts up to one more than the limit, never further, so nested assemblies cost nothing. */
export function countPlaces(doc: Tree, { order }: Pick<Containment, "order"> = containmentOf(doc)): PlaceCount {
  const capped = (n: number): number => Math.min(n, MAX_OCCURRENCE_PLACES + 1);
  const placed = new Map<string, Occurrence[]>();
  for (const o of occurrencesOf(doc)) (placed.get(o.component) ?? placed.set(o.component, []).get(o.component)!).push(o);
  const times = new Map<string, number>();
  let places = 0;
  let bodies = 0;
  for (const c of order) {
    const own = placed.get(c.id);
    const n = own ? own.reduce((sum, o) => capped(sum + (times.get(o.in) ?? 0)), 0) : (times.get(parentOf(doc, c) ?? "") ?? 1);
    times.set(c.id, n);
    if (own) places = capped(places + n);
    bodies = capped(bodies + n * c.bodies.length);
  }
  return { places, bodies };
}

/** One place of a space in the document: the way to it, and where its coordinates lie in those of the top component. */
export interface Place {
  /** The ids of the occurrences on the way, joined with "/" ("i7/i3"); "" for the top component. */
  path: string;
  occurrences: readonly string[];
  /** The component placed here; what is in it and in the components below it that share its space is shown here. */
  component: string;
  /** A point p of the component lies at move + turn * p in the top component. */
  at: Placement;
  /** The eye of an occurrence on the way is off. */
  hidden: boolean;
}

/**
 * Every place of the document, the top component first, then each occurrence followed by those in it, in the order of the list. Throws for a document with more
 * places than MAX_OCCURRENCE_PLACES; one that passed the document check has no more.
 */
export function expandPlaces(doc: Tree): Place[] {
  const containment = containmentOf(doc);
  const { places } = countPlaces(doc, containment);
  if (containment.circle !== null || places > MAX_OCCURRENCE_PLACES) throw new RangeError("The places of the document cannot be laid out: there are too many, or a component lies in itself.");
  const spaces = spacesOf(doc, containment);
  const inSpace = new Map<string, Occurrence[]>();
  for (const o of occurrencesOf(doc)) {
    const space = spaces.get(o.in);
    if (space !== undefined) (inSpace.get(space) ?? inSpace.set(space, []).get(space)!).push(o);
  }
  const out: Place[] = [];
  const open: Place[] = [{ path: "", occurrences: [], component: ROOT_COMPONENT, at: IDENTITY_PLACEMENT, hidden: false }];
  for (let at = open.pop(); at !== undefined; at = open.pop()) {
    out.push(at);
    const here = at;
    const inIt = (inSpace.get(here.component) ?? []).map((o): Place => ({
      path: here.path === "" ? o.id : `${here.path}/${o.id}`,
      occurrences: [...here.occurrences, o.id],
      component: o.component,
      at: composePlacements(here.at, placementOf(o)),
      hidden: here.hidden || o.hidden === true,
    }));
    open.push(...inIt.reverse());
  }
  return out;
}

/** The places of every component, by id: those of the space it lies in. The bodies of a component are shown once at each of them. */
export function placesByComponent(doc: Tree): Map<string, Place[]> {
  const bySpace = new Map<string, Place[]>();
  for (const p of expandPlaces(doc)) (bySpace.get(p.component) ?? bySpace.set(p.component, []).get(p.component)!).push(p);
  return new Map([...spacesOf(doc)].map(([component, space]) => [component, bySpace.get(space) ?? []]));
}

/**
 * What each occurrence is called, by id: the name the user gave it, otherwise that of its component with a number, "Halter:1", "Halter:2", counted in the order
 * of the list over the whole document.
 */
export function occurrenceNames(doc: Tree): Map<string, string> {
  const names = new Map(doc.components.map((c) => [c.id, c.name]));
  const counted = new Map<string, number>();
  const out = new Map<string, string>();
  for (const o of occurrencesOf(doc)) {
    const n = (counted.get(o.component) ?? 0) + 1;
    counted.set(o.component, n);
    out.set(o.id, o.name ?? `${names.get(o.component) ?? o.component}:${n}`);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ changes

/**
 * Why something cannot be done with an occurrence; nothing is changed then.
 * - root: the top component lies in no other one and has no occurrences;
 * - not_closed: steps tie the component to others (closednessOf);
 * - placed: the component has a space of its own already;
 * - not_back: it cannot go back into the space around it: it has none of its own, is there more than once, or is moved or turned;
 * - last: the last occurrence of a component goes only with the component;
 * - circle: the component would lie in itself;
 * - too_deep, too_many: more levels than MAX_COMPONENT_DEPTH, more places or shown bodies than MAX_OCCURRENCE_PLACES;
 * - place: the numbers are no placement, or reach beyond the model.
 */
export type OccurrenceRefusal =
  | { reason: "not_found"; kind: "component" | "occurrence"; id: string }
  | { reason: "root" }
  | { reason: "not_closed"; closedness: Closedness }
  | { reason: "placed"; id: string }
  | { reason: "not_back"; occurrences: number }
  | { reason: "last"; component: string }
  | { reason: "circle"; component: string; in: string }
  | { reason: "too_deep"; depth: number }
  | { reason: "too_many"; allowed: number }
  | { reason: "place" };

export type OccurrenceChange = { ok: true; doc: HalfCubeDocument } | { ok: false; refusal: OccurrenceRefusal };

const refused = (refusal: OccurrenceRefusal): { ok: false; refusal: OccurrenceRefusal } => ({ ok: false, refusal });

/**
 * The document with this list of occurrences, in the form it is stored: no empty list, the format version that goes with it, and without the joints that lost an
 * occurrence they stood on (joints.ts settleJoints).
 */
export const withOccurrences = (doc: HalfCubeDocument, occurrences: readonly Occurrence[]): HalfCubeDocument => settleJoints(withCurrentFormat({ ...doc, occurrences: [...occurrences] }));

/** The changed document, or why it cannot be one: the rules between the components that a place can break. */
function settled(doc: HalfCubeDocument): OccurrenceChange {
  const containment = containmentOf(doc);
  const depth = Math.max(0, ...containment.depth.values());
  if (depth > MAX_COMPONENT_DEPTH) return refused({ reason: "too_deep", depth });
  const { places, bodies } = countPlaces(doc, containment);
  return Math.max(places, bodies) > MAX_OCCURRENCE_PLACES ? refused({ reason: "too_many", allowed: MAX_OCCURRENCE_PLACES }) : { ok: true, doc };
}

const usable = (p: Placement): boolean => isValidPlacement(p) && p.move.every(withinModelExtent);

const changeComponent = (doc: HalfCubeDocument, id: string, change: (c: Component) => Component): HalfCubeDocument => ({ ...doc, components: doc.components.map((c) => (c.id === id ? change(c) : c)) });

/**
 * Gives a component a space of its own: it gets one occurrence in the component it lies in, not moved, so nothing looks different. Only for a closed one.
 * `id` is the new id of the occurrence.
 */
export function giveOwnSpace(doc: HalfCubeDocument, component: string, id: string): OccurrenceChange {
  const c = componentOf(doc, component);
  if (!c) return refused({ reason: "not_found", kind: "component", id: component });
  if (component === ROOT_COMPONENT) return refused({ reason: "root" });
  if (hasOwnSpace(doc, component)) return refused({ reason: "placed", id: component });
  const closedness = closednessOf(doc, component)!;
  if (!closedness.closed) return refused({ reason: "not_closed", closedness });
  const occurrence: Occurrence = { id, component, in: parentOf(doc, c)! };
  // The joints of the space it leaves go through the new occurrence where they stand on something inside it, so none of them moves anything.
  const joints = jointsWithOwnSpace(doc, component, occurrence);
  const placed = changeComponent(doc, component, (x) => withParent(x, ROOT_COMPONENT));
  return settled(withOccurrences(joints === undefined ? placed : { ...placed, joints }, [...occurrencesOf(doc), occurrence]));
}

/**
 * Puts a component back into the space of the component around it. Only with exactly one occurrence that is neither moved nor turned, so nothing looks
 * different and no step sees other coordinates. The name and the hold of the occurrence go with it; one that is hidden leaves a hidden component.
 */
export function takeOwnSpace(doc: HalfCubeDocument, component: string): OccurrenceChange {
  if (!componentOf(doc, component)) return refused({ reason: "not_found", kind: "component", id: component });
  if (component === ROOT_COMPONENT) return refused({ reason: "root" });
  const own = occurrencesOfComponent(doc, component);
  const [only] = own;
  if (only === undefined || own.length > 1 || storedPlace(placementOf(only)) !== undefined) return refused({ reason: "not_back", occurrences: own.length });
  const back = changeComponent(doc, component, (c) => ({ ...withParent(c, only.in), ...(only.hidden ? { hidden: true as const } : {}) }));
  // The occurrence was neither moved nor turned, so the joints name the same geometry at the same place without it.
  const joints = jointsWithoutOwnSpace(doc, only.id);
  return settled(withOccurrences(joints === undefined ? back : { ...back, joints }, occurrencesOf(doc).filter((o) => o !== only)));
}

export interface NewOccurrence {
  component: string;
  /** The component it lies in. */
  in: string;
  placement?: Placement;
  name?: string;
}

/**
 * Puts a component at one more place. One without occurrences gets its own space first (giveOwnSpace), so it also stays where it is. `newId` gives the ids; it
 * is asked once or twice, and only when nothing is refused before.
 */
export function addOccurrence(doc: HalfCubeDocument, asked: NewOccurrence, newId: () => string): OccurrenceChange {
  const { component, placement = IDENTITY_PLACEMENT } = asked;
  for (const id of [component, asked.in]) if (!componentOf(doc, id)) return refused({ reason: "not_found", kind: "component", id });
  if (component === ROOT_COMPONENT) return refused({ reason: "root" });
  if (isWithin(doc, component, asked.in)) return refused({ reason: "circle", component, in: asked.in });
  if (!usable(placement)) return refused({ reason: "place" });
  let base = doc;
  if (!hasOwnSpace(doc, component)) {
    const closedness = closednessOf(doc, component)!;
    if (!closedness.closed) return refused({ reason: "not_closed", closedness });
    const own = giveOwnSpace(doc, component, newId());
    if (!own.ok) return own;
    base = own.doc;
  }
  const occurrence = withPlacement({ id: newId(), component, in: asked.in, ...(asked.name === undefined ? {} : { name: asked.name }) }, placement);
  return settled(withOccurrences(base, [...occurrencesOf(base), occurrence]));
}

/** Takes one place of a component away. The last one is refused: without it the component would fall back into the space around it. */
export function removeOccurrence(doc: HalfCubeDocument, id: string): OccurrenceChange {
  const occurrence = occurrencesOf(doc).find((o) => o.id === id);
  if (!occurrence) return refused({ reason: "not_found", kind: "occurrence", id });
  if (occurrencesOfComponent(doc, occurrence.component).length === 1) return refused({ reason: "last", component: occurrence.component });
  return { ok: true, doc: withOccurrences(doc, occurrencesOf(doc).filter((o) => o !== occurrence)) };
}

export interface OccurrencePatch {
  /** Where it lies in the component it is in. */
  placement?: Placement;
  /** Another component to lie in; the placement stays as it is, so it is read in that one's coordinates. */
  in?: string;
  /** null: the name of the component with a number again. */
  name?: string | null;
  hidden?: boolean;
  fixed?: boolean;
}

/** Changes one occurrence; what the patch does not name stays. The same object when nothing is different. */
export function changeOccurrence(doc: HalfCubeDocument, id: string, patch: OccurrencePatch): OccurrenceChange {
  const before = occurrencesOf(doc).find((o) => o.id === id);
  if (!before) return refused({ reason: "not_found", kind: "occurrence", id });
  if (patch.in !== undefined && !componentOf(doc, patch.in)) return refused({ reason: "not_found", kind: "component", id: patch.in });
  if (patch.in !== undefined && isWithin(doc, before.component, patch.in)) return refused({ reason: "circle", component: before.component, in: patch.in });
  if (patch.placement !== undefined && !usable(patch.placement)) return refused({ reason: "place" });
  let next: Occurrence = patch.placement === undefined ? { ...before } : withPlacement(before, patch.placement);
  if (patch.in !== undefined && patch.in !== before.in) {
    // An offset of the exploded view is told in the coordinates of where it lay, and against the parts there.
    const { explode: _explode, ...rest } = next;
    next = { ...rest, in: patch.in };
  }
  if (patch.name === null) delete next.name;
  else if (patch.name !== undefined) next.name = patch.name;
  for (const key of ["hidden", "fixed"] as const) {
    if (patch[key] === true) next[key] = true;
    else if (patch[key] === false) delete next[key];
  }
  if (sameOccurrence(before, next)) return { ok: true, doc };
  return settled(withOccurrences(doc, occurrencesOf(doc).map((o) => (o === before ? next : o))));
}

const sameOccurrence = (a: Occurrence, b: Occurrence): boolean => {
  const text = (o: Occurrence): string => JSON.stringify([o.in, o.name ?? null, o.hidden ?? false, o.fixed ?? false, placementOf(o)]);
  return text(a) === text(b);
};

/** The document without the occurrences that place a component of `gone` or lie in one, and without the joints of those or in them: what a deleted component leaves behind. */
export function withoutOccurrencesOf(doc: HalfCubeDocument, gone: ReadonlySet<string>): HalfCubeDocument {
  const kept = occurrencesOf(doc).filter((o) => !gone.has(o.component) && !gone.has(o.in));
  return kept.length === occurrencesOf(doc).length && !(doc.joints ?? []).some((j) => gone.has(j.in)) ? doc : withOccurrences(doc, kept);
}

/** The document with what lay in one component lying in another one, its joints included; only right when both share a space. */
export function withOccurrencesMoved(doc: HalfCubeDocument, from: string, to: string): HalfCubeDocument {
  const moved = withJointsMoved(doc, from, to);
  return occurrencesOf(moved).some((o) => o.in === from) ? withOccurrences(moved, occurrencesOf(moved).map((o) => (o.in === from ? { ...o, in: to } : o))) : moved;
}
