// The words of what the combine dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the error
// code, the technical lines for the copy button), the sentences of the engine's problems for a combine in the dialog's own words (the core texts of
// join_disjoint and join_adds_nothing speak of an extruded part), and why OK is off. Pure: text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import { problemText } from "../../model/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import { failureReserveOf, type FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { SAMPLE_BODY, SAMPLE_STEPS, inUseText } from "../common/message-reserve.ts";
import { bodyNameOf, stepNameOf } from "../common/geom-words.ts";
import { endedBodyOf } from "../common/reference-problem.ts";
import type { CommandFailure } from "./command.ts";
import type { InvalidReason } from "./editor.ts";

/** The problems of the engine that a combine says in its own words, by code. The rest is said by the core texts of the problem. */
const OWN_REASON = {
  join_disjoint: "steps.combine.reasonJoinDisjoint",
  join_adds_nothing: "steps.combine.reasonJoinAddsNothing",
  cut_misses: "steps.combine.reasonCutMisses",
  intersect_empty: "steps.combine.reasonIntersectEmpty",
} as const;

export { endedBodyOf };

/** What a problem of the engine says, for the notice of a failed preview or OK. */
export function reasonOf(t: Translate, problem: Problem, doc: HalfCubeDocument, decimalComma: boolean): string {
  try {
    const ended = endedBodyOf(problem);
    if (ended) return t("steps.combine.reasonBodyEnded", { body: bodyNameOf(t, doc, ended.body), step: stepNameOf(t, doc, ended.step) });
    if (problem.code in OWN_REASON) {
      const key = OWN_REASON[problem.code as keyof typeof OWN_REASON];
      return t(key, { refs: (problem.refs ?? []).map((id) => bodyNameOf(t, doc, id)).join(", ") });
    }
    return problemText(t, problem, (id) => describeDocumentId(t, doc, id, decimalComma), { settings: doc.settings, decimalComma });
  } catch {
    // A code this version does not know: the engine's own text is better than nothing.
    return problem.message;
  }
}

export function failureText(t: Translate, failure: CommandFailure, doc: HalfCubeDocument, decimalComma: boolean): FeatureFailure {
  switch (failure.kind) {
    case "preview":
    case "rejected": {
      const rejected = failure.kind === "rejected";
      const { problem } = failure;
      return {
        headline: t(rejected ? "steps.combine.commitFailedTitle" : "steps.combine.previewFailedTitle"),
        reason: reasonOf(t, problem, doc, decimalComma),
        code: `HC-COMBINE-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.combine.commitFailedLead" : "steps.combine.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.combine.engineTitle"),
        code: "HC-COMBINE-ENGINE",
        details: [
          { kind: "text", text: t("steps.combine.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.combine.invalidTitle"), code: "HC-COMBINE-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** The room under the folded failure notice: every headline the dialog can show, with the code that goes with it. */
export function failureReserve(t: Translate): { headline: string; code: string }[] {
  return failureReserveOf("HC-COMBINE", {
    problem: [t("steps.combine.previewFailedTitle"), t("steps.combine.commitFailedTitle")],
    engine: t("steps.combine.engineTitle"),
    invalid: t("steps.combine.invalidTitle"),
  });
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate): string[] {
  const names = { body: SAMPLE_BODY, step: SAMPLE_STEPS };
  return [
    t("steps.combine.joinTip"),
    t("steps.combine.cutTip"),
    t("steps.combine.intersectTip"),
    // The sentences of a lost pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    t("steps.combine.targetEnded", names),
    t("steps.combine.toolsEnded", names),
    t("steps.combine.targetUpstream", names),
    t("steps.combine.toolsUpstream", names),
    t("steps.combine.invalidTargetIsTool", names),
    inUseText(t, "steps.combine.invalidInUse"),
  ];
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. Nothing chosen yet is what the pick fields say; it is no warning. */
export function invalidWords(t: Translate, reason: InvalidReason | null, doc: Pick<HalfCubeDocument, "timeline" | "components">): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noTarget":
      return t("steps.combine.invalidNoTarget");
    case "noTools":
      return t("steps.combine.invalidNoTools");
    case "targetIsTool":
      return t("steps.combine.invalidTargetIsTool", { body: bodyNameOf(t, doc, reason.body) });
    case "toolInUse": {
      const steps = reason.steps.map((id) => stepNameOf(t, doc, id)).join(", ");
      return t("steps.combine.invalidInUse", { body: bodyNameOf(t, doc, reason.body), steps });
    }
    case "document":
      return reason.text;
  }
}

/** Nothing chosen yet: the pick fields say it, so the message line stays with its hint. */
export const isNotChosenYet = (reason: InvalidReason | null): boolean => reason?.kind === "noTarget" || reason?.kind === "noTools";
