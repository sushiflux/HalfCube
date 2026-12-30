// What a user does with the places of a part: put the same part in once more, make an independent copy, hold it, hide it, name it, delete one place, put it back,
// and put what is built together into one component so it can be moved. Pure functions of the document (plan...) plus thin wrappers that commit the result to
// the store as exactly one undo step; the commands occurrence.* and the menus call these. The rules themselves are in document/occurrences.ts.
import { IDENTITY_PLACEMENT, type Placement } from "../assembly/placement.ts";
import { componentDepth, componentOf, componentPath, hasComponent, MAX_COMPONENT_DEPTH, nextComponentColor, parentOf, ROOT_COMPONENT, withParent } from "../document/components.ts";
import {
  addOccurrence,
  changeOccurrence,
  closednessOf,
  giveOwnSpace,
  hasOwnSpace,
  occurrencesOf,
  occurrencesOfComponent,
  placementOf,
  removeOccurrence,
  storedPlace,
  takeOwnSpace,
  withOccurrences,
  type Closedness,
  type OccurrenceRefusal,
} from "../document/occurrences.ts";
import type { DocumentStore } from "../document/store.ts";
import { shortened } from "../document/text.ts";
import type { Component, HalfCubeDocument, Occurrence } from "../document/types.ts";
import { freeComponentNameLike } from "./component-edit.ts";
import { settledCopy, withPartCopy } from "./part-copy.ts";
import { MAX_NAME_LENGTH, nameProblem, normalizeName, type NameError } from "./timeline-edit.ts";

/**
 * Why something cannot be done with a place; nothing is changed then. Besides the reasons of document/occurrences.ts:
 * - name: the name is not usable (duplicate: another place in the same component has it);
 * - only_place: a part that is there once is independent already;
 * - invalid: the document check or the formulas do not accept the result.
 */
export type PlaceRefusal = OccurrenceRefusal | { reason: "name"; error: NameError; name: string } | { reason: "only_place"; component: string } | { reason: "invalid"; problems: readonly string[] };
export type PlaceRefused = { ok: false; refusal: PlaceRefusal };

const refused = (refusal: PlaceRefusal): PlaceRefused => ({ ok: false, refusal });
const unknown = (kind: "component" | "occurrence", id: string): PlaceRefused => refused({ reason: "not_found", kind, id });
const occurrenceOf = (doc: HalfCubeDocument, id: string): Occurrence | undefined => occurrencesOf(doc).find((o) => o.id === id);

/** What a place is called in the window, by the id of its occurrence: the name the user gave it, the name of the part, and from two places on with a number ("Halter:2"). */
export function placeNames(doc: Pick<HalfCubeDocument, "components" | "occurrences">): Map<string, string> {
  const names = new Map(doc.components.map((c) => [c.id, c.name]));
  const times = new Map<string, number>();
  for (const o of occurrencesOf(doc)) times.set(o.component, (times.get(o.component) ?? 0) + 1);
  const numbers = placeNumbers(doc);
  return new Map(
    occurrencesOf(doc).map((o) => {
      const name = names.get(o.component) ?? o.component;
      return [o.id, o.name ?? (times.get(o.component)! > 1 ? `${name}:${numbers.get(o.id)}` : name)];
    }),
  );
}

/** The number of each place among those of its component, from 1, in the order of the list. */
export function placeNumbers(doc: Pick<HalfCubeDocument, "occurrences">): Map<string, number> {
  const counted = new Map<string, number>();
  return new Map(
    occurrencesOf(doc).map((o) => {
      const n = (counted.get(o.component) ?? 0) + 1;
      counted.set(o.component, n);
      return [o.id, n];
    }),
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The same part once more

export interface PlaceAgain {
  component: string;
  /** The component it lies in. */
  in: string;
  /** Where it lies in that component. */
  placement?: Placement;
}
export type PlaceAgainResult = { ok: true; occurrence: string; component: string; count: number } | PlaceRefused;

/** Puts the same part in once more, as one undo step. A part that had no place of its own yet gets one where it is, so nothing that is there moves. */
export function placeAgain(store: DocumentStore, asked: PlaceAgain): PlaceAgainResult {
  const change = addOccurrence(store.getSnapshot(), asked, () => store.newId("i"));
  if (!change.ok) return change;
  const occurrence = occurrencesOf(change.doc).at(-1)!.id;
  store.commit(change.doc);
  return { ok: true, occurrence, component: asked.component, count: occurrencesOfComponent(change.doc, asked.component).length };
}

// ---------------------------------------------------------------------------------------------------------------------
// An independent copy

export interface IndependentCopy extends PlaceAgain {
  /** The name wanted for the copy; a number goes behind it when a component beside it has it. */
  name: string;
}
export type IndependentResult = { ok: true; component: string; name: string; occurrence: string } | PlaceRefused;

/** Why a component cannot be copied as a whole, or null. */
function copyRefusal(doc: HalfCubeDocument, component: string): PlaceRefusal | null {
  if (!hasComponent(doc, component)) return { reason: "not_found", kind: "component", id: component };
  if (component === ROOT_COMPONENT) return { reason: "root" };
  const closedness = closednessOf(doc, component)!;
  return closedness.closed ? null : { reason: "not_closed", closedness };
}

/** Copies a part with everything in it as one undo step. The copy has nothing to do with the original any more: changes to one do not reach the other. */
export function copyIndependent(store: DocumentStore, asked: IndependentCopy): IndependentResult {
  const doc = store.getSnapshot();
  const refusal = copyRefusal(doc, asked.component);
  if (refusal) return refused(refusal);
  if (!hasComponent(doc, asked.in)) return unknown("component", asked.in);
  const name = freeComponentNameLike(doc, asked.in, shortened(asked.name, MAX_NAME_LENGTH));
  const copy = withPartCopy(doc, asked.component, { name, newId: () => store.newId("i"), nextParameter: store.nextParameterValue });
  const id = store.newId("i");
  const placed = withOccurrences(copy.doc, [...occurrencesOf(copy.doc), { id, component: copy.component, in: asked.in }]);
  const moved = changeOccurrence(placed, id, { placement: asked.placement ?? IDENTITY_PLACEMENT });
  return moved.ok ? committedCopy(store, doc, moved.doc, copy.component, id, name) : moved;
}

/** Makes one place of a part independent as one undo step: what stands there becomes a part of its own, at the same place, with the same eye and hold. */
export function makeIndependent(store: DocumentStore, occurrence: string, wanted: (name: string) => string): IndependentResult {
  const doc = store.getSnapshot();
  const here = occurrenceOf(doc, occurrence);
  if (!here) return unknown("occurrence", occurrence);
  if (occurrencesOfComponent(doc, here.component).length === 1) return refused({ reason: "only_place", component: here.component });
  const name = freeComponentNameLike(doc, here.in, shortened(wanted(componentOf(doc, here.component)!.name), MAX_NAME_LENGTH));
  const copy = withPartCopy(doc, here.component, { name, newId: () => store.newId("i"), nextParameter: store.nextParameterValue, through: occurrence });
  const next = withOccurrences(copy.doc, occurrencesOf(copy.doc).map((o) => (o.id === occurrence ? { ...o, component: copy.component } : o)));
  return committedCopy(store, doc, next, copy.component, occurrence, name);
}

function committedCopy(store: DocumentStore, before: HalfCubeDocument, after: HalfCubeDocument, component: string, occurrence: string, name: string): IndependentResult {
  const settled = settledCopy(after, before);
  if (!settled.ok) return refused({ reason: "invalid", problems: settled.problems });
  store.commit(settled.doc);
  return { ok: true, component, occurrence, name };
}

// ---------------------------------------------------------------------------------------------------------------------
// One place

export type PlaceChangeResult = { ok: true; changed: boolean } | PlaceRefused;

/** Commits a changed document as one undo step unless it is the same. */
function committed(store: DocumentStore, change: { ok: true; doc: HalfCubeDocument } | PlaceRefused): PlaceChangeResult {
  if (!change.ok) return change;
  const changed = change.doc !== store.getSnapshot();
  if (changed) store.commit(change.doc);
  return { ok: true, changed };
}

/** Holds a place, so it cannot be moved, or lets it go again. */
export const holdPlace = (store: DocumentStore, occurrence: string, fixed: boolean): PlaceChangeResult => committed(store, changeOccurrence(store.getSnapshot(), occurrence, { fixed }));

/** Moves a place: what the handles and the fields for moving call with the placement in the component it lies in. A held one stays where it is. */
export function movePlace(store: DocumentStore, occurrence: string, placement: Placement): PlaceChangeResult {
  if (occurrenceOf(store.getSnapshot(), occurrence)?.fixed === true) return { ok: true, changed: false };
  return committed(store, changeOccurrence(store.getSnapshot(), occurrence, { placement }));
}

export interface PlaceMove {
  /** The place that moves; absent for a component without a place of its own, which gets one. */
  occurrence?: string | undefined;
  component?: string | undefined;
  placement: Placement;
}
export type PlacesMoved = { ok: true; changed: boolean; occurrences: string[] } | PlaceRefused;

/** Moves several places as one undo step; all of them or none. Held ones stay where they are. */
export function movePlaces(store: DocumentStore, moves: readonly PlaceMove[]): PlacesMoved {
  const before = store.getSnapshot();
  let doc = before;
  const occurrences: string[] = [];
  for (const { occurrence, component, placement } of moves) {
    let id = occurrence;
    if (id === undefined) {
      id = store.newId("i");
      const own = giveOwnSpace(doc, component ?? "", id);
      if (!own.ok) return own;
      doc = own.doc;
    }
    occurrences.push(id);
    if (occurrenceOf(doc, id)?.fixed === true) continue;
    const change = changeOccurrence(doc, id, { placement });
    if (!change.ok) return change;
    doc = change.doc;
  }
  if (doc !== before) store.commit(doc);
  return { ok: true, changed: doc !== before, occurrences };
}

/**
 * Switches the eyes of places on or off as one undo step. Showing one of a part whose own eye is off switches that on and hides the other places instead, so
 * exactly what was asked for appears.
 */
export function showPlaces(store: DocumentStore, ids: readonly string[], visible: boolean): PlaceChangeResult {
  const doc = store.getSnapshot();
  const asked = new Set(ids);
  const list: Occurrence[] = [];
  for (const id of ids) {
    const o = occurrenceOf(doc, id);
    if (!o) return unknown("occurrence", id);
    list.push(o);
  }
  const opened = new Set(visible ? list.map((o) => o.component).filter((c) => componentOf(doc, c)?.hidden === true) : []);
  const wantsHidden = (o: Occurrence): boolean => (asked.has(o.id) ? !visible : o.hidden === true || opened.has(o.component));
  if (opened.size === 0 && occurrencesOf(doc).every((o) => wantsHidden(o) === (o.hidden === true))) return { ok: true, changed: false };
  const occurrences = occurrencesOf(doc).map((o): Occurrence => {
    const { hidden: _hidden, ...rest } = o;
    return wantsHidden(o) ? { ...rest, hidden: true } : rest;
  });
  const components = doc.components.map((c): Component => {
    if (!opened.has(c.id)) return c;
    const { hidden: _hidden, ...rest } = c;
    return rest;
  });
  store.commit(withOccurrences({ ...doc, components }, occurrences));
  return { ok: true, changed: true };
}

/** What is wrong with a name for a place (null: fine). An empty one is fine: the place then goes by the part's name and a number again. */
export function placeNameError(doc: HalfCubeDocument, occurrence: string, text: string): NameError | null {
  if (normalizeName(text) === "") return null;
  const here = occurrenceOf(doc, occurrence);
  const names = placeNames(doc);
  // What stands beside it in the tree: the other places, and the components there that have none of their own.
  const beside = doc.components.filter((c) => !hasOwnSpace(doc, c.id) && parentOf(doc, c) === here?.in);
  return nameProblem([...occurrencesOf(doc).filter((o) => o.in === here?.in).map((o) => ({ id: o.id, name: names.get(o.id)! })), ...beside], text, occurrence);
}

/** Names one place as one undo step; an empty text gives it the part's name and a number again. */
export function renamePlace(store: DocumentStore, occurrence: string, text: string): { ok: true; changed: boolean; name: string } | PlaceRefused {
  const doc = store.getSnapshot();
  if (!occurrenceOf(doc, occurrence)) return unknown("occurrence", occurrence);
  const name = normalizeName(text);
  const error = placeNameError(doc, occurrence, text);
  if (error) return refused({ reason: "name", error, name });
  // The name it has without one of its own is none of its own.
  const automatic = placeNames({ ...doc, occurrences: occurrencesOf(doc).map(({ name: own, ...o }) => (o.id === occurrence || own === undefined ? o : { ...o, name: own })) }).get(occurrence);
  const result = committed(store, changeOccurrence(doc, occurrence, { name: name === "" || name === automatic ? null : name }));
  return result.ok ? { ...result, name: placeNames(store.getSnapshot()).get(occurrence)! } : result;
}

/** Deletes one place as one undo step. The last one is refused (reason last): then the part itself would have to go, which is asked first. */
export const removePlace = (store: DocumentStore, occurrence: string): PlaceChangeResult => committed(store, removeOccurrence(store.getSnapshot(), occurrence));

/** Puts a part that is there once, neither moved nor turned, back into the space of what it lies in: from then on the steps around it can work with it. */
export const putBack = (store: DocumentStore, component: string): PlaceChangeResult => committed(store, takeOwnSpace(store.getSnapshot(), component));

/** Whether putBack would do something; the menu only shows the entry then. */
export function canPutBack(doc: HalfCubeDocument, component: string): boolean {
  const own = occurrencesOfComponent(doc, component);
  return own.length === 1 && storedPlace(placementOf(own[0]!)) === undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// Moving what is built together

/** What moving a part needs: nothing (it has its own space or can get one), the parts it is built together with, or it is not possible at all. */
export type MoveNeeds =
  | { kind: "ready"; occurrence: string }
  /** It is closed and has no place of its own yet: it gets one with the move. */
  | { kind: "own"; component: string }
  | { kind: "together"; component: string; parts: readonly string[]; closedness: Closedness }
  | { kind: "refused"; refusal: PlaceRefusal };

/** What has to happen before a component can be moved. `occurrence`: the place that was chosen, where there is one. */
export function moveNeeds(doc: HalfCubeDocument, component: string, occurrence?: string): MoveNeeds {
  if (!hasComponent(doc, component)) return { kind: "refused", refusal: { reason: "not_found", kind: "component", id: component } };
  if (component === ROOT_COMPONENT) return { kind: "refused", refusal: { reason: "root" } };
  if (hasOwnSpace(doc, component)) return { kind: "ready", occurrence: occurrence ?? occurrencesOfComponent(doc, component)[0]!.id };
  const closedness = closednessOf(doc, component)!;
  if (closedness.closed) return { kind: "own", component };
  if (closedness.together === null) return { kind: "refused", refusal: { reason: "not_closed", closedness } };
  return { kind: "together", component, parts: closedness.together, closedness };
}

export type TogetherResult = { ok: true; component: string; occurrence: string; name: string; created: boolean } | PlaceRefused;

/**
 * Makes the parts that are built together movable as one, in one undo step: they go into one new component, at the nearest component all of them lie in, and that one
 * gets a place of its own, not moved. Nothing looks different. A single one at the top needs no new component. `nameFor` makes the name from those of the parts.
 */
export function placeTogether(store: DocumentStore, component: string, nameFor: (parts: readonly string[]) => string): TogetherResult {
  const doc = store.getSnapshot();
  const needs = moveNeeds(doc, component);
  if (needs.kind === "refused") return refused(needs.refusal);
  if (needs.kind === "ready") return { ok: true, component, occurrence: needs.occurrence, name: componentOf(doc, component)!.name, created: false };
  const parts = needs.kind === "own" ? [component] : needs.parts;
  let base = doc;
  let target = parts[0]!;
  if (parts.length > 1) {
    const parent = commonParent(doc, parts);
    if (componentDepth(doc, parent) + 1 > MAX_COMPONENT_DEPTH) return refused({ reason: "too_deep", depth: componentDepth(doc, parent) + 1 });
    const inside = new Set(parts);
    const names = parts.map((id) => componentOf(doc, id)!.name);
    // The parts leave the place beside it, so their names are free for it.
    const beside = { ...doc, components: doc.components.filter((c) => !inside.has(c.id)) };
    target = store.newId("h");
    const name = freeComponentNameLike(beside, parent, nameFor(names));
    const made: Component = withParent({ id: target, name, color: nextComponentColor(doc), bodies: [] }, parent);
    base = { ...doc, components: [...doc.components, made] };
    for (const id of parts) {
      const free = freeComponentNameLike(base, target, componentOf(doc, id)!.name);
      base = { ...base, components: base.components.map((c) => (c.id === id ? withParent({ ...c, name: free }, target) : c)) };
    }
  }
  const occurrence = store.newId("i");
  const own = giveOwnSpace(base, target, occurrence);
  if (!own.ok) return own;
  store.commit(own.doc);
  return { ok: true, component: target, occurrence, name: componentOf(own.doc, target)!.name, created: parts.length > 1 };
}

/** The nearest component all of these lie in; they share a space, so there is always one. */
function commonParent(doc: HalfCubeDocument, parts: readonly string[]): string {
  const ways = parts.map((id) => componentPath(doc, id).slice(0, -1).map((c) => c.id));
  const first = ways[0]!;
  let shared = 0;
  while (shared < first.length && ways.every((way) => way[shared] === first[shared])) shared++;
  return first[shared - 1] ?? ROOT_COMPONENT;
}
