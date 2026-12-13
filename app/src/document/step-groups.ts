// Groups of timeline steps (HalfCubeDocument.stepGroups): a named strip in the timeline over steps that stand next to each other. A group is
// only order and a name; the engine does not read it and builds every step exactly as without it. The rules here are pure functions of the
// document: what makes a list of groups valid (stepGroupProblems, called by documentProblems) and how the store keeps it valid when the
// timeline changes under it (settleStepGroups, called by DocumentStore.commit, the same way formulas are settled).
//
// Why the store settles groups instead of every editor doing it: a step leaves the timeline by delete, a new step is inserted at the rollback
// marker (which can stand inside a group), and other code paths edit the timeline too. One rule in the commit keeps them all consistent, and a
// document that still breaks a rule after it (a hand-made file) is refused by the check, never repaired silently on load.
import type { HalfCubeDocument, TimelineGroup } from "./types.ts";

/** The longest name of a group: the limit of step names (model/timeline-edit.ts, MAX_NAME_LENGTH; a test keeps the two equal). */
export const MAX_GROUP_NAME_CHARS = 64;

type GroupDoc = Pick<HalfCubeDocument, "timeline" | "stepGroups">;

/** The groups of a document (none when the field is absent). */
export const groupsOf = (doc: Pick<HalfCubeDocument, "stepGroups">): readonly TimelineGroup[] => doc.stepGroups ?? [];

/** The group a step is in, or undefined. */
export const groupOfStep = (doc: Pick<HalfCubeDocument, "stepGroups">, stepId: string): TimelineGroup | undefined => groupsOf(doc).find((g) => g.steps.includes(stepId));

/** The positions in the timeline of the first and the last member of a group, or null when the group has no member there. */
export function groupSpan(doc: Pick<HalfCubeDocument, "timeline">, group: Pick<TimelineGroup, "steps">): { first: number; last: number } | null {
  let first = -1;
  let last = -1;
  doc.timeline.forEach((f, i) => {
    if (!group.steps.includes(f.id)) return;
    if (first < 0) first = i;
    last = i;
  });
  return first < 0 ? null : { first, last };
}

/** The key two names are compared by: Unicode-normalised, trimmed, case-insensitive (the same as the names of steps, model/timeline-edit.ts). */
export const groupNameKey = (name: string): string => name.normalize("NFC").trim().toLowerCase();

/**
 * What is wrong with the groups of a document (empty = fine), for a document that matches the schema: a member that is no step, a step in two
 * groups, members that do not stand next to each other in timeline order, a group without a step, a name that is empty, too long, holds a control
 * character or is the name of another group. (A group may share a name with a step: step names are made by the steps themselves, and a collision
 * there must not make a document unsavable. The editors refuse it when a name is typed.)
 */
export function stepGroupProblems(doc: GroupDoc): string[] {
  const groups = groupsOf(doc);
  const out: string[] = [];
  const position = new Map(doc.timeline.map((f, i) => [f.id, i]));
  const owner = new Map<string, number>();
  const names = new Map<string, number>();
  groups.forEach((g, i) => {
    const path = `document.stepGroups[${i}]`;
    if (g.steps.length === 0) out.push(`${path} has no steps; a group without steps does not exist.`);
    const name = g.name.trim();
    if (name === "") out.push(`${path}.name is empty.`);
    else if (name.length > MAX_GROUP_NAME_CHARS) out.push(`${path}.name has ${name.length} characters; a name has at most ${MAX_GROUP_NAME_CHARS}.`);
    else if (/\p{Cc}/u.test(name)) out.push(`${path}.name has a line break or another control character.`);
    const key = groupNameKey(g.name);
    const same = names.get(key);
    if (same !== undefined) out.push(`${path}.name "${g.name}" is the name of document.stepGroups[${same}] too; group names are unique.`);
    else names.set(key, i);
    let previous = -1;
    g.steps.forEach((id, k) => {
      const at = position.get(id);
      if (at === undefined) {
        out.push(`${path}.steps[${k}] names "${id}", which is no step of the timeline.`);
        return;
      }
      const taken = owner.get(id);
      if (taken !== undefined) out.push(`${path}.steps[${k}] ("${id}") is in document.stepGroups[${taken}] already; a step is in at most one group.`);
      else owner.set(id, i);
      if (previous >= 0 && at !== previous + 1) out.push(`${path}.steps[${k}] ("${id}") does not stand directly after the step before it in the timeline; the steps of a group are neighbours, in timeline order.`);
      previous = at;
    });
  });
  return out;
}

/**
 * The groups of the document made consistent with its timeline, or the same document when they already are:
 * - a member that is no step (deleted) leaves its group, and a group left without a step goes;
 * - a step that stands between the members of a group (a step added at a rollback marker inside the group) joins it, so the group stays one run;
 * - a step claimed by an earlier group is not in a later one, and a group is cut to its first run when another group's step lies in between
 *   (cannot happen through the editors; it keeps the check from refusing a document that only the editing code path made odd).
 * The members are put in timeline order. Order of the groups and their ids and names stay.
 */
export function settleStepGroups<D extends GroupDoc>(doc: D): D {
  const groups = groupsOf(doc);
  if (groups.length === 0) return doc;
  const position = new Map(doc.timeline.map((f, i) => [f.id, i]));
  const claimed = new Set<string>();
  const next: TimelineGroup[] = [];
  let changed = false;
  for (const g of groups) {
    const known = g.steps.filter((id) => position.has(id) && !claimed.has(id)).sort((a, b) => position.get(a)! - position.get(b)!);
    if (known.length === 0) {
      changed = true;
      continue;
    }
    // The run from the first member to the last, cut where another group already holds a step.
    const from = position.get(known[0]!)!;
    const to = position.get(known[known.length - 1]!)!;
    const run: string[] = [];
    for (let i = from; i <= to; i++) {
      const id = doc.timeline[i]!.id;
      if (claimed.has(id)) break;
      run.push(id);
    }
    for (const id of run) claimed.add(id);
    const same = run.length === g.steps.length && run.every((id, i) => id === g.steps[i]);
    if (same) next.push(g);
    else {
      changed = true;
      next.push({ ...g, steps: run });
    }
  }
  if (!changed) return doc;
  const out = { ...doc };
  if (next.length === 0) delete (out as { stepGroups?: unknown }).stepGroups;
  else (out as { stepGroups?: TimelineGroup[] }).stepGroups = next;
  return out;
}
