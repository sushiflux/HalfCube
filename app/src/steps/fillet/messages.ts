// The words of what the fillet dialog says besides its hint: a failure of the preview or of OK (a headline that says what failed and why, the error
// code, the technical lines for the copy button), why OK is off, what a click in the view did not do, and the room the message line keeps. Pure: text
// in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import type { MessageKey } from "../../i18n/types.ts";
import { problemText, quantityErrorText } from "../../model/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import { failureReserveOf, type FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { namedTexts, quantityReserve } from "../common/message-reserve.ts";
import type { CommandFailure, EdgePick } from "./command.ts";
import type { InvalidReason } from "./editor.ts";
import { pointOfKey, type FieldError, type FieldKey } from "./form.ts";
import { MAX_DIALOG_POINTS, type RadiusMode } from "./spec.ts";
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
      return {
        headline: t(rejected ? "steps.fillet.commitFailedTitle" : "steps.fillet.previewFailedTitle"),
        // The problem texts name the set (its position in the dialog) themselves.
        reason: headline(t, problem, doc, decimalComma),
        code: `HC-FILLET-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.fillet.commitFailedLead" : "steps.fillet.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.fillet.engineTitle"),
        code: "HC-FILLET-ENGINE",
        details: [
          { kind: "text", text: t("steps.fillet.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.fillet.invalidTitle"), code: "HC-FILLET-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** The room under the dialog for the folded notice of a failure: each headline the kind can show with the code that goes with it. */
export function failureReserve(t: Translate): { headline: string; code: string }[] {
  return failureReserveOf("HC-FILLET", {
    problem: [t("steps.fillet.previewFailedTitle"), t("steps.fillet.commitFailedTitle")],
    engine: t("steps.fillet.engineTitle"),
    invalid: t("steps.fillet.invalidTitle"),
  });
}

/** The name of a field of a set as its message says it: "Radius", "Radius an den Enden", "Anfang", "Ende", "Lage von Punkt 2", "Radius von Punkt 2". */
export function fieldName(t: Translate, key: FieldKey, mode: RadiusMode): string {
  if (key === "radius") return t(mode === "points" ? "steps.fillet.radiusEnds" : mode === "linear" ? "steps.fillet.columnStart" : "steps.fillet.radius");
  if (key === "end") return t("steps.fillet.columnEnd");
  const point = pointOfKey(key);
  if (!point) return key;
  return t(point.part === "at" ? "steps.fillet.atName" : "steps.fillet.pointRadiusName", { n: point.k + 1 });
}

/** The smallest radius as the messages write it. */
const minText = (decimalComma: boolean): string => (decimalComma ? "0,001 mm" : "0.001 mm");

/** The parse failures of a place that mean "this is no percentage" (the field takes a plain number, no unit). */
const PLACE_NOT_A_NUMBER: readonly string[] = ["empty", "notANumber", "unknownUnit", "wrongUnit"];

/** What a field that does not read says (without the set): the engine's limits in words, a number that is none, a formula that fails. */
export function fieldErrorText(t: Translate, error: FieldError, name: string, place: boolean, decimalComma: boolean): string {
  switch (error.kind) {
    case "tooSmall":
      return t("steps.fillet.errorTooSmall", { name, min: minText(decimalComma) });
    case "atRange":
      return t("steps.fillet.errorAtRange", { name });
    case "atOrder":
      return t("steps.fillet.errorAtOrder", { name });
    case "parse":
      // A place is a plain percentage: what is no number says so in its own words (a formula error keeps the formula's words).
      if (place && PLACE_NOT_A_NUMBER.includes(error.parse.error)) return t("steps.fillet.errorAtNumber", { name });
      if (!place && (error.parse.error === "notPositive" || error.parse.error === "zero")) return t("steps.fillet.errorPositive", { name });
      return quantityErrorText(t, error.parse, "length", decimalComma);
  }
}

/** The first field of the sets that does not read, as the message line says it; the set comes first when there are several. */
export function firstFieldError(t: Translate, sets: readonly { mode: RadiusMode; errors: Partial<Record<FieldKey, FieldError>> }[], decimalComma: boolean): string | null {
  const many = sets.length > 1;
  for (const [i, set] of sets.entries()) {
    for (const [key, error] of Object.entries(set.errors) as [FieldKey, FieldError][]) {
      const text = fieldErrorText(t, error, fieldName(t, key, set.mode), pointOfKey(key)?.part === "at", decimalComma);
      return many ? t("steps.fillet.errorInSet", { set: i + 1, text }) : text;
    }
  }
  return null;
}

/** The hint of the dialog for the mode of the active set. */
export const hintKey = (mode: RadiusMode): MessageKey =>
  mode === "linear" ? "steps.fillet.hintLinear" : mode === "points" ? "steps.fillet.hintPoints" : "steps.fillet.hintConstant";

/** What the status line says about a click in the view that changed nothing; null for a click that did something. */
export function pickRefusalKey(pick: EdgePick): MessageKey | null {
  switch (pick) {
    case "added":
    case "removed":
    case "closed":
      return null;
    case "otherBody":
      return "steps.fillet.otherBody";
    case "madeByStep":
      return "steps.fillet.madeByStep";
    case "corner":
      return "steps.fillet.corner";
    case "notReady":
      return "steps.fillet.notReady";
    case "notEdge":
      return "steps.fillet.notEdge";
  }
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate, decimalComma: boolean): string[] {
  const last = MAX_DIALOG_POINTS;
  const names = [
    t("steps.fillet.radius"),
    t("steps.fillet.radiusEnds"),
    t("steps.fillet.columnStart"),
    t("steps.fillet.columnEnd"),
    t("steps.fillet.atName", { n: last }),
    t("steps.fillet.pointRadiusName", { n: last }),
  ];
  const inSet = (key: MessageKey, extra: Readonly<Record<string, string | number>> = {}) => namedTexts(t, key, names, extra).map((text) => t("steps.fillet.errorInSet", { set: 12, text }));
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    ...endedBodyReserve(t),
    t("steps.fillet.edgesLost"),
    t("steps.fillet.edgesAmbiguous"),
    t("steps.fillet.edgesUnsuitable"),
    t("steps.fillet.hintConstant"),
    t("steps.fillet.hintLinear"),
    t("steps.fillet.hintPoints"),
    ...inSet("steps.fillet.errorPositive"),
    ...inSet("steps.fillet.errorTooSmall", { min: minText(decimalComma) }),
    ...inSet("steps.fillet.errorAtRange"),
    ...inSet("steps.fillet.errorAtOrder"),
    ...inSet("steps.fillet.errorAtNumber"),
    t("steps.fillet.invalidNoEdges"),
    t("steps.fillet.invalidEmptySet", { set: 12 }),
    // One set says the text as it is, several sets name the set first (firstFieldError).
    ...quantityReserve(t, ["length"], decimalComma),
    ...quantityReserve(t, ["length"], decimalComma).map((text) => t("steps.fillet.errorInSet", { set: 12, text })),
  ];
}

/** Why OK is off, as the dialog says it; null when nothing is wrong. Nothing chosen yet is what the pick field says; it is no warning. */
export function invalidWords(t: Translate, reason: InvalidReason | null): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noEdges":
      return t("steps.fillet.invalidNoEdges");
    case "emptySet":
      return t("steps.fillet.invalidEmptySet", { set: reason.set });
    case "document":
      return reason.text;
  }
}
