// The selection sets of the document (the folder "Auswahlsätze" of the browser tree, roadmap 3.7, Konzept 4.5 and E152): named lists of things the
// user picked (bodies, components, faces, edges, corners, sketches, mixed) that one click selects again. A set stores references (ids and the persistent
// names of faces, edges and corners), never copies, and it never changes by itself: a member that is gone stays in the list and the window shows it as
// missing, until the user replaces or deletes the set.
//
// Every edit here (create, rename, replace, delete) is one undo step and marks the document as changed, like any other edit of it; selecting a set
// changes nothing in the document. The engine never reads the sets. The field is optional and belongs to document format 3 (no new version number).
import type { DocumentStore } from "./store.ts";
import type { HalfCubeDocument, SelectionSet, SelectionSetMember } from "./types.ts";

/** A sanity limit on the list, so a document that is read back into memory whole cannot grow without bound. */
export const MAX_SELECTION_SETS = 100;
/** The longest name of a set, in characters (counted like a text field counts them). */
export const MAX_SELECTION_SET_NAME_LENGTH = 80;
/** The most things one set holds. */
export const MAX_SELECTION_SET_MEMBERS = 10000;

/** The sets of the document (an empty list for a document without any). */
export const selectionSetsOf = (doc: Pick<HalfCubeDocument, "selectionSets">): readonly SelectionSet[] => doc.selectionSets ?? [];

/** What identifies a member: two members with the same key are the same thing. */
export function memberKey(member: SelectionSetMember): string {
  switch (member.kind) {
    case "body":
      return `body:${member.body}`;
    case "component":
      return `component:${member.component}`;
    case "sketch":
      return `sketch:${member.sketch}`;
    case "face":
      return `face:${member.body}:${member.face}`;
    case "edge":
      return `edge:${member.body}:${member.edge}`;
    case "vertex":
      return `vertex:${member.body}:${member.vertex}`;
  }
}

/** The members without repeats, in the order they came. */
export function distinctMembers(members: readonly SelectionSetMember[]): SelectionSetMember[] {
  const seen = new Set<string>();
  const out: SelectionSetMember[] = [];
  for (const m of members) {
    const key = memberKey(m);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(m);
  }
  return out;
}

/** What is wrong with a name typed for a set, or null: "empty" (nothing but spaces) or "too_long" (more than MAX_SELECTION_SET_NAME_LENGTH). */
export function selectionSetNameIssue(name: string): "empty" | "too_long" | null {
  if (name.trim() === "") return "empty";
  return name.length > MAX_SELECTION_SET_NAME_LENGTH ? "too_long" : null;
}

const nameProblems = (name: string, path: string): string[] => {
  const issue = selectionSetNameIssue(name);
  if (issue === "empty") return [`${path} must not be empty.`];
  if (issue === "too_long") return [`${path} is ${name.length} characters long; a name has at most ${MAX_SELECTION_SET_NAME_LENGTH}.`];
  return [];
};

const memberFields = (member: SelectionSetMember): string[] => {
  switch (member.kind) {
    case "body":
      return [member.body];
    case "component":
      return [member.component];
    case "sketch":
      return [member.sketch];
    case "face":
      return [member.body, member.face];
    case "edge":
      return [member.body, member.edge];
    case "vertex":
      return [member.body, member.vertex];
  }
};

/** The rules the schema cannot say: unique ids, a name, the limits, no member twice, no empty id. Empty = valid. */
export function selectionSetProblems(sets: readonly SelectionSet[], path = "document.selectionSets"): string[] {
  const out: string[] = [];
  if (sets.length > MAX_SELECTION_SETS) out.push(`${path} holds ${sets.length} sets; a document holds at most ${MAX_SELECTION_SETS}.`);
  const ids = new Map<string, number>();
  sets.forEach((s, i) => {
    const at = `${path}[${i}]`;
    const same = ids.get(s.id);
    if (same !== undefined) out.push(`${at}.id "${s.id}" is also the id of ${path}[${same}]; ids are unique.`);
    else ids.set(s.id, i);
    out.push(...nameProblems(s.name, `${at}.name`));
    if (s.members.length > MAX_SELECTION_SET_MEMBERS) out.push(`${at}.members holds ${s.members.length} things; a set holds at most ${MAX_SELECTION_SET_MEMBERS}.`);
    const keys = new Set<string>();
    s.members.forEach((m, j) => {
      if (memberFields(m).some((f) => f === "")) out.push(`${at}.members[${j}] names an empty id or name.`);
      const key = memberKey(m);
      if (keys.has(key)) out.push(`${at}.members[${j}] is in the set twice (${key}).`);
      else keys.add(key);
    });
  });
  return out;
}

/**
 * A default name for a new set that no set carries yet: "<base> <n>" with the smallest n from the number of sets plus one upwards that is free
 * ("Auswahlsatz 4" after three sets). The window passes the base word in its language.
 */
export function nextSelectionSetName(sets: readonly SelectionSet[], base: string): string {
  const taken = new Set(sets.map((s) => s.name));
  for (let n = sets.length + 1; ; n += 1) {
    const name = `${base} ${n}`;
    if (!taken.has(name)) return name;
  }
}

/** Why an edit of the sets was refused (nothing was committed). */
export type SelectionSetFailure =
  | { ok: false; reason: "invalid_name"; problems: string[] }
  | { ok: false; reason: "empty_set" }
  | { ok: false; reason: "too_many"; limit: number }
  | { ok: false; reason: "too_many_members"; limit: number }
  | { ok: false; reason: "not_found"; id: string };

type Failure<R extends SelectionSetFailure["reason"]> = Extract<SelectionSetFailure, { reason: R }>;

const find = (store: DocumentStore, id: string): SelectionSet | undefined => selectionSetsOf(store.getSnapshot()).find((s) => s.id === id);

const withSets = (doc: HalfCubeDocument, sets: readonly SelectionSet[]): HalfCubeDocument => {
  if (sets.length > 0) return { ...doc, selectionSets: [...sets] };
  // A document without sets carries no field at all, like one that never had any.
  const rest = { ...doc };
  delete rest.selectionSets;
  return rest;
};

/** Creates a set from the given things (one undo step). A set with nothing in it is refused: there would be nothing to select. */
export function createSelectionSet(store: DocumentStore, name: string, members: readonly SelectionSetMember[]): { ok: true; set: SelectionSet } | Failure<"invalid_name" | "empty_set" | "too_many" | "too_many_members"> {
  const trimmed = name.trim();
  const bad = nameProblems(trimmed, "name");
  if (bad.length) return { ok: false, reason: "invalid_name", problems: bad };
  const list = distinctMembers(members);
  if (list.length === 0) return { ok: false, reason: "empty_set" };
  if (list.length > MAX_SELECTION_SET_MEMBERS) return { ok: false, reason: "too_many_members", limit: MAX_SELECTION_SET_MEMBERS };
  if (selectionSetsOf(store.getSnapshot()).length >= MAX_SELECTION_SETS) return { ok: false, reason: "too_many", limit: MAX_SELECTION_SETS };
  const set: SelectionSet = { id: store.newId("w"), name: trimmed, members: list };
  store.commit((d) => withSets(d, [...selectionSetsOf(d), set]));
  return { ok: true, set };
}

/** Gives a set another name (trimmed). The same name changes nothing: no undo step. */
export function renameSelectionSet(store: DocumentStore, id: string, name: string): { ok: true; set: SelectionSet; changed: boolean } | Failure<"invalid_name" | "not_found"> {
  const set = find(store, id);
  if (!set) return { ok: false, reason: "not_found", id };
  const trimmed = name.trim();
  const bad = nameProblems(trimmed, "name");
  if (bad.length) return { ok: false, reason: "invalid_name", problems: bad };
  if (trimmed === set.name) return { ok: true, set, changed: false };
  const next: SelectionSet = { ...set, name: trimmed };
  store.commit((d) => withSets(d, selectionSetsOf(d).map((s) => (s.id === id ? next : s))));
  return { ok: true, set: next, changed: true };
}

/** Puts other things into a set (id and name stay), one undo step. The same list changes nothing. A list with nothing in it is refused. */
export function replaceSelectionSet(store: DocumentStore, id: string, members: readonly SelectionSetMember[]): { ok: true; set: SelectionSet; changed: boolean } | Failure<"empty_set" | "too_many_members" | "not_found"> {
  const set = find(store, id);
  if (!set) return { ok: false, reason: "not_found", id };
  const list = distinctMembers(members);
  if (list.length === 0) return { ok: false, reason: "empty_set" };
  if (list.length > MAX_SELECTION_SET_MEMBERS) return { ok: false, reason: "too_many_members", limit: MAX_SELECTION_SET_MEMBERS };
  if (list.length === set.members.length && list.every((m, i) => memberKey(m) === memberKey(set.members[i]!))) return { ok: true, set, changed: false };
  const next: SelectionSet = { ...set, members: list };
  store.commit((d) => withSets(d, selectionSetsOf(d).map((s) => (s.id === id ? next : s))));
  return { ok: true, set: next, changed: true };
}

/** Removes a set (one undo step). The things in it stay in the model. */
export function deleteSelectionSet(store: DocumentStore, id: string): { ok: true; set: SelectionSet } | Failure<"not_found"> {
  const set = find(store, id);
  if (!set) return { ok: false, reason: "not_found", id };
  store.commit((d) => withSets(d, selectionSetsOf(d).filter((s) => s.id !== id)));
  return { ok: true, set };
}
