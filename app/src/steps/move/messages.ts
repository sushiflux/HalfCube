// The words of what the move and the align dialog say besides their hints: a failure of the preview or of OK (a headline that says what failed and why,
// the error code, the technical lines for the copy button), what the engine's problems mean for the geometry fields (lost, ambiguous, unsuitable), why OK
// is off, and the room the message line keeps. Pure: text in, text out. The two dialogs share these functions; their texts have the same keys under
// steps.move.* and steps.align.*.
import type { Problem } from "../../engine/generated/protocol.ts";
import type { GeomRef, HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { problemText } from "../../model/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import { failureReserveOf, type FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { bodyNameOf, stepNameOf } from "../common/geom-words.ts";
import { inUseText, quantityReserve, SAMPLE_BODY, SAMPLE_STEPS } from "../common/message-reserve.ts";
import { endedBodyReserve } from "../common/ended-body.ts";
import { namesObjectSteps, namesReferenceSteps } from "../common/reference-problem.ts";
import type { CommandFailure } from "./command-base.ts";
import type { InvalidReason } from "./editor.ts";

/** Which of the two dialogs speaks (the key prefix and the code prefix). */
export type MotionKindName = "move" | "align";

/** The geometry fields of the two dialogs: the axis of a turn, the two points of a move or the two references of an align. */
export type GeomField = "axis" | "from" | "to";

/** What an engine problem says about the bodies and the geometry fields of a step, for the fields to show. */
export interface MotionProblems {
  /** A chosen body stands on a step that failed: the objects field says so and offers to choose again. */
  objectsLost: boolean;
  /** Fields whose stored reference is gone or cannot be told from its pieces. */
  lost: Partial<Record<GeomField, "lost" | "ambiguous">>;
  /** The field whose reference is there but does not fit (said once in the message line). */
  unsuitable: GeomField | null;
}

const NONE: MotionProblems = { objectsLost: false, lost: {}, unsuitable: null };

/** Whether the field the problem names (`transform.axis`, `from`, ...) is this one. */
const namedField = (named: string | undefined, field: GeomField): boolean => named === undefined || named === field || named.endsWith(`.${field}`);

/**
 * What a failed preview or OK says about the chosen objects and references. The dialogs read the problem's code and the field it names, never the
 * English message (the reasons for "unsuitable" live only there).
 */
export function motionProblemsOf(problem: Problem | null, objects: readonly string[], geoms: Readonly<Partial<Record<GeomField, GeomRef | null>>>, doc: Pick<HalfCubeDocument, "components">): MotionProblems {
  if (problem === null) return NONE;
  const chosen = (Object.keys(geoms) as GeomField[]).filter((f) => geoms[f]);
  if (namesObjectSteps(problem, objects, doc)) return { ...NONE, objectsLost: true };
  const lost: MotionProblems["lost"] = {};
  if (problem.code === "reference_lost" || problem.code === "reference_ambiguous") {
    const how = problem.code === "reference_lost" ? "lost" : "ambiguous";
    for (const f of chosen) if (namedField(problem.reference?.field, f)) lost[f] = how;
    return { ...NONE, lost };
  }
  // An earlier step ended the body a reference stands on (body_ended): the engine names the body, not the field, so the fields on it are lost.
  if (problem.code === "upstream_failed" || problem.code === "body_ended") {
    for (const f of chosen) if (namesReferenceSteps(problem, [geoms[f]], doc)) lost[f] = "lost";
    return { ...NONE, lost };
  }
  if (problem.code === "reference_unsuitable" || problem.code === "face_not_planar") {
    const named = problem.reference?.field;
    const field = chosen.find((f) => named !== undefined && namedField(named, f)) ?? chosen[0] ?? null;
    return { ...NONE, unsuitable: field };
  }
  return NONE;
}

function headline(t: Translate, problem: Problem, doc: HalfCubeDocument, decimalComma: boolean): string {
  try {
    return problemText(t, problem, (id) => describeDocumentId(t, doc, id, decimalComma), { settings: doc.settings, decimalComma });
  } catch {
    // A code this version does not know: the engine's own text is better than nothing.
    return problem.message;
  }
}

export function failureText(t: Translate, kind: MotionKindName, failure: CommandFailure, doc: HalfCubeDocument, decimalComma: boolean): FeatureFailure {
  const code = `HC-${kind.toUpperCase()}`;
  switch (failure.kind) {
    case "preview":
    case "rejected": {
      const rejected = failure.kind === "rejected";
      const { problem } = failure;
      return {
        headline: t(rejected ? `steps.${kind}.commitFailedTitle` : `steps.${kind}.previewFailedTitle`),
        reason: headline(t, problem, doc, decimalComma),
        code: `${code}-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? `steps.${kind}.commitFailedLead` : `steps.${kind}.previewFailedLead`) },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t(`steps.${kind}.engineTitle`),
        code: `${code}-ENGINE`,
        details: [
          { kind: "text", text: t(`steps.${kind}.engineText`) },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t(`steps.${kind}.invalidTitle`), code: `${code}-INVALID`, details: [{ kind: "code", text: failure.message }] };
  }
}

/**
 * The notice while OK is off because the document check refuses the values for a reason the dialog has no own words for (InvalidReason "document"):
 * the message line says it in the dialog's language (invalidWords), the check's own sentences (English, with paths of the document) go only into the
 * copied text. Null for every other reason.
 */
export function invalidFailure(t: Translate, kind: MotionKindName, reason: InvalidReason | null): FeatureFailure | null {
  if (reason?.kind !== "document") return null;
  return { headline: t(`steps.${kind}.invalidTitle`), code: `HC-${kind.toUpperCase()}-INVALID`, details: [{ kind: "code", text: reason.text, copyOnly: true }] };
}

/** The room under the dialog for the folded notice of a failure: each headline the dialog can show with the code that goes with it. */
export function failureReserve(t: Translate, kind: MotionKindName): { headline: string; code: string }[] {
  return failureReserveOf(`HC-${kind.toUpperCase()}`, {
    problem: [t(`steps.${kind}.previewFailedTitle`), t(`steps.${kind}.commitFailedTitle`)],
    engine: t(`steps.${kind}.engineTitle`),
    invalid: t(`steps.${kind}.invalidTitle`),
  });
}

/** Whether the reason is only "nothing chosen yet": the pick fields say that themselves, it is no warning to scold about. */
export const isNotChosenYet = (reason: InvalidReason | null): boolean =>
  reason !== null && (reason.kind === "noObject" || reason.kind === "noAxis" || reason.kind === "noFrom" || reason.kind === "noTo");

/** Why OK is off, as the dialog says it; null when nothing is wrong. */
export function invalidWords(t: Translate, kind: MotionKindName, reason: InvalidReason | null, doc: Pick<HalfCubeDocument, "timeline" | "components">): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case "noObject":
      return t(`steps.${kind}.invalidNoObject`);
    case "noAxis":
      return t("steps.move.invalidNoAxis");
    case "noFrom":
      return t(`steps.${kind}.invalidNoFrom`);
    case "noTo":
      return t(`steps.${kind}.invalidNoTo`);
    case "bodyInUse":
      return t(`steps.${kind}.invalidInUse`, { body: bodyNameOf(t, doc, reason.body), steps: reason.steps.map((id) => stepNameOf(t, doc, id)).join(", ") });
    case "document":
      return t(`steps.${kind}.invalidDocument`);
  }
}

/**
 * Every text the message line of a move or align dialog can show, for the room under the fields (FeatureDialog `messageReserve`): the hints of every
 * kind of motion, the lost references, why OK is off, the refusal of a field, and what a number or formula field says about a text it cannot read.
 */
export function messageReserve(t: Translate, kind: MotionKindName, decimalComma: boolean): string[] {
  const names = { body: SAMPLE_BODY, step: SAMPLE_STEPS };
  if (kind === "align") {
    return [
      t("steps.align.hintNone"),
      t("steps.align.hintPlane"),
      t("steps.align.hintAxis"),
      t("steps.align.hintPoint"),
      t("steps.align.objectsLost", names),
      ...endedBodyReserve(t),
      t("steps.align.fromLost"),
      t("steps.align.toLost"),
      t("steps.align.fromAmbiguous"),
      t("steps.align.toAmbiguous"),
      t("steps.align.unsuitablePlane"),
      t("steps.align.unsuitableAxis"),
      t("steps.align.unsuitablePoint"),
      t("steps.align.invalidNoObject"),
      t("steps.align.invalidNoFrom"),
      t("steps.align.invalidNoTo"),
      t("steps.align.invalidDocument"),
      inUseText(t, "steps.align.invalidInUse"),
    ];
  }
  return [
    t("steps.move.hintTranslate"),
    t("steps.move.hintRotate"),
    t("steps.move.hintPointToPoint"),
    t("steps.move.hintFree"),
    t("steps.move.objectsLost", names),
    ...endedBodyReserve(t),
    t("steps.move.axisLost"),
    t("steps.move.fromLost"),
    t("steps.move.toLost"),
    t("steps.move.axisAmbiguous"),
    t("steps.move.fromAmbiguous"),
    t("steps.move.toAmbiguous"),
    t("steps.move.unsuitableAxis"),
    t("steps.move.unsuitablePoint"),
    t("steps.move.invalidNoObject"),
    t("steps.move.invalidNoAxis"),
    t("steps.move.invalidNoFrom"),
    t("steps.move.invalidNoTo"),
    t("steps.move.invalidDocument"),
    t("steps.move.errorZeroVector"),
    inUseText(t, "steps.move.invalidInUse"),
    ...quantityReserve(t, ["length", "angle"], decimalComma),
  ];
}
