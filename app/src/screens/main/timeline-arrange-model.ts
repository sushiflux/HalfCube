// The words of moving and grouping steps in the timeline, as pure functions of the document (the translation is given): the sentence of a refused move
// or group, what releasing a dragged step would do, and what the status line says after it. The hook that runs them is use-timeline-arrange.ts.
import { groupsOf } from "../../document/step-groups.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { planMove, type MoveRefusal } from "../../model/timeline-edit.ts";
import { canGroup, type GroupRefusal } from "../../model/timeline-groups.ts";
import type { MoveCheck } from "./step-edit-props.ts";

/** The name of a step, or of a group when the id is one, or the id itself. */
const nameOf = (doc: HalfCubeDocument, id: string): string => doc.timeline.find((f) => f.id === id)?.name ?? groupsOf(doc).find((g) => g.id === id)?.name ?? id;

/** The whole sentence of a refused move (steps.timeline.move*). The names are the ones the timeline shows. */
export function moveRefusalText(t: Translate, doc: HalfCubeDocument, refusal: MoveRefusal): string {
  switch (refusal.reason) {
    case "not_found":
      return t("steps.timeline.moveNotAdjacent");
    case "not_adjacent":
      return t("steps.timeline.moveNotAdjacent");
    case "marker_not_at_end":
      return t("steps.timeline.moveMarker");
    case "needs_step":
      return t("steps.timeline.moveNeedsStep", { name: nameOf(doc, refusal.id), blocker: nameOf(doc, refusal.blocker) });
    case "needed_by":
      return t("steps.timeline.moveNeededBy", { name: nameOf(doc, refusal.id), blocker: nameOf(doc, refusal.blocker) });
    case "leaves_group":
      return t("steps.timeline.moveLeavesGroup", { name: nameOf(doc, refusal.id), group: nameOf(doc, refusal.group) });
    case "enters_group":
      return t("steps.timeline.moveEntersGroup", { name: nameOf(doc, refusal.id), group: nameOf(doc, refusal.group) });
  }
}

/** The step that is in the way of a refused move (it blinks once on a refused drop), or null. */
export const blockerOf = (refusal: MoveRefusal): string | null => (refusal.reason === "needs_step" || refusal.reason === "needed_by" ? refusal.blocker : null);

/** What putting the block in front of `before` would do (null: at the end): allowed, the same place, or refused with the sentence. */
export function checkMove(t: Translate, doc: HalfCubeDocument, ids: readonly string[], before: string | null): MoveCheck {
  const plan = planMove(doc, ids, before);
  if (plan.ok) return { ok: true, same: !plan.changed };
  return { ok: false, text: moveRefusalText(t, doc, plan.refusal), blocker: blockerOf(plan.refusal) };
}

/** What the status line says while a block is dragged over a gap: where releasing puts it, that it stays, or why it cannot go there. `label` names the block. */
export function dropText(t: Translate, doc: HalfCubeDocument, ids: readonly string[], before: string | null, label: string): string {
  const check = checkMove(t, doc, ids, before);
  if (!check.ok) return check.text;
  if (check.same) return t("steps.timeline.moveStays", { name: label });
  const rest = doc.timeline.filter((f) => !ids.includes(f.id));
  const at = before === null ? rest.length : rest.findIndex((f) => f.id === before);
  const prev = rest[at - 1];
  const next = rest[at];
  if (prev && next) return t("steps.timeline.moveDropBetween", { name: label, before: prev.name, after: next.name });
  return t(prev ? "steps.timeline.moveDropEnd" : "steps.timeline.moveDropStart", { name: label });
}

/** The sentence of a refused group. */
export function groupRefusalText(t: Translate, doc: HalfCubeDocument, refusal: GroupRefusal): string {
  switch (refusal.reason) {
    case "too_few":
    case "not_found":
      return t("steps.timeline.groupFew");
    case "not_adjacent":
      return t("steps.timeline.groupApart", { left: nameOf(doc, refusal.left), right: nameOf(doc, refusal.right), between: nameOf(doc, refusal.between) });
    case "in_group":
      return t("steps.timeline.groupIn", { name: nameOf(doc, refusal.id), group: nameOf(doc, refusal.group) });
    case "name":
      return t("steps.timeline.renameDuplicate");
  }
}

/** Why the steps cannot be made a group now, in words, or null when they can (the menu entry's reason and the answer of Ctrl + G). */
export function groupWhy(t: Translate, doc: HalfCubeDocument, ids: readonly string[]): string | null {
  const check = canGroup(doc, ids);
  return check.ok ? null : groupRefusalText(t, doc, check.refusal);
}
