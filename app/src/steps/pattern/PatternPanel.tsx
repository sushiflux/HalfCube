// The dialog of the pattern step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it.
// What is copied (bodies or what steps made) and the objects, chosen with clicks in the view; the layout (rows, around an axis, along a path)
// with the references it needs; the counts and distances; the progression of rows and of the circular layout ("start and end
// apart": the size at the start and at the end, in rows the distance at the end, around an axis the radius at the start and at the end); the
// places left out; and the result ("new body", "join", "cut", "intersect") with the bodies it works on. Every row keeps its room while the user
// types, so nothing moves when a hint, a problem or a preview appears. The progression is a small table of the frame (section heading "Verlauf",
// the captions Start | Ende, one row of two fields per quantity): the size, and the distance in rows spaced from place to place (the first
// distance is its start cell, the end follows it until typed into) or the radius around an axis. What belongs to the layout or to the kind of
// distance is switched on a click of the user on that very choice, so those rows are collapsed (no room) and not only hidden: the dialog is as tall
// as what the chosen layout needs.
import { useMemo } from "react";
import { useNewStepComponent } from "../common/new-step-component.ts";
import { lengthNumberText, unitLabelOf } from "../../document/display.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { GeomRef, HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { countErrorText, fieldErrorText, quantityErrorText } from "../../model/index.ts";
import { cx } from "../../ui/cx.ts";
import { chosenTexts, FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FeatureOperation, type FieldSpec, type PairCell } from "../../ui/feature-dialog/index.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { stepGeomWords } from "../common/geom-words.ts";
import type { PatternCommand, PatternState } from "./pattern-command.ts";
import type { PatternDistribution, PatternLayout, PatternOrientation, PatternSource } from "./pattern-feature.ts";
import { PATTERN_MIN_SIZE } from "../../document/kinds/pattern.ts";
import { formCopies, hasProgression, type CountKey, type FieldError, type FieldKey, type QuantityKey, type SizeKey } from "./pattern-form.ts";
import { PATTERN_GLYPH } from "./glyphs.ts";
import { failureReserve } from "../common/message-reserve.ts";
import { failedProblem, namesEndedBody, namesObjectSteps, namesReferenceSteps, referenceProblemOf, unsuitableWords } from "../common/reference-problem.ts";
import { useNewComponent } from "../common/use-new-component.ts";
import { failureText, invalidFailure, invalidWords, isNotChosenYet, patternMessageReserve } from "./pattern-messages.ts";

export interface PatternPanelProps {
  command: PatternCommand;
  state: PatternState;
  doc: HalfCubeDocument;
  /** The names of the chosen objects (bodies, or steps), in the order of the choice. */
  objectTexts: readonly string[];
}

const OPERATIONS: readonly FeatureOperation[] = ["newBody", "join", "cut", "intersect"];
const LAYOUTS: readonly PatternLayout[] = ["rectangular", "circular", "path"];
const LAYOUT_KEY = { rectangular: "layoutRectangular", circular: "layoutCircular", path: "layoutPath" } as const satisfies Readonly<Record<PatternLayout, string>>;
const SOURCES: readonly PatternSource[] = ["bodies", "steps"];
const SOURCE_KEY = { bodies: "sourceBodies", steps: "sourceSteps" } as const satisfies Readonly<Record<PatternSource, string>>;
const DISTRIBUTIONS: readonly PatternDistribution[] = ["spacing", "extent"];
const DISTRIBUTION_KEY = { spacing: "distributionSpacing", extent: "distributionExtent" } as const satisfies Readonly<Record<PatternDistribution, string>>;
const ORIENTATIONS: readonly PatternOrientation[] = ["identical", "path"];
const ORIENTATION_KEY = { identical: "orientationIdentical", path: "orientationPath" } as const satisfies Readonly<Record<PatternOrientation, string>>;

export function PatternPanel({ command, state, doc, objectTexts }: PatternPanelProps) {
  const { t, language } = useI18n();
  const newIn = useNewStepComponent();
  const newComponent = useNewComponent({ featureId: state.featureId, mode: state.mode, makesBody: state.operation === "newBody" });
  const comma = usesDecimalComma(language);
  const decimal = comma ? ("comma" as const) : ("point" as const);
  const failure = state.failure;
  // A failure of the preview or of OK; without one, a refusal of the document check that has no words of the dialog's own keeps its English
  // sentences copyable in the notice (never in the message line).
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : invalidFailure(t, state.invalid)), [t, failure, doc, comma, state.invalid]);
  const { layout, distribution } = state;
  const rows = layout === "rectangular" && state.direction2 !== null;
  const total = distribution === "extent";

  // The names a formula in a field may use: the document's, this field's own slot as the one being edited.
  const scopeOf = (field: FieldKey) => documentScope(doc, state.featureId === null ? undefined : fieldSlotId(state.featureId, [field]));
  const nameOf = (key: FieldKey): string => {
    switch (key) {
      case "count1":
        return t("steps.pattern.count1");
      case "count2":
        return t("steps.pattern.count2");
      case "spacing1":
        if (layout === "circular") return t(total ? "steps.pattern.angleTotal" : "steps.pattern.angle");
        if (total) return t("steps.pattern.spacing1Total");
        return t(layout === "rectangular" ? "steps.pattern.spacing1Start" : "steps.pattern.spacing1");
      case "spacing2":
        return t(total ? "steps.pattern.spacing2Total" : "steps.pattern.spacing2");
      case "spacingEnd":
        return t("steps.pattern.spacingEnd");
      case "sizeStart":
        return t("steps.pattern.sizeStart");
      case "sizeEnd":
        return t("steps.pattern.sizeEnd");
      case "radiusStart":
        return t("steps.pattern.radiusStart");
      case "radiusEnd":
        return t("steps.pattern.radiusEnd");
    }
  };
  const errorOf = (key: FieldKey): FieldError | undefined => state.errors.find((e) => e.key === key);

  // The words of a field that does not read, once the user has used the form.
  const errorText = (() => {
    if (!state.touched) return null;
    const first = state.errors[0];
    if (!first) return null;
    if ("turn" in first) return t("steps.pattern.errorTurn");
    if ("count" in first) return countErrorText(t, first.count);
    if ("small" in first) return t("steps.pattern.errorSizeSmall", { name: nameOf(first.key), min: PATTERN_MIN_SIZE });
    if ("against" in first) return t("steps.pattern.errorEndAgainst");
    if ("negative" in first) return t("steps.pattern.errorRadiusNegative", { name: nameOf(first.key) });
    if (first.key === "count1" || first.key === "count2" || first.key === "sizeStart" || first.key === "sizeEnd") return fieldErrorText(t, first.parse, "count", comma);
    if (first.parse.error === "zero") return t("steps.pattern.errorZero", { name: nameOf(first.key) });
    return quantityErrorText(t, first.parse, layout === "circular" && first.key === "spacing1" ? "angle" : "length", comma);
  })();
  const why = invalidWords(t, state.invalid, doc);
  const quietWhy = isNotChosenYet(state.invalid) ? null : why;
  const problem = failedProblem(failure);
  const code = problem?.code ?? null;
  const refs = problem?.refs ?? [];
  // A chosen step that failed is gone; a step that makes no body of its own is there but cannot be copied (features/replicate.cpp, the one
  // reference_unsuitable that names an object). A problem of a stored face or edge names its body as well, which may be a copied object; it
  // carries the reference it is about and is never one of the objects.
  const objectsMisfit =
    code === "reference_unsuitable" && problem?.reference === undefined && state.objects.some((o) => refs.includes(o)) ? t("steps.pattern.objectsUnsuitable") : null;
  // A failed step (upstream_failed) is a chosen step or the step that makes a chosen body (the engine names that step, not the body), or a
  // step the direction, axis or path of the layout cannot exist without. One that is neither is said at the objects, as before.
  const layoutRefs: readonly (GeomRef | null)[] = layout === "circular" ? [state.axis] : layout === "path" ? state.path : [state.direction1, state.direction2];
  // A step that ended a body (body_ended) is told by the body it names: a copied object, or the body a reference of the layout stands on.
  const ended = endedBodyWords(t, doc, problem);
  const referenceStepFailed = !namesObjectSteps(problem, state.objects, doc) && namesReferenceSteps(problem, layoutRefs, doc);
  const objectsLost = namesEndedBody(problem, state.objects) || (code === "upstream_failed" && !referenceStepFailed);
  // The direction, axis or path of the layout: gone or cut into pieces (at its field), or there but no direction, axis or chain (said once here).
  const referenceProblem = objectsLost || objectsMisfit !== null ? null : referenceStepFailed ? "lost" : referenceProblemOf(problem);
  const lostField = problem?.reference?.field ?? "";
  const referenceLost = referenceProblem === "lost" || referenceProblem === "ambiguous";
  // The stored reference names its field (direction1, direction2, axis, path[i]); without a name every chosen reference of the layout is meant.
  const lostAt = (id: string): boolean => referenceLost && (lostField === "" || lostField.startsWith(id));
  const lostText =
    referenceProblem === "ambiguous"
      ? t("steps.pattern.referenceAmbiguous")
      : (ended ??
        (layout === "circular" ? t("steps.pattern.axisLost") : layout === "path" ? t("steps.pattern.pathLost") : t("steps.pattern.directionLost")));
  const lostKind = referenceProblem === "ambiguous" ? ("ambiguous" as const) : ("lost" as const);
  const referenceMisfit =
    referenceProblem !== "unsuitable"
      ? null
      : unsuitableWords(t, problem ?? null, t(layout === "circular" ? "steps.pattern.axisUnsuitable" : layout === "path" ? "steps.pattern.pathUnsuitable" : "steps.pattern.directionUnsuitable"));
  const misfit = objectsMisfit ?? referenceMisfit;
  const hint = layout === "circular" ? t("steps.pattern.hintCircular") : layout === "path" ? t("steps.pattern.hintPath") : t("steps.pattern.hintRectangular");
  const copies = formCopies(state.form, rows, state.skipped.length, { settings: doc.settings, decimalComma: comma, scope: scopeOf });
  const message: DialogMessage = {
    // A lost reference is said once, at its field; one that is there but does not fit is said once, here, and its field stays as it is.
    text: errorText ?? quietWhy ?? misfit ?? (copies !== null ? `${hint} ${t(copies === 1 ? "steps.pattern.copiesCountOne" : "steps.pattern.copiesCount", { n: copies })}` : hint),
    problem: errorText !== null || quietWhy !== null || misfit !== null,
  };

  const countCell = (key: CountKey, primary: boolean): PairCell => {
    const label = nameOf(key);
    return {
      type: "number",
      value: state.form.texts[key],
      onChange: (text) => command.setText(key, text),
      unit: "",
      ariaLabel: t("steps.pattern.countLabel", { name: label }),
      invalid: state.touched && errorOf(key) !== undefined,
      names: { sign: "positive", settings: doc.settings, decimalComma: comma, scope: scopeOf(key) },
      primary,
      testId: `pattern-${key}`,
      decimal,
    };
  };
  // The number fields of the progression table, as the cells of a pair (the row owns the name on the left, the cell the name for a reader).
  const sizeCell = (key: SizeKey): PairCell => ({
    type: "number",
    value: state.form.texts[key],
    onChange: (text) => command.setText(key, text),
    unit: "%",
    ariaLabel: t("steps.pattern.sizeLabel", { name: nameOf(key) }),
    invalid: state.touched && errorOf(key) !== undefined,
    tip: t("steps.pattern.sizeTip"),
    names: { sign: "positive", settings: doc.settings, decimalComma: comma, scope: scopeOf(key) },
    testId: `pattern-${key}`,
    decimal,
  });
  const quantityCell = (key: QuantityKey, tip?: string, placeholder?: string): PairCell => {
    const angle = layout === "circular" && key === "spacing1";
    // A radius may be 0 (and is empty for the original's own distance); every other distance is not 0.
    const sign = key === "radiusStart" || key === "radiusEnd" ? ("any" as const) : ("nonZero" as const);
    return {
      type: angle ? ("angle" as const) : ("length" as const),
      value: state.form.texts[key],
      onChange: (text: string) => command.setText(key, text),
      unit: angle ? "°" : unitLabelOf(doc.settings),
      ariaLabel: nameOf(key),
      invalid: state.touched && errorOf(key) !== undefined,
      names: { sign, settings: doc.settings, decimalComma: comma, scope: scopeOf(key) },
      ...(tip !== undefined ? { tip } : {}),
      ...(placeholder !== undefined ? { placeholder } : {}),
      testId: `pattern-${key}`,
      decimal,
    };
  };
  const startShown =
    layout === "circular" && state.form.radiusFollows && state.form.texts.radiusStart === "" && state.sourceRadius !== null ? lengthNumberText(state.sourceRadius, doc.settings, comma) : null;
  // The kind of layout and distance decides which rows the table has. Rows spaced from place to place have their first distance in the
  // table (its start cell); with a total it is the row "Gesamtlänge" and the table has no distance row.
  const tableSpacing = layout === "rectangular" && distribution === "spacing";
  const tableHidden = !hasProgression(layout);
  // What the second cell of a count row is: an angle around an axis, otherwise a distance; spread over a total, the total of it.
  const pairCaption = t(layout === "circular" ? (total ? "steps.pattern.angleTotal" : "steps.pattern.angle") : total ? "steps.pattern.spacing1Total" : "steps.pattern.spacing1");

  const offered = bodiesBefore(doc, state.mode === "edit" ? state.featureId : null, newIn);
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;
  const targetOperation = state.operation === "newBody" ? "join" : state.operation;
  const words = stepGeomWords(t, doc);
  const refField = (id: "direction1" | "direction2" | "axis", ref: GeomRef | null, hidden: boolean, emptyText: string, tip: string): FieldSpec => ({
    ...geomPickField({
      id,
      label: t(`steps.pattern.${id}`),
      want: "axis",
      chosen: chosenTexts([ref ?? undefined], words),
      emptyText,
      tip,
      testId: `pattern-${id}`,
      ...(ref ? { onClear: () => command.setReference(id, null) } : {}),
      ...(lostAt(id) && ref ? { lost: { onRepick: () => command.setReference(id, null), text: lostText, kind: lostKind } } : {}),
    }),
    hidden,
    collapse: true,
  });
  const fromSteps = state.source === "steps";

  const fields: FieldSpec[] = [
    {
      type: "choice",
      id: "source",
      label: t("steps.pattern.source"),
      ariaLabel: t("steps.pattern.source"),
      value: state.source,
      onChange: (value) => command.setSource(value as PatternSource),
      options: SOURCES.map((s) => ({ value: s, label: t(`steps.pattern.${SOURCE_KEY[s]}`), testId: `pattern-source-${s}` })),
    },
    {
      type: "pick",
      id: "objects",
      label: t("steps.pattern.objects"),
      kind: fromSteps ? "face" : "body",
      multiple: true,
      chosen: objectTexts,
      emptyText: t(fromSteps ? "steps.pattern.objectsNoneSteps" : "steps.pattern.objectsNoneBodies"),
      tip: `${t(fromSteps ? "steps.pattern.objectsTipSteps" : "steps.pattern.objectsTipBodies")} ${t("steps.pattern.sourceTip")}`,
      testId: "pattern-objects",
      ...(state.objects.length > 0 ? { onClear: () => command.clearObjects() } : {}),
      ...(objectsLost ? { lost: { onRepick: () => command.clearObjects(), text: ended ?? t("steps.pattern.objectsLost"), kind: "lost" as const } } : {}),
    },
    {
      type: "choice",
      id: "layout",
      label: t("steps.pattern.layout"),
      ariaLabel: t("steps.pattern.layout"),
      value: layout,
      onChange: (value) => command.setLayout(value as PatternLayout),
      options: LAYOUTS.map((l) => ({ value: l, label: t(`steps.pattern.${LAYOUT_KEY[l]}`), testId: `pattern-layout-${l}` })),
    },
    refField("direction1", state.direction1, layout !== "rectangular", t("steps.pattern.directionNone"), t("steps.pattern.directionTip")),
    refField("direction2", state.direction2, layout !== "rectangular", t("steps.pattern.direction2None"), t("steps.pattern.directionTip")),
    refField("axis", state.axis, layout !== "circular", t("steps.pattern.axisNone"), t("steps.pattern.axisTip")),
    {
      type: "pick",
      id: "path",
      label: t("steps.pattern.path"),
      kind: "curve",
      accepts: ["curve", "edge"],
      multiple: true,
      chosen: chosenTexts([...state.path], words),
      emptyText: t("steps.pattern.pathNone"),
      tip: t("steps.pattern.pathTip"),
      testId: "pattern-path",
      hidden: layout !== "path",
      collapse: true,
      ...(state.path.length > 0 ? { onClear: () => command.clearPath() } : {}),
      ...(lostAt("path") && layout === "path" ? { lost: { onRepick: () => command.clearPath(), text: lostText, kind: lostKind } } : {}),
    },
    {
      type: "choice",
      id: "orientation",
      label: t("steps.pattern.orientation"),
      ariaLabel: t("steps.pattern.orientation"),
      value: state.orientation,
      onChange: (value) => command.setOrientation(value as PatternOrientation),
      options: ORIENTATIONS.map((o) => ({ value: o, label: t(`steps.pattern.${ORIENTATION_KEY[o]}`), testId: `pattern-orientation-${o}` })),
      hidden: layout !== "path",
      collapse: true,
    },
    {
      type: "choice",
      id: "distribution",
      label: t("steps.pattern.distribution"),
      ariaLabel: t("steps.pattern.distribution"),
      value: distribution,
      onChange: (value) => command.setDistribution(value as PatternDistribution),
      options: DISTRIBUTIONS.map((d) => ({ value: d, label: t(`steps.pattern.${DISTRIBUTION_KEY[d]}`), testId: `pattern-distribution-${d}` })),
    },
    // The count and its distance share a row (the "Anzahl" row); rows spaced from place to place have their first distance in the
    // progression table below, so there the count has its row alone. The second cell of a count row says what it is: the angle around an axis, the
    // distance between two places or the total length (the second row of copies in rows spaced from place to place has its own captions, as its
    // count has no distance row above it).
    { type: "columns", id: "countColumns", label: "", captions: [t("steps.pattern.count1"), pairCaption], hidden: tableSpacing, collapse: true },
    { id: "count1", label: nameOf("count1"), ...countCell("count1", tableSpacing), hidden: !tableSpacing, collapse: true },
    {
      type: "pair",
      id: "count1Row",
      label: nameOf("count1"),
      first: countCell("count1", !tableSpacing),
      second: { ...quantityCell("spacing1"), tip: nameOf("spacing1") },
      hidden: tableSpacing,
      collapse: true,
    },
    // The second row of copies comes with the second direction.
    { type: "columns", id: "count2Columns", label: "", captions: [t("steps.pattern.count1"), pairCaption], hidden: !(rows && tableSpacing), collapse: true },
    { type: "pair", id: "count2Row", label: nameOf("count2"), first: countCell("count2", false), second: { ...quantityCell("spacing2"), tip: nameOf("spacing2") }, hidden: !rows, collapse: true },
    // The progression: a heading, the captions and a row per quantity; not along a path.
    { type: "heading", id: "progression", label: t(layout === "rectangular" ? "steps.pattern.progressionRows" : "steps.pattern.progression"), hidden: tableHidden, collapse: true },
    { type: "columns", id: "progressionColumns", label: "", captions: [t("steps.pattern.columnStart"), t("steps.pattern.columnEnd")], hidden: tableHidden, collapse: true },
    { type: "pair", id: "progressionSize", label: t("steps.pattern.rowSize"), first: sizeCell("sizeStart"), second: sizeCell("sizeEnd"), hidden: tableHidden, collapse: true },
    {
      type: "pair",
      id: "progressionSpacing",
      label: t("steps.pattern.rowSpacing"),
      first: quantityCell("spacing1"),
      second: quantityCell("spacingEnd", t("steps.pattern.spacingEndTip")),
      hidden: !tableSpacing,
      collapse: true,
    },
    {
      type: "pair",
      id: "progressionRadius",
      label: t("steps.pattern.rowRadius"),
      // The distance the engine measured shows in the field while the user has not typed into it; the text of the form stays empty, so the step
      // stores no radius and the filling is no change of the document.
      first: { ...quantityCell("radiusStart", t("steps.pattern.radiusStartTip"), t("steps.pattern.placeholderOriginal")), ...(startShown !== null ? { value: startShown, prefilled: true } : {}) },
      second: quantityCell("radiusEnd", t("steps.pattern.radiusEndTip"), t("steps.pattern.placeholderAsStart")),
      hidden: layout !== "circular",
      collapse: true,
    },
    // The places left out: always in the dialog (so nothing moves when the first one is left out by a click on a copy in the view), with how many and the
    // button that copies them all again; the button comes and goes at the end of the row, which keeps its height.
    {
      type: "pick",
      id: "skipped",
      label: t("steps.pattern.skipped"),
      kind: "body",
      chosen: state.skipped.length > 0 ? [t("steps.pattern.skippedCount", { n: state.skipped.length })] : [],
      emptyText: t("steps.pattern.skippedNone"),
      tip: t("steps.pattern.skippedTip"),
      testId: "pattern-skipped",
      // Without a place left out the button is still there, invisible, so its room is kept (a language whose words need a second line has it from the start).
      trailing: (
        <button
          type="button"
          onClick={() => command.clearSkipped()}
          tabIndex={state.skipped.length > 0 ? undefined : -1}
          {...(state.skipped.length > 0 ? { "data-testid": "pattern-skipped-clear" } : {})}
          className={cx(
            "-ml-1.5 inline-flex h-7 cursor-pointer items-center rounded-ctl px-0.5 text-[12px] font-medium whitespace-nowrap text-muted hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary",
            state.skipped.length === 0 && "invisible",
          )}
        >
          {t("steps.pattern.skippedClear")}
        </button>
      ),
    },
    {
      type: "operation",
      id: "operation",
      value: state.operation,
      onChange: (operation) => command.setOperation(operation, offered),
      available: OPERATIONS,
      tips: { newBody: t("steps.pattern.newBodyTip"), join: t("steps.pattern.joinTip"), cut: t("steps.pattern.cutTip"), intersect: t("steps.pattern.intersectTip") },
      testIdPrefix: "pattern",
    },
    {
      type: "targets",
      id: "targets",
      label: t(targetOperation === "join" ? "featureDialog.targets.labelJoin" : "featureDialog.targets.labelMany"),
      hidden: state.operation === "newBody",
      collapse: true,
      operation: targetOperation,
      ariaLabel: t("featureDialog.targets.label"),
      options: offered.map((id) => ({ id, name: bodyName(id) })),
      chosen: state.targets,
      onChange: (ids) => command.setTargets(ids),
      empty: { text: t("featureDialog.targets.none"), testId: "pattern-no-target" },
      testIdPrefix: "pattern-target",
    },
  ];

  // Every message the line can show keeps its room, so a long one (a lost path, a hint with the copy count) never moves the rows below.
  const reserve = patternMessageReserve(t, comma);
  const canConfirm = state.errors.length === 0 && state.invalid === null && !state.confirming;
  const focusKey = `${layout}|${state.objects.join("+")}`;

  return (
    <FeatureDialogPanel id="pattern" failure={notice} failureReserve={failureReserve(t, "pattern")}>
      <FeatureDialog
        id="pattern"
        title={t("steps.pattern.title")}
        // The symbol follows the layout the dialog is in (rows, around an axis, along a path).
        glyph={PATTERN_GLYPH[layout]}
        ariaLabel={t("steps.pattern.dialogLabel")}
        closeLabel={t("steps.pattern.close")}
        fields={fields}
        message={message}
        messageAfter="progressionRadius"
        messageReserve={reserve}
        newComponent={newComponent}
        focusKey={focusKey}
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
