// Grouping steps of the timeline: make a group of steps that stand next to each other, rename it, take it apart. Pure functions of the document
// plus thin wrappers that commit the result to the store as exactly one undo step; the commands timeline.group, timeline.renameGroup and
// timeline.ungroup and the timeline's menu and keys all call these. A group is only order and a name (document/step-groups.ts): making or
// removing one changes nothing about how the steps are built, so nothing is rebuilt for it.
import { groupNameKey, groupOfStep, groupsOf } from "../document/step-groups.ts";
import type { DocumentStore } from "../document/store.ts";
import type { HalfCubeDocument, TimelineGroup } from "../document/types.ts";
import { nameProblem, normalizeName, type NameError } from "./timeline-edit.ts";

/** The fewest steps a new group is made of. (A group that loses steps by a delete stays until it has none.) */
export const MIN_GROUP_STEPS = 2;

/**
 * Why a group cannot be made. Each has its sentence in the UI (steps.timeline.group*).
 * - not_found: an id is no step of the timeline;
 * - too_few: fewer than MIN_GROUP_STEPS steps;
 * - not_adjacent: two chosen steps have `between` (a step that is not chosen) between them; nothing is moved together by itself;
 * - in_group: a chosen step is in a group already (a group holds no group);
 * - name: the name is not usable.
 */
export type GroupRefusal =
  | { reason: "not_found"; id: string }
  | { reason: "too_few" }
  | { reason: "not_adjacent"; left: string; right: string; between: string }
  | { reason: "in_group"; id: string; group: string }
  | { reason: "name"; error: NameError; name: string };

/** The names that are taken for a group: every step and every other group. */
const takenNames = (doc: HalfCubeDocument, exceptGroup?: string): { id: string; name: string }[] => [...doc.timeline, ...groupsOf(doc).filter((g) => g.id !== exceptGroup)];

/** What is wrong with a name for a group (null: fine): the rules of a step name, unique among the steps and the other groups. */
export const groupNameError = (doc: HalfCubeDocument, text: string, exceptGroup?: string): NameError | null => nameProblem(takenNames(doc, exceptGroup), text, undefined);

/**
 * The first free default name "<base>1", "<base>2" ... among the steps and groups (the same way the steps count: Extrusion1, Extrusion2). base is the
 * word of the UI language ("Gruppe").
 */
export function freeGroupName(doc: HalfCubeDocument, base: string): string {
  const taken = new Set(takenNames(doc).map((n) => groupNameKey(n.name)));
  let k = 1;
  while (taken.has(groupNameKey(`${base}${k}`))) k++;
  return `${base}${k}`;
}

export type GroupCheck = { ok: true; ids: string[] } | { ok: false; refusal: GroupRefusal };

/** Whether the steps can be made a group now, and which ones in timeline order (the answer the menu and the key ask before anything is tried). */
export function canGroup(doc: HalfCubeDocument, ids: readonly string[]): GroupCheck {
  for (const id of ids) if (!doc.timeline.some((f) => f.id === id)) return { ok: false, refusal: { reason: "not_found", id } };
  const chosen = new Set(ids);
  const at = doc.timeline.map((f, i) => ({ id: f.id, i })).filter((e) => chosen.has(e.id));
  if (at.length < MIN_GROUP_STEPS) return { ok: false, refusal: { reason: "too_few" } };
  for (let k = 1; k < at.length; k++) {
    const gap = at[k]!.i - at[k - 1]!.i;
    if (gap !== 1) return { ok: false, refusal: { reason: "not_adjacent", left: at[k - 1]!.id, right: at[k]!.id, between: doc.timeline[at[k - 1]!.i + 1]!.id } };
  }
  for (const e of at) {
    const g = groupOfStep(doc, e.id);
    if (g) return { ok: false, refusal: { reason: "in_group", id: e.id, group: g.id } };
  }
  return { ok: true, ids: at.map((e) => e.id) };
}

export type GroupResult = { ok: true; group: TimelineGroup } | { ok: false; refusal: GroupRefusal };

/**
 * Makes the steps a group as one undo step, named `name` (spaces at the ends dropped; the first free "Gruppe1" style name of `base` when it is absent).
 * The group stands where its steps stand; the id comes from the document's counter.
 */
export function makeGroup(store: DocumentStore, ids: readonly string[], options: { name?: string; base?: string } = {}): GroupResult {
  const doc = store.getSnapshot();
  const check = canGroup(doc, ids);
  if (!check.ok) return check;
  const name = options.name === undefined ? freeGroupName(doc, options.base ?? "Group") : normalizeName(options.name);
  const error = groupNameError(doc, name);
  if (error) return { ok: false, refusal: { reason: "name", error, name } };
  const group: TimelineGroup = { id: store.newId("g"), name, steps: check.ids };
  // The groups stay in timeline order (the order of their first steps).
  const first = (g: Pick<TimelineGroup, "steps">): number => doc.timeline.findIndex((f) => f.id === g.steps[0]);
  const groups = [...groupsOf(doc), group].sort((a, b) => first(a) - first(b));
  store.commit({ ...doc, stepGroups: groups });
  return { ok: true, group };
}

export type RenameGroupResult =
  | { ok: true; changed: boolean; name: string }
  | { ok: false; reason: "not_found"; id: string }
  | { ok: false; reason: "name"; error: NameError; name: string };

/** Gives a group a new name as one undo step. The same name again changes nothing. */
export function renameGroup(store: DocumentStore, id: string, text: string): RenameGroupResult {
  const doc = store.getSnapshot();
  const group = groupsOf(doc).find((g) => g.id === id);
  if (!group) return { ok: false, reason: "not_found", id };
  const name = normalizeName(text);
  if (name === group.name) return { ok: true, changed: false, name };
  const error = groupNameError(doc, text, id);
  if (error) return { ok: false, reason: "name", error, name };
  store.commit({ ...doc, stepGroups: groupsOf(doc).map((g) => (g.id === id ? { ...g, name } : g)) });
  return { ok: true, changed: true, name };
}

export type UngroupResult = { ok: true; name: string; steps: string[] } | { ok: false; reason: "not_found"; id: string };

/** Takes a group apart as one undo step: the steps stay exactly as they are, only the strip goes. */
export function ungroup(store: DocumentStore, id: string): UngroupResult {
  const doc = store.getSnapshot();
  const group = groupsOf(doc).find((g) => g.id === id);
  if (!group) return { ok: false, reason: "not_found", id };
  const rest = groupsOf(doc).filter((g) => g.id !== id);
  const next: HalfCubeDocument = { ...doc };
  if (rest.length === 0) delete next.stepGroups;
  else next.stepGroups = rest;
  store.commit(next);
  return { ok: true, name: group.name, steps: [...group.steps] };
}
