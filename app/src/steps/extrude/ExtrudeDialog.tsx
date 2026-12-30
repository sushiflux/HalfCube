// The extrude dialog: its fields as data for the shared frame (ui/feature-dialog). A floating window in the 3D view with the corner-tab close
// button: profile (one or more areas) or face, the extent ("one side", "symmetric", "two sides", "up to an object" and the opposite
// direction), the distance in the value field, the taper, the offset the extrusion starts at, and the result ("new body", "join", "cut" or
// "intersect" with the chosen bodies). Nothing moves when a hint, a problem or a preview appears, and nothing moves when the extent is
// switched: the distance, the taper and the offset stand in rows of two columns ("Seite 1 | Seite 2", the second column only with "two
// sides", the room of the captions and of that column kept unseen otherwise), "up to an object" takes the place of the distance row, and what
// a face input never has (taper, offset) is not drawn at all, because that is known when the dialog opens. The message under the fields has
// two lines reserved, problems of the engine come as a notice laid over the view under the window (never inside it). Enter confirms, Esc
// cancels (wired for the whole command in ui.tsx); the distance has the keyboard from the first moment.
import { useNewStepComponent } from "../common/new-step-component.ts";
import { unitLabelOf } from "../../document/display.ts";
import { lengthUnitOf } from "../../document/units.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { DocumentSettings, HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import type { ExtrudeExtent } from "../../model/index.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { quantityErrorText } from "../../model/index.ts";
import { unitName } from "../../screens/main/unit-labels.ts";
import { cx } from "../../ui/cx.ts";
import { chosenTexts, FeatureDialog, geomPickField, type DialogMessage, type FeatureOperation, type FieldSpec, type PairCell } from "../../ui/feature-dialog/index.ts";
import { datumWords } from "../construction-common/datum-dialog.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { ExtrudeCommand, ExtrudeState } from "./extrude-command.ts";
import { EXTRA_KIND, type ExtraKey } from "./extrude-extras.ts";
import { hasDirection } from "./extrude-form.ts";
import { invalidText, joinTargets } from "./extrude-operation.ts";
import { messageReserve } from "./extrude-messages.ts";
import { limitProblem, limitReserve, limitRow, namedProblem, type FieldLimit } from "../common/max-value-texts.ts";
import { useNewComponent } from "../common/use-new-component.ts";
import { inputReference, referenceFieldText, referenceHint, referenceTip } from "./extrude-reference.ts";

export interface ExtrudeDialogProps {
  command: ExtrudeCommand;
  state: ExtrudeState;
  /** "Fläche 1 · Skizze1", or null while no area is chosen. */
  profileLabel: string | null;
  /** The texts of the further areas of a sketch input ("Fläche 3 · Skizze1"), in the order of the choice. */
  regionLabels?: readonly string[];
  /** "Fläche · Körper1" for a face input, or null. */
  faceLabel?: string | null;
  /** The document settings: the unit drawn behind the distance. */
  settings: DocumentSettings;
  /** The names a formula in the distance field may use (the document's, this step's own distance as the one being edited); absent: plain numbers only. */
  scope?: NameScope | undefined;
  /** The names a formula in a field beyond the distance (taper, second side, offset) may use: the document's, that field's own slot as the one being edited. */
  scopeFor?: ((key: ExtraKey) => NameScope | undefined) | undefined;
  /** The document: the bodies a join may go into, and the words for why OK is off. */
  doc: Pick<HalfCubeDocument, "timeline" | "components">;
  /** How far the taper can lean in (max.) and out (min.) for the chosen area and what its field reads to; absent: no limit row. */
  limit?: FieldLimit;
  /** The same for the taper of the second side (two sides only; its answer is not asked for otherwise). */
  limit2?: FieldLimit;
}

const OPERATIONS: readonly FeatureOperation[] = ["newBody", "join", "cut", "intersect"];

/** The extents in the order the dialog lists them, and the keys of their words. */
const EXTENTS: readonly ExtrudeExtent[] = ["oneSide", "symmetric", "twoSides", "toObject"];
const EXTENT_KEY = { oneSide: "oneSide", symmetric: "symmetric", twoSides: "twoSides", toObject: "toObject" } as const satisfies Readonly<Record<ExtrudeExtent, string>>;
const EXTENT_TEST_ID: Readonly<Record<ExtrudeExtent, string>> = { oneSide: "extrude-one-side", symmetric: "extrude-symmetric", twoSides: "extrude-two-sides", toObject: "extrude-to-object" };

export function ExtrudeDialog({ command, state, profileLabel, regionLabels = [], faceLabel = null, settings, scope, scopeFor, doc, limit, limit2 }: ExtrudeDialogProps) {
  const { t, language } = useI18n();
  const newIn = useNewStepComponent();
  const newComponent = useNewComponent({ featureId: state.featureId, mode: state.mode, makesBody: state.operation === "newBody" });
  const comma = usesDecimalComma(language);
  const { form, distance } = state;
  const symmetric = form.extent === "symmetric";
  const toObjectExtent = form.extent === "toObject";
  const faceInput = state.face !== null;
  const extras = form.extras ?? { texts: {}, written: {} };
  // A length that is not valid shows red and says why, once the field was touched or OK was tried (a typed 0 included).
  const invalid = !distance.ok && state.distanceTouched;
  const targets = joinTargets(doc, state.mode === "edit" ? state.featureId : null, newIn);
  const why = invalidText(
    t,
    { operation: state.operation, target: state.target, extent: form.extent, toObject: state.toObject, invalid: state.invalid, featureId: state.featureId, mode: state.mode },
    doc,
  );
  // An extrusion up to an object that has none yet is not a problem to scold about: the field says what is missing.
  const quietWhy = toObjectExtent && state.toObject === null && (state.operation === "newBody" || state.target !== null) ? null : why;
  const extraError = state.extraErrors[0];
  const extraName = (key: ExtraKey): string => extraLabel(t, key);
  const extraText = extraError
    ? extraError.range
      ? t("steps.extrude.errorTaper", { name: extraName(extraError.key) })
      : extraError.parse && (extraError.parse.error === "zero" || extraError.parse.error === "notPositive")
        ? t("steps.extrude.errorPositive", { name: extraName(extraError.key) })
        : extraError.parse
          ? quantityErrorText(t, extraError.parse, EXTRA_KIND[extraError.key], comma)
          : null
    : null;
  // The input that cannot be found any more (a face an earlier step removed or cut, an area the sketch lost): the field says so and offers
  // "Neu wählen"; after it the field is empty and waits for a click in the view. Nothing is chosen for the user.
  const reference = inputReference(state);
  const repicking = state.repicking;
  const refHint = referenceHint(t, reference, repicking, doc);
  const fieldText = reference ? referenceFieldText(t, reference) : undefined;
  // A taper beyond what the area allows: said while typing, OK waits.
  const limitFormat = { kind: "angle" as const, settings, decimalComma: comma };
  const tooLarge = (() => {
    const first = limit ? limitProblem(t, limit.value, limit.answers, limitFormat) : null;
    const second = limit2 && form.extent === "twoSides" ? limitProblem(t, limit2.value, limit2.answers, limitFormat) : null;
    // With two sides the sentence names the side it is about.
    if (first !== null) return form.extent === "twoSides" ? namedProblem(t("steps.extrude.columnSide1"), first) : first;
    return second !== null ? namedProblem(t("steps.extrude.columnSide2"), second) : null;
  })();
  const problem = invalid || quietWhy !== null || extraText !== null || tooLarge !== null || (refHint?.problem ?? false);
  const text =
    invalid && !distance.ok
      ? distance.error === "zero"
        ? t("steps.extrude.distanceZero")
        : distance.error === "notPositive"
          ? t("steps.extrude.distanceRule")
          : quantityErrorText(t, distance, "length", usesDecimalComma(language))
      : (extraText ?? tooLarge ?? quietWhy ?? refHint?.text ?? extentHint(t, form.extent));
  const message: DialogMessage = { text, problem };
  const hasInput = state.profile !== null || state.face !== null;
  // Up to an object only the direction of the distance counts, and its row is not shown: its text is not a reason to keep OK off.
  const canConfirm = hasInput && reference === null && !repicking && (distance.ok || toObjectExtent) && state.extraErrors.length === 0 && tooLarge === null && state.invalid === null && !state.confirming;
  // The distance has the keyboard from the first moment, and again when another area or face is chosen (the click in the view took it away).
  const focusKey = state.profile ? `p:${state.profile.sketchId}:${state.profile.regionId}` : state.face ? `f:${state.face.body}:${state.face.face}` : "";

  const words = datumWords(t, doc);
  const stepBodies = targets.map((b) => b.id);
  const chosenTargets = state.operation === "newBody" ? [] : [...(state.target ? [state.target] : []), ...state.moreTargets];
  const targetOperation = state.operation === "newBody" ? "join" : state.operation;
  const lengthUnit = unitLabelOf(settings);
  const unitText = unitName(t, lengthUnitOf(settings));

  /** The cell of a field beyond the distance: the second column of a row is its own cell, the offset has a row of its own. */
  const extraCell = (key: ExtraKey): PairCell => {
    const angle = EXTRA_KIND[key] === "angle";
    const label = extraName(key);
    return {
      type: angle ? "angle" : "length",
      value: extras.texts[key] ?? "",
      onChange: (text: string) => command.setExtra(key, text),
      unit: angle ? "°" : lengthUnit,
      ariaLabel: t(angle ? "steps.extrude.angleLabel" : "steps.extrude.lengthLabel", { name: label, unit: unitText }),
      invalid: state.extraErrors.some((e) => e.key === key),
      // The name of the field is what a reader of the screen and the tooltip say; the row's name and the captions say it to the eye.
      tip: label,
      ...(scopeFor ? { names: { sign: key === "distance2" ? ("positive" as const) : ("any" as const), settings, decimalComma: comma, scope: scopeFor(key) } } : {}),
      testId: `extrude-${key === "startOffset" ? "start-offset" : key}`,
      decimal: comma ? ("comma" as const) : ("point" as const),
    };
  };
  const twoSides = form.extent === "twoSides";

  const regionsText = regionLabels.length > 0 ? [profileLabel ?? "", ...regionLabels] : [profileLabel ?? ""];

  const fields: FieldSpec[] = [
    // The input is a plain face (taken as it is) or the areas of a sketch (which are no reference of the document, so that field is made here).
    state.face
      ? geomPickField({
          id: "input",
          label: t("steps.extrude.faceTitle"),
          want: "face",
          chosen: hasInput && !repicking ? [faceLabel ?? ""] : [],
          emptyText: repicking ? t("steps.extrude.repickPrompt") : t("steps.extrude.profileNone"),
          tip: t("steps.extrude.faceSwitch"),
          testId: "extrude-face",
          ...(reference && !repicking
            ? {
                lost: {
                  onRepick: () => command.repick(),
                  kind: reference.kind,
                  tip: referenceTip(t, doc, reference),
                  ...(fieldText !== undefined ? { label: fieldText } : {}),
                },
              }
            : {}),
        })
      : {
          type: "pick",
          id: "input",
          label: t("steps.extrude.profile"),
          kind: "profile",
          multiple: true,
          chosen: hasInput && !repicking ? regionsText : [],
          emptyText: repicking ? t("steps.extrude.repickPrompt") : t("steps.extrude.profileNone"),
          ...(reference && !repicking
            ? {
                lost: {
                  onRepick: () => command.repick(),
                  kind: reference.kind,
                  tip: referenceTip(t, doc, reference),
                  ...(fieldText !== undefined ? { label: fieldText } : {}),
                },
              }
            : {}),
          // An existing step that starts from a sketch area keeps its sketch, so no hint about switching it then.
          tip: state.mode === "edit" ? t("steps.extrude.regionsTip") : t("steps.extrude.profileSwitch"),
          testId: "extrude-profile",
        },
    {
      type: "choice",
      id: "direction",
      label: t("steps.extrude.direction"),
      ariaLabel: t("steps.extrude.direction"),
      value: form.extent,
      onChange: (extent) => command.setExtent(extent as ExtrudeExtent),
      // The four words and the arrow button share the full width of the dialog (the row stands its name over them).
      dense: true,
      options: EXTENTS.map((extent) => {
        // A face input is extruded to one side or symmetrically; the other extents belong to a sketch input.
        const unavailable = faceInput && (extent === "twoSides" || extent === "toObject");
        return {
          value: extent,
          label: t(`steps.extrude.${EXTENT_KEY[extent]}`),
          testId: EXTENT_TEST_ID[extent],
          ...(unavailable ? { disabled: true, hint: t("steps.extrude.extentNeedsSketch") } : {}),
        };
      }),
      trailing: ({ focusPrimary }) => {
        const directed = hasDirection(form.extent);
        return (
          <Tip label={directed ? t("steps.extrude.flipTip") : t("steps.extrude.flipSymmetric")} align="start">
            <button
              type="button"
              aria-label={t("steps.extrude.flip")}
              aria-pressed={directed ? form.reversed : false}
              disabled={!directed}
              onClick={(event) => {
                command.flip();
                // A mouse click hands the keyboard back to the field (a key press stays on the button, as keyboard users expect).
                if (event.detail > 0) focusPrimary();
              }}
              data-testid="extrude-flip"
              className={cx(
                "relative inline-grid size-7 cursor-pointer place-items-center overflow-hidden rounded-ctl border border-line-strong bg-surface text-[15px]",
                "disabled:cursor-not-allowed disabled:opacity-45",
                directed && form.reversed ? "bg-primary-soft text-fg" : "text-muted hover:bg-surface-2 hover:text-fg disabled:hover:bg-surface disabled:hover:text-muted",
              )}
            >
              <Glyph name="flip" />
              {directed && form.reversed ? <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-[3px] bg-primary" /> : null}
            </button>
          </Tip>
        );
      },
    },
    // The captions of the two columns: only "two sides" has a second one, the room of the line is kept otherwise.
    { type: "columns", id: "sides", label: "", captions: [t("steps.extrude.columnSide1"), t("steps.extrude.columnSide2")], hidden: !twoSides },
    // The distance and, with two sides, the distance of the second side. Up to an object the size of the distance is not used (only its
    // direction counts): the row of the object takes its place, so neither of them leaves an empty row.
    {
      type: "pair",
      id: "distance",
      label: symmetric ? t("steps.extrude.thickness") : t("steps.extrude.distance"),
      first: {
        type: "length",
        value: form.text,
        onChange: (value: string) => command.setText(value),
        unit: lengthUnit,
        ariaLabel: t(symmetric ? "steps.extrude.thicknessLabel" : "steps.extrude.distanceLabel", { unit: unitText }),
        invalid,
        ...(scope ? { names: { sign: "nonZero" as const, settings, decimalComma: comma, scope } } : {}),
        primary: true,
        testId: "extrude-distance",
        decimal: comma ? ("comma" as const) : ("point" as const),
      },
      second: extraCell("distance2"),
      secondHidden: !twoSides,
      hidden: toObjectExtent,
      collapse: true,
    },
    {
      ...geomPickField({
        id: "toObject",
        label: t("steps.extrude.toObject"),
        want: "plane",
        chosen: chosenTexts([state.toObject ?? undefined], words),
        emptyText: t("steps.extrude.toObjectNone"),
        tip: t("steps.extrude.toObjectTip"),
        testId: "extrude-to-object-field",
        ...(state.toObject ? { onClear: () => command.setToObject(null) } : {}),
      }),
      hidden: !toObjectExtent,
      collapse: true,
    },
    // A face input has neither: that is known when the dialog opens and never changes, so the rows are not drawn.
    { type: "pair", id: "taper", label: extraName("taper"), first: extraCell("taper"), second: extraCell("taper2"), secondHidden: !twoSides, hidden: faceInput, collapse: true },
    // How far the taper can go: the slider and the line while it is the only taper, a line for each side with two sides (a knob on one
    // would ask the search of the other again at every step of it).
    ...(limit
      ? [
          limitRow(t, {
            id: "taper-limit",
            testId: "extrude-taper-limit",
            name: extraName("taper"),
            answers: limit.answers,
            format: limitFormat,
            value: limit.value,
            setText: (text: string) => command.setExtra("taper", text),
            slider: !twoSides,
            places: false,
            hot: limit.hot,
            onHover: limit.onHover,
            hidden: faceInput,
            collapse: true,
            ...(twoSides ? { lead: t("steps.extrude.columnSide1") } : {}),
          }),
        ]
      : []),
    ...(limit2
      ? [
          limitRow(t, {
            id: "taper2-limit",
            testId: "extrude-taper2-limit",
            name: extraName("taper2"),
            answers: limit2.answers,
            format: limitFormat,
            value: limit2.value,
            setText: (text: string) => command.setExtra("taper2", text),
            slider: false,
            places: false,
            hot: limit2.hot,
            onHover: limit2.onHover,
            hidden: faceInput || !twoSides,
            collapse: true,
            lead: t("steps.extrude.columnSide2"),
          }),
        ]
      : []),
    { id: "startOffset", label: extraName("startOffset"), ...extraCell("startOffset"), hidden: faceInput, collapse: true },
    {
      type: "operation",
      id: "operation",
      value: state.operation,
      onChange: (operation) => command.setOperation(operation),
      available: OPERATIONS,
      tips: { newBody: t("steps.extrude.newBodyTip"), join: t("steps.extrude.joinTip"), cut: t("steps.extrude.cutTip"), intersect: t("steps.extrude.intersectTip") },
      testIdPrefix: "extrude",
    },
    // The bodies are chosen for a join, a cut and an intersect; the row has its room from the start so nothing below it moves.
    {
      type: "targets",
      id: "targets",
      label: t(targetOperation === "join" ? "featureDialog.targets.labelJoin" : "featureDialog.targets.labelMany"),
      hidden: state.operation === "newBody",
      operation: targetOperation,
      ariaLabel: t("featureDialog.targets.label"),
      options: targets.map((b) => ({ id: b.id, name: b.name })),
      chosen: chosenTargets.filter((id) => stepBodies.includes(id)),
      onChange: (ids) => command.setTargets(ids),
      empty: { text: t("featureDialog.targets.none"), testId: "extrude-no-target" },
      testIdPrefix: "extrude-target",
    },
  ];

  return (
    <FeatureDialog
      id="extrude"
      title={t("steps.extrude.title")}
      glyph="fnExtrude"
      ariaLabel={t("steps.extrude.dialogLabel")}
      closeLabel={t("steps.extrude.close")}
      fields={fields}
      message={message}
      messageAfter="startOffset"
      messageReserve={[...messageReserve(t, comma), ...limitReserve(t, ["angle"], true, false, [t("steps.extrude.columnSide1"), t("steps.extrude.columnSide2")])]}
      newComponent={newComponent}
      focusKey={focusKey}
      canConfirm={canConfirm}
      confirming={state.confirming}
      pending={state.pending}
      mode={state.mode}
      onConfirm={() => command.confirm()}
      onCancel={() => command.cancel()}
    />
  );
}

/** The name of a field beyond the distance as the dialog shows it (the second side's length and taper name their side). */
function extraLabel(t: Translate, key: ExtraKey): string {
  switch (key) {
    case "taper":
      return t("steps.extrude.taper");
    case "distance2":
      return t("steps.extrude.distance2");
    case "taper2":
      return t("steps.extrude.taper2");
    case "startOffset":
      return t("steps.extrude.startOffset");
  }
}

/** The hint under the fields while nothing is wrong: what the extent does. */
function extentHint(t: Translate, extent: ExtrudeExtent): string {
  switch (extent) {
    case "oneSide":
      return t("steps.extrude.hintOneSide");
    case "symmetric":
      return t("steps.extrude.hintSymmetric");
    case "twoSides":
      return t("steps.extrude.hintTwoSides");
    case "toObject":
      return t("steps.extrude.hintToObject");
  }
}
