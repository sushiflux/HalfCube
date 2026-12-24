// What the menus, the marker and the delete question of the timeline show, as pure functions of the document (no React): which entries a
// step or a body row has and why one is off, where a dragged marker lands, and what the delete question lists. The hook that runs the
// commands is use-timeline-edit.tsx; the components only draw what is decided here.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import type { Translate } from "../../i18n/core.ts";
import type { MessageKey } from "../../i18n/types.ts";
import { markerOf, type DeleteImpact } from "../../model/timeline-edit.ts";
import { linkedPolicy } from "../../commands/linked-policy.ts";
import { lockedPart, type LinkedRefusal } from "../../document/link-lock.ts";

/**
 * What can be done to a step or a body row. "showError" opens the full, copyable message of a step that failed (the tooltip shows the same
 * words but cannot be copied); "repick" is the repair of a step whose stored face or area is not found any more.
 */
export type EditAction = "showError" | "repick" | "rename" | "suppress" | "unsuppress" | "rollBefore" | "rollEnd" | "delete";

/** Why an entry is off: the text key's last part (steps.timeline.menuReason<Reason>). */
export type EditReason = "SketchOpen" | "StepRunning" | "MarkerHere" | "MarkerEnd";

/** What the menu is for: a step of the timeline, or a body (its creating step is the one that is switched off or rolled back). */
export type EditTarget = { kind: "step"; stepId: string } | { kind: "body"; bodyId: string; stepId: string };

/** What keeps the actions that change what is built from running now. */
export interface EditBlock {
  sketchOpen: boolean;
  /** A command with its own dialog is running (the extrusion). */
  commandRunning: boolean;
}

/**
 * Why the actions that change what is built (deleting, switching off, moving the marker) wait now, or null: an open sketch first, then a
 * running step. The menu, the Delete key and the marker (drag and keys) ask this one rule, so none of them starts what the model would refuse.
 */
export function editBlockReason(block: EditBlock): "SketchOpen" | "StepRunning" | null {
  return block.sketchOpen ? "SketchOpen" : block.commandRunning ? "StepRunning" : null;
}

/**
 * Why renaming waits now, or null. Only a running step blocks it: a name is no part of what is built, so an open sketch does not (the menu
 * entry "Umbenennen" stays on then). The menu and the F2 key ask this one rule, so F2 refuses up front exactly where the entry is off.
 */
export function renameBlockReason(block: EditBlock): "StepRunning" | null {
  return block.commandRunning ? "StepRunning" : null;
}

/**
 * What the menu needs to know to offer the repair entry. For a step it is the step itself; for a body row it is the step that failed on that
 * body (the one a double-click on the red row opens), which is not always the step that made the body.
 */
export interface RepairInfo {
  /** The engine's answer for the step that would be repaired. */
  status: Pick<StepStatus, "state" | "problem"> | undefined;
  /** The kind of that step can start choosing its lost input again (the step's UI module says so; this file knows no kind). */
  repickable: boolean;
}

/**
 * The problem codes that say the stored input of a step (a face of a body, an area of a sketch) is not found any more, which the step's dialog
 * repairs with "Neu wählen": the engine's reference_lost and reference_ambiguous (their Problem.reference names the field), the older name
 * face_not_found, profile_not_found for an area the sketch lost, and body_ended for a body an earlier step took out of the result (a remove, a
 * combine that used it up): the step's dialog chooses another body.
 */
const LOST_INPUT_CODES: ReadonlySet<string> = new Set(["reference_lost", "reference_ambiguous", "face_not_found", "profile_not_found", "body_ended"]);

/** Whether the step's answer says its input is lost or ambiguous (and nothing else: a step that only builds on a failed one has no input of its own to choose). */
export function hasLostInput(status: Pick<StepStatus, "state" | "problem"> | undefined): boolean {
  return status?.state === "error" && status.problem !== undefined && LOST_INPUT_CODES.has(status.problem.code);
}

export interface EditEntry {
  action: EditAction;
  /** Why the entry does nothing now (it stays in the menu and is reachable); null: it can be used. */
  reason: EditReason | null;
  /** Set when the entry is off because it would change a part that comes from a file (with or without another reason). */
  linked?: LinkedRefusal;
  /** The entry that removes something is drawn in the destructive colour. */
  destructive: boolean;
  /** A line above it separates the groups of the menu. */
  separatorAbove: boolean;
}

/**
 * Whether a line is drawn above the entry at this place of the menu: above the first entry exactly where the menu has an entry of its own
 * before the editing ones (`separatorFirst`; then the entry's own flag does not count, it only says how that entry is grouped with the one
 * before it, and there is none), above every later entry where it begins a group.
 */
export function lineAboveEntry(index: number, entry: Pick<EditEntry, "separatorAbove">, separatorFirst: boolean): boolean {
  return index === 0 ? separatorFirst : entry.separatorAbove;
}

/**
 * Why an entry would change a part that comes from a file, or null: asked of the same policy the commands ask (commands/linked-policy.ts). The marker may
 * go before or behind such a part, never between its steps, which the policy of the command leaves to the store.
 */
export function linkedBlockOf(doc: HalfCubeDocument, target: EditTarget, action: EditAction): LinkedRefusal | null {
  if (doc.links === undefined) return null;
  const step = target.stepId;
  switch (action) {
    case "rename":
      return target.kind === "body" ? linkedPolicy(doc, "body.rename", { body: target.bodyId }) : linkedPolicy(doc, "timeline.rename", { step });
    case "suppress":
    case "unsuppress":
      return linkedPolicy(doc, "timeline.setSuppressed", { steps: [step] });
    case "repick":
      return lockedPart(doc, step);
    case "delete":
      return linkedPolicy(doc, "timeline.delete", { steps: [step] });
    case "rollBefore": {
      const at = doc.timeline.findIndex((f) => f.id === step);
      const own = lockedPart(doc, step);
      const before = at > 0 ? lockedPart(doc, doc.timeline[at - 1]!.id) : null;
      return own !== null && before !== null && own.component === before.component ? { ...own, what: "marker" } : null;
    }
    case "showError":
    case "rollEnd":
      return null;
  }
}

/**
 * The entries of the menu of a step or a body row. A step has all of them; a body has the rename of the body, the switch of its step and the
 * delete (the marker belongs to the timeline). "Unterdrücken" turns into "Unterdrückung aufheben" for a step that is switched off itself.
 * A step that failed has "Fehler anzeigen" first (for a body row: the step that failed on the body); then, when its input is lost, "Neu wählen" as
 * the repair (only when its kind can do it, see RepairInfo); both stand apart from the rest by a line. Showing an error needs nothing built, so it
 * is never off.
 */
export function editEntries(doc: HalfCubeDocument, target: EditTarget, block: EditBlock, repair?: RepairInfo): EditEntry[] {
  const feature = doc.timeline.find((f) => f.id === target.stepId);
  if (!feature) return [];
  const changes: EditReason | null = editBlockReason(block);
  const marker = markerOf(doc);
  const entry = (action: EditAction, reason: EditReason | null, separatorAbove = false): EditEntry => {
    const linked = linkedBlockOf(doc, target, action);
    return { action, reason, destructive: action === "delete", separatorAbove, ...(linked === null ? {} : { linked }) };
  };
  const out: EditEntry[] = [];
  const failed = repair?.status?.state === "error" && repair.status.problem !== undefined;
  const repairable = repair !== undefined && repair.repickable && hasLostInput(repair.status);
  if (failed) out.push(entry("showError", null));
  if (repairable) out.push(entry("repick", changes));
  out.push(entry("rename", renameBlockReason(block), failed || repairable));
  out.push(entry(feature.suppressed === true ? "unsuppress" : "suppress", changes, true));
  if (target.kind === "step") {
    out.push(entry("rollBefore", changes ?? (marker === target.stepId ? "MarkerHere" : null)));
    out.push(entry("rollEnd", changes ?? (marker === null ? "MarkerEnd" : null)));
  }
  out.push(entry("delete", changes, true));
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// The state of a step as the timeline and the tree show it

/** What a step looks like besides ok, a warning or an error: switched off (itself, or because a step it needs is) or behind the marker. */
export type StepLook = { kind: "suppressed"; own: boolean; origin: string | null } | { kind: "rolledBack" } | null;

/**
 * The look of one step from the engine's answer and the document: "suppressed" with whether the step is switched off itself, and for a step
 * that is only suppressed because of another the id of that other step (the engine names it in the problem); "rolledBack" behind the marker.
 */
export function stepLook(doc: Pick<HalfCubeDocument, "timeline">, status: Pick<StepStatus, "featureId" | "state" | "problem"> | undefined): StepLook {
  if (!status) return null;
  if (status.state === "rolledBack") return { kind: "rolledBack" };
  if (status.state !== "suppressed") return null;
  const own = doc.timeline.find((f) => f.id === status.featureId)?.suppressed === true;
  const origin = status.problem?.code === "upstream_suppressed" ? (status.problem.refs?.[0] ?? null) : null;
  return { kind: "suppressed", own, origin: own ? null : origin };
}

/** Whether a body is made by a step that is not built (suppressed, or behind the marker): the engine has no such body, so the tree does not list it. */
export function bodyIsBuilt(createdByState: StepStatus["state"] | undefined): boolean {
  return createdByState !== "suppressed" && createdByState !== "rolledBack";
}

// ---------------------------------------------------------------------------------------------------------------------
// The marker

/**
 * Where a dragged marker lands: the number of steps whose middle lies left of the pointer, so the marker goes to the gap nearest to it.
 * centres are the horizontal middles of the steps in timeline order (window coordinates). 0 puts the marker before the first step,
 * centres.length at the end.
 */
export function markerIndexAt(pointerX: number, centres: readonly number[]): number {
  let at = 0;
  for (const c of centres) if (pointerX > c) at += 1;
  return at;
}

/** The step the marker stands before for a position (null at the end), for a list of step ids. */
export const markerStepAt = (ids: readonly string[], index: number): string | null => ids[index] ?? null;

/** The position of the marker among the steps of a list (ids.length when it stands at the end or names no step of the list). */
export function markerPosition(ids: readonly string[], before: string | null): number {
  const at = before === null ? -1 : ids.indexOf(before);
  return at < 0 ? ids.length : at;
}

/** The next position for an arrow key (one step left or right, Home and End), clamped to 0 .. count; null for another key. */
export function markerKey(key: string, position: number, count: number): number | null {
  switch (key) {
    case "ArrowLeft":
    case "ArrowUp":
      return Math.max(0, position - 1);
    case "ArrowRight":
    case "ArrowDown":
      return Math.min(count, position + 1);
    case "Home":
      return 0;
    case "End":
      return count;
    default:
      return null;
  }
}

/** The part of a key event the grouping key reads. */
export interface GroupKeyEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
}

/**
 * Whether a key event is Ctrl + G (the fixed key of grouping): not one that was handled already, not with Shift or Alt, and not one for a field the keys belong to
 * (the rename field of a step: Ctrl + G typed there is the field's, and must neither group nor lose the focus).
 */
export function isGroupKey(event: GroupKeyEvent, keysBelongToTarget: boolean): boolean {
  if (keysBelongToTarget || event.defaultPrevented) return false;
  return (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "g";
}

// ---------------------------------------------------------------------------------------------------------------------
// The delete question

/** What the delete question lists, by the names the user knows (never ids). */
export interface DeleteSummary {
  /** The steps that were asked for. */
  requested: string[];
  /** The steps that go with them. */
  dependents: string[];
  removedBodies: string[];
  changedBodies: string[];
  /** Analysis entries that go or are adjusted. */
  analyses: string[];
}

/** The texts that name how many steps build on a step (status line after switching off, title and status line of the delete question). */
export type DependentsText = "suppressOn" | "deleteTitle" | "deleteTitleBody" | "deleteDone";

/**
 * The key of each of those texts by the number of dependent steps: none (no number in the text), exactly one (its own wording, "1 step" and
 * the singular verb, never "1 steps"), several ({count} in the text). "…One" of the step texts already means "no dependents" for the title
 * of the delete question, so the text for exactly one dependent is "…MoreOne".
 */
const DEPENDENTS_KEYS = {
  suppressOn: { none: "steps.timeline.suppressOn", one: "steps.timeline.suppressOnMoreOne", more: "steps.timeline.suppressOnMore" },
  deleteTitle: { none: "steps.timeline.deleteTitleOne", one: "steps.timeline.deleteTitleMoreOne", more: "steps.timeline.deleteTitleMore" },
  deleteTitleBody: { none: "steps.timeline.deleteTitleBody", one: "steps.timeline.deleteTitleBodyMoreOne", more: "steps.timeline.deleteTitleBodyMore" },
  deleteDone: { none: "steps.timeline.deleteDone", one: "steps.timeline.deleteDoneMoreOne", more: "steps.timeline.deleteDoneMore" },
} as const satisfies Record<DependentsText, Record<"none" | "one" | "more", MessageKey>>;

/** One of the texts for a number of dependent steps: the plain text for 0, the singular text for exactly 1, the plural text with {count} above. */
export function dependentsText(t: Translate, text: DependentsText, name: string, count: number): string {
  const keys = DEPENDENTS_KEYS[text];
  if (count <= 0) return t(keys.none, { name });
  return count === 1 ? t(keys.one, { name }) : t(keys.more, { name, count });
}

export function deleteSummary(doc: HalfCubeDocument, impact: DeleteImpact): DeleteSummary {
  const stepName = (id: string) => doc.timeline.find((f) => f.id === id)?.name ?? id;
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;
  const analysisName = (id: string) => (doc.analyses ?? []).find((a) => a.id === id)?.name ?? id;
  return {
    requested: impact.requested.map(stepName),
    dependents: impact.dependents.map(stepName),
    removedBodies: impact.removedBodies.map(bodyName),
    changedBodies: impact.changedBodies.map(bodyName),
    analyses: [...impact.removedAnalyses, ...impact.trimmedAnalyses].map(analysisName),
  };
}
