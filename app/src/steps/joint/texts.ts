// The words for why a connection cannot be made or no longer holds, used by the tool's window and by the folder of connections. Pure.
import type { LostReason } from "../../assembly/joint-frames.ts";
import type { Translate } from "../../i18n/core.ts";
import type { MessageKey } from "../../i18n/types.ts";
import type { JointRefusal } from "../../model/joint-edit.ts";
import { MAX_NAME_LENGTH, type NameError } from "../../model/timeline-edit.ts";
import type { JointNote } from "./session.ts";

const LOST_KEY: Readonly<Record<LostReason, MessageKey>> = {
  missing: "steps.joint.lostMissing",
  ambiguous: "steps.joint.lostAmbiguous",
  otherSpace: "steps.joint.lostOtherSpace",
  unsuitable: "steps.joint.lostUnsuitable",
  path: "steps.joint.lostPath",
};

const NOTE_KEY: Readonly<Record<JointNote, MessageKey>> = {
  outside: "steps.joint.pickOutside",
  unsuitable: "steps.joint.pickUnsuitable",
  samePart: "steps.joint.pickSamePart",
  bothFixed: "steps.joint.pickBothFixed",
};

/** Why the last click was not taken. */
export const noteText = (t: Translate, note: JointNote): string => t(NOTE_KEY[note]);

/** The words of a lost reference; `point` names the point ("Tür · Fläche"). */
export const lostText = (t: Translate, why: LostReason, point: string): string => t(LOST_KEY[why], { point });

/** The words of a name the folder refuses. */
export function nameErrorWords(t: Translate, error: NameError, name: string): string {
  switch (error) {
    case "empty":
      return t("steps.component.nameEmpty");
    case "duplicate":
      return t("steps.component.nameDuplicate");
    case "control":
      return t("steps.component.nameControl");
    case "tooLong":
      return t("steps.component.nameTooLong", { current: name.trim().length, max: MAX_NAME_LENGTH });
  }
}

/** Why a connection was refused; `pointOf` names the point of a side for a lost reference. */
export function refusalText(t: Translate, refusal: JointRefusal, pointOf: (side: "a" | "b") => string): string {
  switch (refusal.reason) {
    case "not_found":
      return t(refusal.kind === "joint" ? "steps.joint.refusedGone" : "steps.joint.refusedComponent");
    case "name":
      return t("steps.joint.refusedName", { name: refusal.name, reason: nameErrorWords(t, refusal.error, refusal.name) });
    case "lost":
      return lostText(t, refusal.why, pointOf(refusal.side));
    case "invalid":
      return t("steps.joint.refusedInvalid");
    case "changed":
      return t("steps.joint.refusedChanged");
  }
}
