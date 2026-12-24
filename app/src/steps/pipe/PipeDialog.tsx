// The dialog of the pipe step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The path
// is chosen with clicks in the view (in the order of the clicks), then the shape and size of the section, whether the pipe is hollow (with its
// wall), and the result ("new body", "join", "cut", "intersect") with the bodies it works on. The wall row keeps its room while the pipe is solid,
// so nothing moves when the check box is ticked.
import { useMemo } from "react";
import { useNewStepComponent } from "../common/new-step-component.ts";
import { unitLabelOf, lengthNumberText } from "../../document/display.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { pipeWallLimit } from "../../document/kinds/pipe.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { lengthUnitOf } from "../../document/units.ts";
import type { Translate } from "../../i18n/core.ts";
import type { MessageKey } from "../../i18n/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { problemText, quantityErrorText } from "../../model/index.ts";
import { unitName } from "../../screens/main/unit-labels.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import { FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FeatureFailure, type FeatureOperation, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import { stepGeomWords } from "../common/geom-words.ts";
import { chainOf, chainTexts } from "../common/chain-pick.ts";
import { endedBodyReserve, endedBodyWords } from "../common/ended-body.ts";
import { bodiesOfRefs, failedProblem, referenceProblemOf, unsuitableReserve, unsuitableWords } from "../common/reference-problem.ts";
import type { PipeCommand, PipeFailure, PipeState } from "./pipe-command.ts";
import type { PipeInvalid } from "./pipe-editor.ts";
import { PIPE_SECTIONS, type PipeFieldId, type PipeSection } from "./pipe-form.ts";
import { failureReserve, inUseText, namedTexts, quantityReserve, SAMPLE_BODY } from "../common/message-reserve.ts";
import { useNewComponent } from "../common/use-new-component.ts";

export interface PipePanelProps {
  command: PipeCommand;
  state: PipeState;
  doc: HalfCubeDocument;
}

const OPERATIONS: readonly FeatureOperation[] = ["newBody", "join", "cut", "intersect"];

const SECTION_KEY: Record<PipeSection, MessageKey> = {
  circular: "steps.pipe.sectionCircular",
  square: "steps.pipe.sectionSquare",
  triangular: "steps.pipe.sectionTriangular",
};

/** The words of a failure of the preview or of OK: a headline that says what failed and why, the code, the technical lines for the copy button. */
export function failureText(t: Translate, failure: PipeFailure, doc: HalfCubeDocument, decimalComma: boolean): FeatureFailure {
  switch (failure.kind) {
    case "preview":
    case "rejected": {
      const rejected = failure.kind === "rejected";
      const { problem } = failure;
      let headline: string;
      try {
        headline = problemText(t, problem, (id) => describeDocumentId(t, doc, id, decimalComma), { settings: doc.settings, decimalComma });
      } catch {
        // A code this version does not know: the engine's own text is better than nothing.
        headline = problem.message;
      }
      return {
        headline: t(rejected ? "steps.pipe.commitFailedTitle" : "steps.pipe.previewFailedTitle"),
        reason: headline,
        code: `HC-PIPE-${problem.code.toUpperCase()}`,
        details: [
          { kind: "text", text: t(rejected ? "steps.pipe.commitFailedLead" : "steps.pipe.previewFailedLead") },
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.pipe.engineTitle"),
        code: "HC-PIPE-ENGINE",
        details: [
          { kind: "text", text: t("steps.pipe.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.pipe.invalidTitle"), code: "HC-PIPE-INVALID", details: [{ kind: "code", text: failure.message }] };
  }
}

/** Every text the dialog's message line can show, for the room under the fields (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate, decimalComma: boolean): string[] {
  const names = [t("steps.pipe.wall"), t("steps.pipe.diameter"), t("steps.pipe.side")];
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line (pick.ts lostMessageOf).
    ...endedBodyReserve(t),
    t("steps.pipe.pathLost"),
    t("steps.pipe.pathAmbiguous"),
    t("steps.pipe.hint"),
    t("steps.pipe.hintHollow"),
    t("steps.pipe.pathUnsuitable"),
    ...unsuitableReserve(t, ["chain_empty", "chain_gap", "chain_branch", "chain_curve_twice", "chain_closed_with_others", "chain_join_failed", "curve_no_length"]),
    ...namedTexts(t, "steps.pipe.errorZero", names),
    ...namedTexts(t, "steps.pipe.errorPositive", names),
    t("steps.pipe.wallLimit", { max: decimalComma ? "1000,25" : "1000.25", unit: "mm" }),
    t("steps.pipe.invalidNoTarget"),
    t("steps.pipe.invalidNotBefore", { body: SAMPLE_BODY }),
    inUseText(t, "steps.pipe.invalidInUse"),
    ...quantityReserve(t, ["length"], decimalComma),
  ];
}

/** Why OK is off for values that read, as the dialog says it; null when nothing is wrong. The not-chosen-yet path is the pick field's business. */
export function invalidWords(t: Translate, reason: PipeInvalid | null, doc: Pick<HalfCubeDocument, "timeline" | "components">): string | null {
  if (reason === null || reason.kind === "noPath") return null;
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;
  switch (reason.kind) {
    case "noTarget":
      return t("steps.pipe.invalidNoTarget");
    case "notBefore":
      return t("steps.pipe.invalidNotBefore", { body: bodyName(reason.body) });
    case "inUse":
      return t("steps.pipe.invalidInUse", { body: bodyName(reason.body), steps: reason.steps.map((id) => doc.timeline.find((f) => f.id === id)?.name ?? id).join(", ") });
    case "document":
      return reason.text;
  }
}

export function PipePanel({ command, state, doc }: PipePanelProps) {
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
  const scopeOf = (field: PipeFieldId) => documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, [field]));
  if (!form || !reading) return null;

  const isTouched = (key: string) => state.touched.includes(key);
  const nameOf = (key: PipeFieldId): string => (key === "wall" ? t("steps.pipe.wall") : form.section === "circular" ? t("steps.pipe.diameter") : t("steps.pipe.side"));

  // The words of a field that does not read, once the user has used the form; then the problems of the form as a whole.
  const errorText = (() => {
    for (const key of ["sectionSize", "wall"] as const) {
      const error = reading.errors[key];
      if (!error || !isTouched(key)) continue;
      if (error.error === "zero") return t("steps.pipe.errorZero", { name: nameOf(key) });
      if (error.error === "notPositive") return t("steps.pipe.errorPositive", { name: nameOf(key) });
      return quantityErrorText(t, error, "length", comma);
    }
    if (reading.problems.includes("wallLimit") && reading.values.sectionSize) {
      return t("steps.pipe.wallLimit", { max: lengthNumberText(pipeWallLimit(form.section, reading.values.sectionSize.value), settings, comma), unit });
    }
    return null;
  })();
  const why = invalidWords(t, state.invalid, doc);
  // A pipe has no other reference than its path (the section is a size, the targets are bodies), so a reference problem is one of the path.
  // A step that ended the body of an edge of the path (body_ended) takes the path with it; the sentence names the body and that step.
  const ended = endedBodyWords(t, doc, failedProblem(failure));
  const pathProblem = referenceProblemOf(failedProblem(failure), undefined, bodiesOfRefs(form.path));
  const pathLost = pathProblem === "lost" || pathProblem === "ambiguous";
  // A path that is there but makes no chain the section can follow is said once, in the message line; its field stays as it is.
  const pathMisfit = pathProblem === "unsuitable" ? unsuitableWords(t, failedProblem(failure), t("steps.pipe.pathUnsuitable")) : null;
  const message: DialogMessage = {
    // A lost path is said once, at its field.
    text: errorText ?? why ?? pathMisfit ?? (form.hollow ? t("steps.pipe.hintHollow") : t("steps.pipe.hint")),
    problem: errorText !== null || why !== null || pathMisfit !== null,
  };

  const decimal = comma ? ("comma" as const) : ("point" as const);
  const lengthField = (key: PipeFieldId, primary: boolean, hidden: boolean): FieldSpec => {
    const label = nameOf(key);
    return {
      type: "length",
      id: key,
      label,
      value: form[key],
      onChange: (text) => command.setText(key, text),
      unit: unitLabelOf(settings),
      ariaLabel: t("steps.pipe.fieldLabel", { name: label, unit }),
      invalid: !hidden && isTouched(key) && reading.errors[key] !== undefined,
      names: { sign: "positive", settings, decimalComma: comma, scope: scopeOf(key) },
      // The wall exists once "Hohl" is ticked: the row opens right under the tick and keeps no empty room before.
      hidden,
      collapse: true,
      primary,
      testId: `pipe-${key}`,
      decimal,
    };
  };

  const offered = bodiesBefore(doc, state.mode === "edit" ? state.featureId : null, newIn);
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;
  const targetOperation = form.operation === "newBody" ? "join" : form.operation;
  const words = stepGeomWords(t, doc);
  const path = chainOf(form.path);

  const fields: FieldSpec[] = [
    geomPickField({
      id: "path",
      label: t("steps.pipe.path"),
      want: "curve",
      multiple: true,
      chosen: chainTexts(path, words),
      emptyText: t("steps.pipe.pathNone"),
      tip: t("steps.pipe.pathTip"),
      testId: "pipe-path",
      ...(path.length > 0 ? { onClear: () => command.clearPath() } : {}),
      ...(pathLost
        ? { lost: { onRepick: () => command.clearPath(), text: pathProblem === "ambiguous" ? t("steps.pipe.pathAmbiguous") : (ended ?? t("steps.pipe.pathLost")), kind: pathProblem === "ambiguous" ? ("ambiguous" as const) : ("lost" as const) } }
        : {}),
    }),
    {
      type: "choice",
      id: "section",
      label: t("steps.pipe.section"),
      ariaLabel: t("steps.pipe.section"),
      value: form.section,
      onChange: (value) => command.setSection(value as PipeSection),
      options: PIPE_SECTIONS.map((section) => ({ value: section, label: t(SECTION_KEY[section]), testId: `pipe-section-${section}` })),
    },
    lengthField("sectionSize", true, false),
    { type: "check", id: "hollow", label: t("steps.pipe.hollowLabel"), text: t("steps.pipe.hollow"), checked: form.hollow, onChange: (on) => command.setHollow(on), testId: "pipe-hollow" },
    lengthField("wall", false, !form.hollow),
    {
      type: "operation",
      id: "operation",
      value: form.operation,
      onChange: (operation) => command.setOperation(operation),
      available: OPERATIONS,
      tips: { newBody: t("steps.pipe.newBodyTip"), join: t("steps.pipe.joinTip"), cut: t("steps.pipe.cutTip"), intersect: t("steps.pipe.intersectTip") },
      testIdPrefix: "pipe",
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
      empty: { text: t("featureDialog.targets.none"), testId: "pipe-no-target" },
      testIdPrefix: "pipe-target",
    },
  ];

  const canConfirm = reading.ok && state.invalid === null && !state.confirming;

  return (
    <FeatureDialogPanel id="pipe" failure={notice} failureReserve={failureReserve(t, "pipe")}>
      <FeatureDialog
        id="pipe"
        title={t("steps.pipe.title")}
        glyph="fnPipe"
        ariaLabel={t("steps.pipe.dialogLabel")}
        closeLabel={t("steps.pipe.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t, comma)}
        messageAfter="wall"
        newComponent={newComponent}
        focusKey={String(path.length)}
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
