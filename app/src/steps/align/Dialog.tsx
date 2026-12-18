// The dialog of the align step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The bodies
// are chosen with clicks in the view, then what is aligned (a plane, an axis or a point: a face, an origin plane, a straight edge, a corner ...) and
// where it goes (the same kind), the direction where it matters, and whether the bodies are copied. Every row keeps its room, so nothing moves when
// the kind of "from" decides which words the rows have, or when a hint, a problem or a preview appears.
import { useMemo } from "react";
import type { GeomRef, HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { chosenTexts, FeatureDialog, FeatureDialogPanel, type DialogMessage, type FieldSpec, type PickFieldSpec, type PickKind } from "../../ui/feature-dialog/index.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { stepGeomWords, stepNameOf } from "../common/geom-words.ts";
import { failedProblem } from "../common/reference-problem.ts";
import { useNewComponent } from "../common/use-new-component.ts";
import { ALIGN_GLYPH } from "../move/spec.ts";
import { failureReserve, failureText, invalidFailure, invalidWords, isNotChosenYet, messageReserve, motionProblemsOf } from "../move/messages.ts";
import type { AlignCommand, AlignState } from "./command.ts";
import { alignWantOf, type AlignWant } from "./feature.ts";
import { alignTargetOf } from "./pick.ts";

export interface AlignPanelProps {
  command: AlignCommand;
  state: AlignState;
  doc: HalfCubeDocument;
  /** The names of the chosen bodies, in the order of the choice. */
  objectTexts: readonly string[];
}

const HINT_KEY = { plane: "hintPlane", axis: "hintAxis", point: "hintPoint" } as const satisfies Readonly<Record<AlignWant, string>>;
const UNSUITABLE_KEY = { plane: "unsuitablePlane", axis: "unsuitableAxis", point: "unsuitablePoint" } as const satisfies Readonly<Record<AlignWant, string>>;
const WANT_PICK: Readonly<Record<AlignWant, PickKind>> = { plane: "plane", axis: "axis", point: "point" };
/** Every kind of thing "from" can take: the view offers all of them while nothing is chosen. */
const ANY_GEOMETRY: readonly PickKind[] = ["plane", "face", "axis", "edge", "curve", "point", "vertex"];
const ACCEPTS: Readonly<Record<AlignWant, readonly PickKind[]>> = { plane: ["plane", "face"], axis: ["axis", "edge", "curve"], point: ["point", "vertex"] };

export function AlignPanel({ command, state, doc, objectTexts }: AlignPanelProps) {
  const { t, language } = useI18n();
  const newComponent = useNewComponent({ featureId: state.featureId, mode: state.mode, makesBody: state.copy, otherwise: "notCopy" });
  const comma = usesDecimalComma(language);
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, "align", failure, doc, comma) : invalidFailure(t, "align", state.invalid)), [t, failure, doc, comma, state.invalid]);

  const target = alignTargetOf(state);
  const words = stepGeomWords(t, doc);
  // What "from" is decides what "to" has to be, and the words of both rows.
  const want: AlignWant | null = state.from ? alignWantOf(doc, state.from) : null;

  // What a failed preview says about the bodies and the references.
  const problem = failedProblem(failure);
  const found = motionProblemsOf(problem, state.objects, { from: state.from, to: state.to }, doc);
  // When an earlier step ended a body, the lost fields say which body and which step; every other loss keeps the field's own sentence.
  const ended = endedBodyWords(t, doc, problem);
  const unsuitableText = found.unsuitable === null || want === null ? null : t(`steps.align.${UNSUITABLE_KEY[want]}`);

  const why = invalidWords(t, "align", state.invalid, doc);
  const quietWhy = isNotChosenYet(state.invalid) ? null : why;
  const message: DialogMessage = {
    // A lost reference is said once, at its field; one that is there but does not fit is said once, here, and its field stays as it is.
    text: quietWhy ?? unsuitableText ?? t(want === null ? "steps.align.hintNone" : `steps.align.${HINT_KEY[want]}`),
    problem: quietWhy !== null || unsuitableText !== null,
  };

  const geomPick = (id: "from" | "to", geom: GeomRef | null, set: (g: GeomRef | null) => void, kinds: readonly PickKind[], kind: PickKind): PickFieldSpec => ({
    type: "pick",
    id,
    label: t(`steps.align.${id}`),
    kind,
    accepts: kinds,
    chosen: chosenTexts([geom ?? undefined], words),
    emptyText: t(`steps.align.${id}None`),
    tip: t(`steps.align.${id}Tip`),
    testId: `align-${id}`,
    active: target === id,
    onActivate: () => command.activate(id),
    ...(geom ? { onClear: () => set(null) } : {}),
    ...(found.lost[id] && geom
      ? { lost: { onRepick: () => set(null), text: ended ?? t(found.lost[id] === "ambiguous" ? `steps.align.${id}Ambiguous` : `steps.align.${id}Lost`), kind: found.lost[id] === "ambiguous" ? ("ambiguous" as const) : ("lost" as const) } }
      : {}),
  });

  const stepsOfProblem = (problem?.refs ?? []).map((id) => stepNameOf(t, doc, id)).join(", ");
  const fields: FieldSpec[] = [
    {
      type: "pick",
      id: "objects",
      label: t("steps.align.objects"),
      kind: "body",
      multiple: true,
      chosen: objectTexts,
      emptyText: t("steps.align.objectsNone"),
      tip: t("steps.align.objectsTip"),
      testId: "align-objects",
      active: target === "objects",
      onActivate: () => command.activate("objects"),
      ...(state.objects.length > 0 ? { onClear: () => command.clearObjects() } : {}),
      ...(found.objectsLost ? { lost: { onRepick: () => command.clearObjects(), text: ended ?? t("steps.align.objectsLost", { step: stepsOfProblem }), kind: "lost" as const } } : {}),
    },
    geomPick("from", state.from, (g) => command.setFrom(g), want === null ? ANY_GEOMETRY : ACCEPTS[want], want === null ? "plane" : WANT_PICK[want]),
    geomPick("to", state.to, (g) => command.setTo(g), want === null ? ANY_GEOMETRY : ACCEPTS[want], want === null ? "plane" : WANT_PICK[want]),
    {
      type: "check",
      id: "flip",
      label: t("steps.align.flipLabel"),
      text: t(want === "axis" ? "steps.align.flipAxis" : "steps.align.flipPlane"),
      checked: state.flip,
      onChange: (checked) => command.setFlip(checked),
      tip: t(want === "axis" ? "steps.align.flipAxisTip" : "steps.align.flipPlaneTip"),
      testId: "align-flip",
      // A point has no direction; the row keeps its room until "from" is chosen.
      hidden: want === null || want === "point",
    },
    {
      type: "check",
      id: "copy",
      label: t("steps.align.copyLabel"),
      text: t("steps.align.copy"),
      checked: state.copy,
      onChange: (checked) => command.setCopy(checked),
      tip: t("steps.align.copyTip"),
      testId: "align-copy",
    },
  ];

  const canConfirm = state.invalid === null && !state.confirming;
  const focusKey = `${state.objects.length > 0}|${want ?? ""}`;

  return (
    <FeatureDialogPanel id="align" failure={notice} failureReserve={failureReserve(t, "align")}>
      <FeatureDialog
        id="align"
        title={t("steps.align.title")}
        glyph={ALIGN_GLYPH}
        ariaLabel={t("steps.align.dialogLabel")}
        closeLabel={t("steps.align.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t, "align", comma)}
        messageAfter="copy"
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
