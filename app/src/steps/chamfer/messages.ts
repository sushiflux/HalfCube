// The words of what the chamfer dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the error
// code, the technical lines for the copy button), why OK is off, and the room the message line keeps. Pure: text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText, quantityErrorText } from "../../model/index.ts";
import type { FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { failureReserveOf } from "../../ui/feature-dialog/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import { namedTexts, quantityReserve } from "../common/message-reserve.ts";
import type { CommandFailure } from "./command.ts";
import type { InvalidReason } from "./editor.ts";
import type { FieldError, SetForm } from "./form.ts";
import { endedBodyReserve } from "../common/ended-body.ts";

function headline(t: Translate, problem: Parameters<typeof problemText>[1], doc: HalfCubeDocument, decimalComma: boolean): string {
  try {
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
      // The engine names the set whose chamfer failed (its position, 1-based): the dialog says it too.
      const set = problem.code === "chamfer_failed" ? problem.values?.["set"] : undefined;
      const reason = headline(t, problem, doc, decimalComma);
      return {
        headline: t(rejected ? "steps.chamfer.commitFailedTitle" : "steps.chamfer.previewFailedTitle"),
        reason: set !== undefined ? `${reason} ${t("steps.chamfer.failedInSet", { set: Math.round(set) })}` : reason,
        code: `HC-CHAMFER-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.chamfer.commitFailedLead" : "steps.chamfer.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.chamfer.engineTitle"),
        code: "HC-CHAMFER-ENGINE",
        details: [
          { kind: "text", text: t("steps.chamfer.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.chamfer.invalidTitle"), code: "HC-CHAMFER-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** The room under the dialog for the folded notice of a failure: each headline the kind can show with the code that goes with it. */
export function failureReserve(t: Translate): { headline: string; code: string }[] {
  return failureReserveOf("HC-CHAMFER", {
    problem: [t("steps.chamfer.previewFailedTitle"), t("steps.chamfer.commitFailedTitle")],
    engine: t("steps.chamfer.engineTitle"),
    invalid: t("steps.chamfer.invalidTitle"),
  });
}

/** The name of a field of a set as the dialog's row shows it: "Abstand", "Abstand 1" and "Abstand 2" (the first distance of a two-distance set), "Winkel". */
export function fieldName(t: Translate, field: keyof SetForm, twoDistances: boolean): string {
  if (field === "angle") return t("steps.chamfer.angle");
  if (field === "distance2") return t("steps.chamfer.distance2");
  return t(twoDistances ? "steps.chamfer.distance1" : "steps.chamfer.distance");
}

/** What a field that does not read says (without the set): the engine's limits in words, a number that is none, a formula that fails. */
export function fieldErrorText(t: Translate, error: FieldError, name: string, kind: "length" | "angle", decimalComma: boolean): string {
  switch (error.kind) {
    case "tooShort":
      return t("steps.chamfer.errorTooShort", { name, min: decimalComma ? "0,001 mm" : "0.001 mm" });
    case "angleRange":
      return t("steps.chamfer.errorAngleRange", { name });
    case "parse":
      if (error.parse.error === "notPositive" || error.parse.error === "zero") return kind === "angle" ? t("steps.chamfer.errorAngleRange", { name }) : t("steps.chamfer.errorPositive", { name });
      return quantityErrorText(t, error.parse, kind, decimalComma);
  }
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate, decimalComma: boolean): string[] {
  const names = [t("steps.chamfer.distance"), t("steps.chamfer.distance1"), t("steps.chamfer.distance2"), t("steps.chamfer.angle")];
  const min = decimalComma ? "0,001 mm" : "0.001 mm";
  // What a number that does not read says: alone (one set) and with the set it sits in (several sets, errorInSet).
  const numbers = [
    ...namedTexts(t, "steps.chamfer.errorPositive", names),
    ...namedTexts(t, "steps.chamfer.errorTooShort", names, { min }),
    ...namedTexts(t, "steps.chamfer.errorAngleRange", names),
    ...quantityReserve(t, ["length", "angle"], decimalComma),
  ];
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    ...endedBodyReserve(t),
    t("steps.chamfer.edgesLost"),
    t("steps.chamfer.edgesAmbiguous"),
    t("steps.chamfer.edgesUnsuitable"),
    t("steps.chamfer.hintEqual"),
    t("steps.chamfer.hintTwo"),
    t("steps.chamfer.hintAngle"),
    t("steps.chamfer.invalidNoEdges"),
    t("steps.chamfer.invalidEmptySet", { set: 12 }),
    ...numbers,
    ...numbers.map((text) => t("steps.chamfer.errorInSet", { set: 12, text })),
  ];
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. Nothing chosen yet is what the pick field says; it is no warning. */
export function invalidWords(t: Translate, reason: InvalidReason | null): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noEdges":
      return t("steps.chamfer.invalidNoEdges");
    case "emptySet":
      return t("steps.chamfer.invalidEmptySet", { set: reason.set });
    case "document":
      return reason.text;
  }
}
