// The dialog of the coil step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The plane
// (chosen with a click in the view), the centre in the plane's coordinates, the type (which two of revolutions, height and pitch count), the
// numbers of that type, the direction, the shape and size of the wire, and the result ("new body", "join", "cut", "intersect") with the bodies
// it works on. Changing the type moves no row: every type has three rows of numbers and the row of the direction; what a flat spiral does not
// have (the cone angle, the direction) stays in its place, quiet, and says why in its tooltip. The type is a connected vertical list (its words
// are too long for one row), every type visible at once, so the dialog is as wide in every language as it is.
import { useMemo } from "react";
import { useNewStepComponent } from "../common/new-step-component.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { unitLabelOf } from "../../document/display.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { MAX_COIL_ANGLE_DEG, MAX_COIL_REVOLUTIONS } from "../../document/kinds/coil.ts";
import { planeKey } from "../../document/index.ts";
import type { HalfCubeDocument, PlaneRef } from "../../document/types.ts";
import { lengthUnitOf } from "../../document/units.ts";
import type { Translate } from "../../i18n/core.ts";
import type { MessageKey } from "../../i18n/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { bodyNameOf, stepNameOf } from "../common/geom-words.ts";
import { problemText, quantityErrorText } from "../../model/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import { unitName } from "../../screens/main/unit-labels.ts";
import { FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FeatureFailure, type FeatureOperation, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import type { CoilCommand, CoilFailure, CoilState } from "./coil-command.ts";
import type { CoilInvalid } from "./coil-editor.ts";
import { COIL_SECTIONS, COIL_TYPES, fieldsOf, type CoilFieldId, type CoilSection, type CoilType } from "./coil-form.ts";
import { failureReserve, inUseText, namedTexts, quantityReserve } from "../common/message-reserve.ts";
import { endedBodyReserve, endedBodyWords } from "../common/ended-body.ts";
import { bodiesOfRefs, referenceProblemOf } from "../common/reference-problem.ts";
import { useNewComponent } from "../common/use-new-component.ts";

export interface CoilPanelProps {
  command: CoilCommand;
  state: CoilState;
  doc: HalfCubeDocument;
}

const OPERATIONS: readonly FeatureOperation[] = ["newBody", "join", "cut", "intersect"];

const TYPE_KEY: Record<CoilType, MessageKey> = {
  revolutionsHeight: "steps.coil.typeRevolutionsHeight",
  revolutionsPitch: "steps.coil.typeRevolutionsPitch",
  heightPitch: "steps.coil.typeHeightPitch",
  spiral: "steps.coil.typeSpiral",
};

const SECTION_KEY: Record<CoilSection, MessageKey> = {
  circular: "steps.coil.sectionCircular",
  square: "steps.coil.sectionSquare",
  triangleOutside: "steps.coil.sectionTriangleOutside",
  triangleInside: "steps.coil.sectionTriangleInside",
};

/** What the plane field says for the stored plane: an origin plane by its name in the tree, a face by its body. */
function planeText(t: Translate, plane: PlaneRef, doc: HalfCubeDocument): string {
  if (plane.kind === "originPlane") return t(plane.plane === "xy" ? "main.tree.planeXy" : plane.plane === "xz" ? "main.tree.planeXz" : "main.tree.planeYz");
  if (plane.kind === "bodyFace") return t("steps.coil.faceChosen", { body: bodyNameOf(t, doc, plane.face.body) });
  return stepNameOf(t, doc, plane.step);
}

/** The words of a failure of the preview or of OK: a headline that says what failed and why, the code, the technical lines for the copy button. */
export function failureText(t: Translate, failure: CoilFailure, doc: HalfCubeDocument, decimalComma: boolean): FeatureFailure {
  switch (failure.kind) {
    case "preview":
    case "rejected": {
      const rejected = failure.kind === "rejected";
      const { problem } = failure;
      let headline: string;
      if (problem.code === "reference_unsuitable" && problem.reference?.field === "plane.face") {
        // The plane of the coil refused as a reference (a single face of a modelled thread's groove, which exists only as a set): its own words,
        // not the catalogue's, which talks about axes. Every other kind of problem keeps the catalogue text.
        headline = t("steps.coil.planeUnsuitable");
      } else {
        try {
          headline = problemText(t, problem, (id) => describeDocumentId(t, doc, id, decimalComma), { settings: doc.settings, decimalComma });
        } catch {
          // A code this version does not know: the engine's own text is better than nothing.
          headline = problem.message;
        }
      }
      return {
        headline: t(rejected ? "steps.coil.commitFailedTitle" : "steps.coil.previewFailedTitle"),
        reason: headline,
        code: `HC-COIL-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.coil.commitFailedLead" : "steps.coil.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.coil.engineTitle"),
        code: "HC-COIL-ENGINE",
        details: [
          { kind: "text", text: t("steps.coil.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.coil.invalidTitle"), code: "HC-COIL-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate, decimalComma: boolean): string[] {
  const fields = ["diameter", "revolutions", "height", "pitch", "angle", "sectionSize"] as const satisfies readonly CoilFieldId[];
  const names = [t("steps.coil.centerX"), t("steps.coil.centerY"), t("steps.coil.spiralPitch"), ...fields.map((key) => t(`steps.coil.${key}`))];
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    ...endedBodyReserve(t),
    t("steps.coil.planeLost"),
    t("steps.coil.planeAmbiguous"),
    t("steps.coil.hint"),
    t("steps.coil.hintSpiral"),
    ...namedTexts(t, "steps.coil.errorZero", names),
    ...namedTexts(t, "steps.coil.errorPositive", names),
    t("steps.coil.revolutionsLimit", { max: String(MAX_COIL_REVOLUTIONS) }),
    t("steps.coil.angleRange", { max: String(MAX_COIL_ANGLE_DEG) }),
    t("steps.coil.invalidNoPlane"),
    t("steps.coil.invalidNoTarget"),
    inUseText(t, "steps.coil.invalidInUse"),
    t("steps.coil.faceNotBefore"),
    t("steps.coil.planeNotPlanar"),
    ...quantityReserve(t, ["length", "angle"], decimalComma),
  ];
}

/** Why OK is off for values that read, as the dialog says it; null when nothing is wrong. */
export function invalidWords(t: Translate, reason: CoilInvalid | null, doc: Pick<HalfCubeDocument, "timeline" | "components">): string | null {
  if (reason === null) return null;
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;
  switch (reason.kind) {
    case "noTarget":
      return t("steps.coil.invalidNoTarget");
    case "notBefore":
      return t("steps.coil.faceNotBefore");
    case "inUse":
      return t("steps.coil.invalidInUse", { body: bodyName(reason.body), steps: reason.steps.map((id) => doc.timeline.find((f) => f.id === id)?.name ?? id).join(", ") });
    case "document":
      return reason.text;
  }
}

export function CoilPanel({ command, state, doc }: CoilPanelProps) {
  const { t, language } = useI18n();
  const newIn = useNewStepComponent();
  const newComponent = useNewComponent({ featureId: state.featureId, mode: state.mode, makesBody: state.form?.operation === "newBody" });
  const comma = usesDecimalComma(language);
  const form = state.form;
  const reading = state.reading;
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const settings = doc.settings;
  const unit = unitName(t, lengthUnitOf(settings));
  const featureId = state.featureId;
  const scopeOf = (field: CoilFieldId) => documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, [field]));
  if (!form || !reading) return null;

  const isTouched = (key: string) => state.touched.includes(key);
  /** The name of a field in the messages and for a reader of the screen; the spiral's pitch is told in full there. */
  const nameOf = (key: CoilFieldId | "centerX" | "centerY"): string => {
    if (key === "centerX") return t("steps.coil.centerX");
    if (key === "centerY") return t("steps.coil.centerY");
    if (key === "pitch" && form.coilType === "spiral") return t("steps.coil.spiralPitch");
    return t(`steps.coil.${key}`);
  };
  /** The name of the row: one short word that fits beside the field; the spiral's pitch is the same row as the others' ("Steigung"), told in full in its tooltip. */
  const rowNameOf = (key: CoilFieldId | "centerX" | "centerY"): string => (key === "pitch" ? t("steps.coil.pitch") : nameOf(key));

  // The words of a field that does not read, once the user has used the form; then the problems of the form as a whole.
  const errorText = (() => {
    for (const key of ["centerX", "centerY", ...fieldsOf(form.coilType)] as const) {
      const error = reading.errors[key];
      if (!error || !isTouched(key)) continue;
      if (error.error === "zero") return t("steps.coil.errorZero", { name: nameOf(key) });
      if (error.error === "notPositive") return t("steps.coil.errorPositive", { name: nameOf(key) });
      return quantityErrorText(t, error, key === "angle" ? "angle" : "length", comma);
    }
    if (reading.problems.includes("revolutionsLimit")) return t("steps.coil.revolutionsLimit", { max: String(MAX_COIL_REVOLUTIONS) });
    if (reading.problems.includes("angleRange")) return t("steps.coil.angleRange", { max: String(MAX_COIL_ANGLE_DEG) });
    return null;
  })();
  const why = invalidWords(t, state.invalid, doc);
  // The plane: gone or cut into pieces (at its field), or a face that is there but not flat at this point of the timeline (said once in the
  // message line; its field stays as it is).
  const previewProblem = failure?.kind === "preview" ? failure.problem : null;
  // A step that ended the body of the plane's face (body_ended) takes the plane with it; the sentence names the body and that step.
  const ended = endedBodyWords(t, doc, previewProblem);
  const planeProblem = referenceProblemOf(previewProblem, ["face_not_planar"], bodiesOfRefs([form.plane]));
  const planeLost = planeProblem === "lost" || planeProblem === "ambiguous";
  const planeMisfit = planeProblem === "unsuitable" ? t("steps.coil.planeNotPlanar") : null;
  const message: DialogMessage = {
    text: errorText ?? why ?? planeMisfit ?? (form.coilType === "spiral" ? t("steps.coil.hintSpiral") : t("steps.coil.hint")),
    problem: errorText !== null || why !== null || planeMisfit !== null,
  };

  const decimal = comma ? ("comma" as const) : ("point" as const);
  const lengthField = (key: CoilFieldId | "centerX" | "centerY", primary: boolean, formulas: boolean): FieldSpec => {
    const label = nameOf(key);
    return {
      type: "length",
      id: key,
      label: rowNameOf(key),
      ...(rowNameOf(key) !== label ? { tip: label } : {}),
      value: form[key],
      onChange: (text) => command.setText(key, text),
      unit: unitLabelOf(settings),
      ariaLabel: t("steps.coil.fieldLabel", { name: label, unit }),
      invalid: isTouched(key) && reading.errors[key] !== undefined,
      // The numbers of the coil take formulas with the names of the document; the centre takes plain numbers.
      ...(formulas && key !== "centerX" && key !== "centerY" ? { names: { sign: "positive" as const, settings, decimalComma: comma, scope: scopeOf(key) } } : {}),
      primary,
      testId: `coil-${key}`,
      decimal,
    };
  };

  const typeFields = fieldsOf(form.coilType);
  const spiral = form.coilType === "spiral";
  const numberFields: FieldSpec[] = typeFields.flatMap((key): FieldSpec[] => {
    if (key === "diameter" || key === "sectionSize") return []; // placed explicitly below
    if (key === "revolutions") {
      const label = nameOf(key);
      return [
        {
          type: "number",
          id: key,
          label,
          value: form.revolutions,
          onChange: (text) => command.setText("revolutions", text),
          unit: "",
          ariaLabel: label,
          invalid: isTouched(key) && reading.errors[key] !== undefined,
          names: { sign: "positive", settings, decimalComma: comma, scope: scopeOf(key) },
          testId: "coil-revolutions",
          decimal,
        },
      ];
    }
    if (key === "angle") {
      const label = nameOf(key);
      return [
        {
          type: "angle",
          id: key,
          label,
          value: form.angle,
          onChange: (text) => command.setText("angle", text),
          unit: "°",
          ariaLabel: label,
          invalid: isTouched(key) && reading.errors[key] !== undefined,
          names: { sign: "any", settings, decimalComma: comma, scope: scopeOf(key) },
          testId: "coil-angle",
          decimal,
        },
      ];
    }
    return [lengthField(key, false, true)];
  });
  // A flat spiral reads no cone angle; its row stays where the other types have it, quiet, so changing the type moves nothing.
  const angleRow: FieldSpec[] = typeFields.includes("angle")
    ? []
    : [{ type: "value", id: "angle", label: t("steps.coil.angle"), text: "0 °", mono: true, tip: t("steps.coil.angleSpiral"), testId: "coil-angle-none" }];

  const offered = bodiesBefore(doc, state.mode === "edit" ? state.featureId : null, newIn);
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;
  const targetOperation = form.operation === "newBody" ? "join" : form.operation;

  const fields: FieldSpec[] = [
    geomPickField({
      id: "plane",
      label: t("steps.coil.plane"),
      want: "plane",
      chosen: [planeText(t, form.plane, doc)],
      emptyText: t("steps.coil.planeNone"),
      tip: t("steps.coil.planeTip"),
      testId: "coil-plane",
      ...(planeLost
        ? { lost: { onRepick: () => command.setPlane({ kind: "originPlane", plane: "xy" }), text: planeProblem === "ambiguous" ? t("steps.coil.planeAmbiguous") : (ended ?? t("steps.coil.planeLost")), kind: planeProblem === "ambiguous" ? ("ambiguous" as const) : ("lost" as const) } }
        : {}),
    }),
    lengthField("centerX", false, false),
    lengthField("centerY", false, false),
    lengthField("diameter", true, true),
    {
      type: "choice",
      id: "coilType",
      label: t("steps.coil.type"),
      ariaLabel: t("steps.coil.type"),
      value: form.coilType,
      onChange: (value) => command.setType(value as CoilType),
      options: COIL_TYPES.map((type) => ({ value: type, label: t(TYPE_KEY[type]), testId: `coil-type-${type}` })),
      // The words of the four types do not fit one row at full length: a connected vertical list, every type visible at once.
      vertical: true,
    },
    ...numberFields,
    ...angleRow,
    {
      type: "check",
      id: "reversed",
      label: t("steps.coil.direction"),
      text: t("steps.coil.reversed"),
      checked: spiral ? false : form.reversed,
      onChange: (on) => command.setReversed(on),
      testId: "coil-reversed",
      ...(spiral ? { disabled: true, tip: t("steps.coil.reversedSpiral") } : {}),
    },
    {
      type: "choice",
      id: "section",
      label: t("steps.coil.section"),
      ariaLabel: t("steps.coil.section"),
      value: form.section,
      onChange: (value) => command.setSection(value as CoilSection),
      options: COIL_SECTIONS.map((section) => ({ value: section, label: t(SECTION_KEY[section]), testId: `coil-section-${section}` })),
    },
    lengthField("sectionSize", false, true),
    {
      type: "operation",
      id: "operation",
      value: form.operation,
      onChange: (operation) => command.setOperation(operation),
      available: OPERATIONS,
      tips: { newBody: t("steps.coil.newBodyTip"), join: t("steps.coil.joinTip"), cut: t("steps.coil.cutTip"), intersect: t("steps.coil.intersectTip") },
      testIdPrefix: "coil",
    },
    {
      type: "targets",
      id: "targets",
      label: t(targetOperation === "join" ? "featureDialog.targets.labelJoin" : "featureDialog.targets.labelMany"),
      hidden: form.operation === "newBody",
      operation: targetOperation,
      ariaLabel: t("featureDialog.targets.label"),
      options: offered.map((id) => ({ id, name: bodyName(id) })),
      chosen: form.targets,
      onChange: (ids) => command.setTargets(ids),
      empty: { text: t("featureDialog.targets.none"), testId: "coil-no-target" },
      testIdPrefix: "coil-target",
    },
  ];

  const canConfirm = reading.ok && state.invalid === null && !state.confirming;

  return (
    <FeatureDialogPanel id="coil" failure={notice} failureReserve={failureReserve(t, "coil")}>
      <FeatureDialog
        id="coil"
        title={t("steps.coil.title")}
        glyph="fnCoil"
        ariaLabel={t("steps.coil.dialogLabel")}
        closeLabel={t("steps.coil.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t, comma)}
        messageAfter="sectionSize"
        newComponent={newComponent}
        focusKey={planeKey(form.plane)}
        canConfirm={canConfirm}
        confirming={state.confirming}
        pending={state.pending}
        mode={state.mode}
        onConfirm={() => command.confirm()}
        onCancel={() => command.cancel()}
      />
    </FeatureDialogPanel>
  );
}
