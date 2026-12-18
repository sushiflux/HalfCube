// The dialog of the split body step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The body
// and the tools are chosen with clicks in the view (the row that is lit takes the next click, or the user aims it by clicking a row); the choice "Werkzeug
// ist" says whether a click on a face takes the face or its whole body; "Flächen verlängern" extends face tools. Every row has its room from the start,
// so nothing moves when a hint, a problem or a preview appears.
import { useMemo } from "react";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { FeatureDialog, FeatureDialogPanel, type DialogMessage, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import { bodyNameOf, stepGeomWords } from "../common/geom-words.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { failedProblem, namesObjectSteps, namesReferenceSteps } from "../common/reference-problem.ts";
import { useNewComponent } from "../common/use-new-component.ts";
import type { SplitCommand, SplitState } from "../split-common/command.ts";
import { failureReserve, failureText, invalidWords, lostField } from "../split-common/messages.ts";
import { toolRefs, toolTexts } from "../split-common/tools.ts";
import { messageReserve } from "./messages.ts";
import { SPLIT_BODY_GLYPH, SPLIT_BODY_TOOL_KINDS, type SplitBodyDraft, type SplitBodyTarget, type SplitBodyToolKind } from "./spec.ts";
import type { SplitBodyFeature } from "../../document/types.ts";

export type SplitBodyCommand = SplitCommand<SplitBodyDraft, SplitBodyFeature, SplitBodyTarget>;
export type SplitBodyState = SplitState<SplitBodyDraft, SplitBodyTarget>;

export interface SplitBodyPanelProps {
  command: SplitBodyCommand;
  state: SplitBodyState;
  doc: HalfCubeDocument;
}

const KIND_KEY: Readonly<Record<SplitBodyToolKind, "toolKindSurface" | "toolKindBody">> = { surface: "toolKindSurface", body: "toolKindBody" };
const KIND_TIP_KEY: Readonly<Record<SplitBodyToolKind, "toolKindSurfaceTip" | "toolKindBodyTip">> = { surface: "toolKindSurfaceTip", body: "toolKindBodyTip" };

export function SplitBodyPanel({ command, state, doc }: SplitBodyPanelProps) {
  const { t, language } = useI18n();
  const newComponent = useNewComponent({ featureId: state.featureId, mode: state.mode, makesBody: true, pieces: true });
  const comma = usesDecimalComma(language);
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, "splitBody", failure, doc, comma) : null), [t, failure, doc, comma]);
  const draft = state.draft;
  if (!draft) return null;

  // What a failed step says about the references: a lost or ambiguous tool face, a failed step the body or a tool stands on.
  const problem = failedProblem(failure);
  const named = lostField(problem, ["tools"] as const);
  // A step that ended the body of a reference (body_ended): the sentence names the body and that step, for whichever field it is lost.
  const ended = endedBodyWords(t, doc, problem);
  const bodyGone = draft.body !== null && namesObjectSteps(problem, [draft.body], doc);
  const toolBodies = draft.tools.flatMap((tool) => (tool.kind === "body" ? [tool.body] : []));
  const toolsUpstream = !bodyGone && (namesObjectSteps(problem, toolBodies, doc) || namesReferenceSteps(problem, draft.tools.flatMap(toolRefs), doc));
  const toolsGone = toolsUpstream ? "lost" : named?.kind === "lost" || named?.kind === "ambiguous" ? named.kind : null;
  const misfit = named?.kind === "unsuitable" ? t("steps.splitBody.toolsUnsuitable") : null;

  const why = invalidWords(t, "splitBody", state.invalid, doc);
  const ready = draft.body !== null && draft.tools.length > 0;
  const message: DialogMessage = {
    // Lost references are said once, at their field.
    text: why ?? misfit ?? (ready ? t("steps.splitBody.hint", { pieces: state.pieces }) : t("steps.splitBody.hintEmpty")),
    problem: why !== null || misfit !== null,
  };

  const words = stepGeomWords(t, doc);
  const fields: FieldSpec[] = [
    {
      type: "pick",
      id: "body",
      label: t("steps.splitBody.body"),
      kind: "body",
      accepts: ["face", "body"],
      chosen: draft.body === null ? [] : [bodyNameOf(t, doc, draft.body)],
      emptyText: t("steps.splitBody.bodyNone"),
      tip: t("steps.splitBody.bodyTip"),
      testId: "splitBody-body",
      active: state.active === "body",
      onActivate: () => command.setActive("body"),
      ...(draft.body !== null ? { onClear: () => command.update({ body: null }, "body") } : {}),
      ...(bodyGone ? { lost: { onRepick: () => command.update({ body: null }, "body"), kind: "lost" as const, text: ended ?? t("steps.splitBody.bodyLost") } } : {}),
    },
    {
      type: "choice",
      id: "toolKind",
      label: t("steps.splitBody.toolKind"),
      ariaLabel: t("steps.splitBody.toolKind"),
      value: draft.toolKind,
      onChange: (value: string) => command.update({ toolKind: value as SplitBodyToolKind }, "tools"),
      options: SPLIT_BODY_TOOL_KINDS.map((kind) => ({ value: kind, label: t(`steps.splitBody.${KIND_KEY[kind]}`), tip: t(`steps.splitBody.${KIND_TIP_KEY[kind]}`), testId: `splitBody-toolKind-${kind}` })),
    },
    {
      type: "pick",
      id: "tools",
      label: t("steps.splitBody.tools"),
      kind: draft.toolKind === "body" ? "body" : "plane",
      accepts: draft.toolKind === "body" ? ["face", "body"] : ["plane", "face"],
      multiple: true,
      chosen: draft.tools.flatMap((tool) => toolTexts(tool, words)),
      emptyText: t("steps.splitBody.toolsNone"),
      tip: t("steps.splitBody.toolsTip"),
      testId: "splitBody-tools",
      active: state.active === "tools",
      onActivate: () => command.setActive("tools"),
      ...(draft.tools.length > 0 ? { onClear: () => command.update({ tools: [] }, "tools") } : {}),
      ...(toolsGone
        ? { lost: { onRepick: () => command.update({ tools: [] }, "tools"), kind: toolsGone, text: ended ?? t(toolsGone === "ambiguous" ? "steps.splitBody.toolsAmbiguous" : "steps.splitBody.toolsLost") } }
        : {}),
    },
    {
      type: "check",
      id: "extendTool",
      label: "",
      text: t("steps.splitBody.extendTool"),
      checked: draft.extendTool,
      onChange: (checked: boolean) => command.update({ extendTool: checked }),
      tip: t("steps.splitBody.extendToolTip"),
      testId: "splitBody-extend",
    },
  ];

  const canConfirm = ready && state.invalid === null && !state.confirming;
  const focusKey = `${draft.body ?? ""}|${draft.tools.length}`;

  return (
    <FeatureDialogPanel id="splitBody" failure={notice} failureReserve={failureReserve(t, "splitBody")}>
      <FeatureDialog
        id="splitBody"
        title={t("steps.splitBody.title")}
        glyph={SPLIT_BODY_GLYPH}
        ariaLabel={t("steps.splitBody.dialogLabel")}
        closeLabel={t("steps.splitBody.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t)}
        messageAfter="extendTool"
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
