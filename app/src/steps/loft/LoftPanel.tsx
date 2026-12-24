// The dialog of the loft step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The
// sections and their start points are chosen with clicks in the view (the sections in the order of the clicks), then whether the faces are
// straight and whether the loft closes, the guide (free, rails, a centre line) with its curves, and the result ("new body", "join", "cut",
// "intersect") with the bodies it works on. Every row has its room from the start, so nothing moves when a hint, a problem or a guide appears.
import { useMemo } from "react";
import { useNewStepComponent } from "../common/new-step-component.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FeatureOperation, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import { stepGeomWords } from "../common/geom-words.ts";
import { chainTexts } from "../common/chain-pick.ts";
import type { LoftCommand, LoftState } from "./loft-command.ts";
import { LOFT_MAX_RAILS, type LoftGuide } from "./loft-feature.ts";
import { failureText, messageReserve, invalidWords } from "./loft-messages.ts";
import { failureReserve } from "../common/message-reserve.ts";
import { useNewComponent } from "../common/use-new-component.ts";

export interface LoftPanelProps {
  command: LoftCommand;
  state: LoftState;
  doc: HalfCubeDocument;
  /** The text of each section ("1 · Fläche 2 · Skizze1", "3 · Punkt · Ecke · Körper1"), in order. */
  sectionTexts: readonly string[];
  /** The text of each start point set ("1 · Skizze1 · sq2"), in the order of the sections. */
  startTexts: readonly string[];
}

const OPERATIONS: readonly FeatureOperation[] = ["newBody", "join", "cut", "intersect"];
const GUIDES: readonly LoftGuide[] = ["none", "rails", "centreLine"];
const GUIDE_KEY = { none: "guideNone", rails: "guideRails", centreLine: "guideCentreLine" } as const satisfies Readonly<Record<LoftGuide, string>>;

export function LoftPanel({ command, state, doc, sectionTexts, startTexts }: LoftPanelProps) {
  const { t, language } = useI18n();
  const newIn = useNewStepComponent();
  const newComponent = useNewComponent({ featureId: state.featureId, mode: state.mode, makesBody: state.operation === "newBody" });
  const comma = usesDecimalComma(language);
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const guide = state.guide;

  const why = invalidWords(t, state.invalid, doc);
  const code = failure?.kind === "preview" || failure?.kind === "rejected" ? failure.problem.code : null;
  const sectionsLost = code === "profile_not_found";
  // Too few sections, a rail or a centre line not chosen yet: that is what the pick fields say; it is not a problem to scold about.
  const quiet = state.invalid?.kind === "fewSections" || state.invalid?.kind === "noRail" || state.invalid?.kind === "noCentreLine";
  const loudWhy = quiet ? null : why;
  const hint = guide === "rails" ? t("steps.loft.hintRails") : guide === "centreLine" ? t("steps.loft.hintCentreLine") : t("steps.loft.hint");
  // A lost reference is said once, at its field (red, with "Neu wählen"); the message line keeps its hint.
  const message: DialogMessage = { text: loudWhy ?? hint, problem: loudWhy !== null };

  const offered = bodiesBefore(doc, state.mode === "edit" ? state.featureId : null, newIn);
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;
  const targetOperation = state.operation === "newBody" ? "join" : state.operation;
  const words = stepGeomWords(t, doc);
  const railField = (index: number): FieldSpec => {
    const rail = state.rails[index] ?? [];
    return geomPickField({
      id: `rail${index + 1}`,
      label: t("steps.loft.rail", { n: index + 1 }),
      want: "curve",
      multiple: true,
      chosen: chainTexts(rail, words),
      emptyText: t("steps.loft.railNone"),
      tip: t("steps.loft.railTip"),
      testId: `loft-rail${index + 1}`,
      // The rails belong to the guide mode "Schienen": another mode has no rail rows at all (a deliberate switch of the layout, so they take no room).
      hidden: guide !== "rails" || index >= state.rails.length,
      collapse: true,
      ...(rail.length > 0 || index > 0 ? { onClear: () => command.clearRail(index) } : {}),
    });
  };

  const fields: FieldSpec[] = [
    {
      type: "pick",
      id: "sections",
      label: t("steps.loft.sections"),
      kind: "profile",
      accepts: ["profile", "vertex", "point"],
      multiple: true,
      chosen: sectionTexts,
      emptyText: t("steps.loft.sectionsNone"),
      tip: t("steps.loft.sectionsTip"),
      testId: "loft-sections",
      ...(state.sections.length > 0 ? { onClear: () => command.clearSections() } : {}),
      ...(sectionsLost ? { lost: { onRepick: () => command.clearSections(), text: t("steps.loft.sectionsLost"), kind: "lost" as const } } : {}),
    },
    {
      type: "pick",
      id: "starts",
      label: t("steps.loft.starts"),
      kind: "curve",
      multiple: true,
      chosen: startTexts,
      emptyText: t("steps.loft.startsNone"),
      tip: t("steps.loft.startsTip"),
      testId: "loft-starts",
      ...(startTexts.length > 0 ? { onClear: () => command.clearStarts() } : {}),
    },
    { type: "check", id: "ruled", label: t("steps.loft.ruled"), text: t("steps.loft.ruledText"), checked: state.ruled, onChange: (v) => command.setRuled(v), testId: "loft-ruled" },
    { type: "check", id: "closed", label: t("steps.loft.closed"), text: t("steps.loft.closedText"), checked: state.closed, onChange: (v) => command.setClosed(v), testId: "loft-closed" },
    {
      type: "choice",
      id: "guide",
      label: t("steps.loft.guide"),
      ariaLabel: t("steps.loft.guide"),
      value: guide,
      onChange: (value) => command.setGuide(value as LoftGuide),
      options: GUIDES.map((g) => ({ value: g, label: t(`steps.loft.${GUIDE_KEY[g]}`), testId: `loft-guide-${g}` })),
    },
    {
      type: "choice",
      id: "activeRail",
      label: t("steps.loft.activeRail"),
      ariaLabel: t("steps.loft.activeRail"),
      hidden: guide !== "rails",
      collapse: true,
      value: String(state.activeRail),
      onChange: (value) => command.setActiveRail(Number(value)),
      options: Array.from({ length: LOFT_MAX_RAILS }, (_, i) => ({ value: String(i), label: t("steps.loft.rail", { n: i + 1 }), testId: `loft-active-rail${i + 1}` })),
    },
    guide === "centreLine"
      ? geomPickField({
          id: "rail1",
          label: t("steps.loft.centreLine"),
          want: "curve",
          multiple: true,
          chosen: chainTexts(state.centreLine, words),
          emptyText: t("steps.loft.centreLineNone"),
          tip: t("steps.loft.centreLineTip"),
          testId: "loft-centre-line",
          hidden: false,
          ...(state.centreLine.length > 0 ? { onClear: () => command.clearCentreLine() } : {}),
        })
      : railField(0),
    railField(1),
    {
      type: "operation",
      id: "operation",
      value: state.operation,
      onChange: (operation) => command.setOperation(operation, offered),
      available: OPERATIONS,
      tips: { newBody: t("steps.loft.newBodyTip"), join: t("steps.loft.joinTip"), cut: t("steps.loft.cutTip"), intersect: t("steps.loft.intersectTip") },
      testIdPrefix: "loft",
    },
    {
      type: "targets",
      id: "targets",
      label: t(targetOperation === "join" ? "featureDialog.targets.labelJoin" : "featureDialog.targets.labelMany"),
      hidden: state.operation === "newBody",
      operation: targetOperation,
      ariaLabel: t("featureDialog.targets.label"),
      options: offered.map((id) => ({ id, name: bodyName(id) })),
      chosen: state.targets,
      onChange: (ids) => command.setTargets(ids),
      empty: { text: t("featureDialog.targets.none"), testId: "loft-no-target" },
      testIdPrefix: "loft-target",
    },
  ];

  const canConfirm = state.invalid === null && !state.confirming;
  const focusKey = `${state.sections.length}|${guide}`;

  return (
    <FeatureDialogPanel id="loft" failure={notice} failureReserve={failureReserve(t, "loft")}>
      <FeatureDialog
        id="loft"
        title={t("steps.loft.title")}
        glyph="fnLoft"
        ariaLabel={t("steps.loft.dialogLabel")}
        closeLabel={t("steps.loft.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t)}
        messageAfter="rail2"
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
