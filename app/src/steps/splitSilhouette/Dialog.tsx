// The dialog of the silhouette split step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The
// choice "Teilen" says whether chosen faces or every face of a body are split; the faces (or the body) and the view direction are chosen with clicks in
// the view (the row that is lit takes the next click, or the user aims it by clicking a row). Every row has its room from the start, so nothing moves
// when a hint, a problem or a preview appears; only the switch of the scope changes the rows on purpose (the faces row and the body row trade places).
import { useMemo } from "react";
import type { HalfCubeDocument, SplitSilhouetteFeature } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { chosenTexts, DIRECTION_PICK_KINDS, FeatureDialog, FeatureDialogPanel, geomPickField, type DialogMessage, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import { bodyNameOf, stepGeomWords } from "../common/geom-words.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { failedProblem, namesObjectSteps, namesReferenceSteps } from "../common/reference-problem.ts";
import type { SplitCommand, SplitState } from "../split-common/command.ts";
import { failureReserve, failureText, invalidWords, lostField } from "../split-common/messages.ts";
import { messageReserve } from "./messages.ts";
import { SILHOUETTE_SCOPES, SPLIT_SILHOUETTE_GLYPH, type SilhouetteScope, type SplitSilhouetteDraft, type SplitSilhouetteTarget } from "./spec.ts";

export type SplitSilhouetteCommand = SplitCommand<SplitSilhouetteDraft, SplitSilhouetteFeature, SplitSilhouetteTarget>;
export type SplitSilhouetteState = SplitState<SplitSilhouetteDraft, SplitSilhouetteTarget>;

export interface SplitSilhouettePanelProps {
  command: SplitSilhouetteCommand;
  state: SplitSilhouetteState;
  doc: HalfCubeDocument;
}

const SCOPE_KEY: Readonly<Record<SilhouetteScope, "scopeFaces" | "scopeBody">> = { faces: "scopeFaces", body: "scopeBody" };
const SCOPE_TIP_KEY: Readonly<Record<SilhouetteScope, "scopeFacesTip" | "scopeBodyTip">> = { faces: "scopeFacesTip", body: "scopeBodyTip" };

export function SplitSilhouettePanel({ command, state, doc }: SplitSilhouettePanelProps) {
  const { t, language } = useI18n();
  const comma = language === "de";
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, "splitSilhouette", failure, doc, comma) : null), [t, failure, doc, comma]);
  const draft = state.draft;
  if (!draft) return null;
  const byBody = draft.scope === "body";

  // What a failed step says about the references: which field it names, and whether it is lost, ambiguous or just does not fit.
  const problem = failedProblem(failure);
  const named = lostField(problem, ["faces", "direction"] as const);
  const gone = (field: "faces" | "direction") => (named?.field === field && (named.kind === "lost" || named.kind === "ambiguous") ? named.kind : null);
  // A step that ended the body of a reference (body_ended): the sentence names the body and that step, for whichever field it is lost.
  const ended = endedBodyWords(t, doc, problem);
  const body = byBody ? draft.body : (draft.faces[0]?.body ?? null);
  const targetUpstream = body !== null && namesObjectSteps(problem, [body], doc);
  const directionUpstream = !targetUpstream && namesReferenceSteps(problem, [draft.direction], doc);
  const facesGone = !byBody && targetUpstream ? "lost" : gone("faces");
  const directionGone = directionUpstream ? "lost" : gone("direction");
  const misfit = named?.field === "direction" && named.kind === "unsuitable" ? t("steps.splitSilhouette.directionUnsuitable") : null;

  const why = invalidWords(t, "splitSilhouette", state.invalid, doc);
  const message: DialogMessage = {
    // Lost references are said once, at their field.
    text: why ?? misfit ?? t(state.invalid === null ? "steps.splitSilhouette.hint" : "steps.splitSilhouette.hintEmpty"),
    problem: why !== null || misfit !== null,
  };

  const words = stepGeomWords(t, doc);
  const fields: FieldSpec[] = [
    {
      type: "choice",
      id: "scope",
      label: t("steps.splitSilhouette.scope"),
      ariaLabel: t("steps.splitSilhouette.scope"),
      value: draft.scope,
      // The body of the chosen faces is the one a switch to the whole body starts with.
      onChange: (value: string) => command.update(value === "body" && draft.body === null ? { scope: "body", body: draft.faces[0]?.body ?? null } : { scope: value as SilhouetteScope }, "target"),
      options: SILHOUETTE_SCOPES.map((scope) => ({ value: scope, label: t(`steps.splitSilhouette.${SCOPE_KEY[scope]}`), tip: t(`steps.splitSilhouette.${SCOPE_TIP_KEY[scope]}`), testId: `splitSilhouette-scope-${scope}` })),
    },
    {
      ...geomPickField({
        id: "faces",
        label: t("steps.splitSilhouette.faces"),
        want: "face",
        multiple: true,
        chosen: draft.faces.map((f) => t("steps.splitSilhouette.faceChosen", { body: bodyNameOf(t, doc, f.body) })),
        emptyText: t("steps.splitSilhouette.facesNone"),
        tip: t("steps.splitSilhouette.facesTip"),
        testId: "splitSilhouette-faces",
        hidden: byBody,
        collapse: true,
        ...(draft.faces.length > 0 ? { onClear: () => command.update({ faces: [] }, "target") } : {}),
        ...(facesGone ? { lost: { onRepick: () => command.update({ faces: [] }, "target"), kind: facesGone, text: ended ?? t(facesGone === "ambiguous" ? "steps.splitSilhouette.facesAmbiguous" : "steps.splitSilhouette.facesLost") } } : {}),
      }),
      active: state.active === "target",
      onActivate: () => command.setActive("target"),
    },
    {
      type: "pick",
      id: "body",
      label: t("steps.splitSilhouette.body"),
      kind: "body",
      accepts: ["face", "body"],
      chosen: draft.body === null ? [] : [bodyNameOf(t, doc, draft.body)],
      emptyText: t("steps.splitSilhouette.bodyNone"),
      tip: t("steps.splitSilhouette.bodyTip"),
      testId: "splitSilhouette-body",
      hidden: !byBody,
      collapse: true,
      active: state.active === "target",
      onActivate: () => command.setActive("target"),
      ...(draft.body !== null ? { onClear: () => command.update({ body: null }, "target") } : {}),
      ...(byBody && targetUpstream ? { lost: { onRepick: () => command.update({ body: null }, "target"), kind: "lost" as const, text: ended ?? t("steps.splitSilhouette.bodyLost") } } : {}),
    },
    {
      ...geomPickField({
        id: "direction",
        label: t("steps.splitSilhouette.direction"),
        want: "plane",
        accepts: DIRECTION_PICK_KINDS,
        chosen: chosenTexts([draft.direction ?? undefined], words),
        emptyText: t("steps.splitSilhouette.directionNone"),
        tip: t("steps.splitSilhouette.directionTip"),
        testId: "splitSilhouette-direction",
        ...(draft.direction ? { onClear: () => command.update({ direction: null }, "direction") } : {}),
        ...(directionGone
          ? {
              lost: {
                onRepick: () => command.update({ direction: null }, "direction"),
                kind: directionGone,
                text: ended ?? t(directionGone === "ambiguous" ? "steps.splitSilhouette.directionAmbiguous" : "steps.splitSilhouette.directionLost"),
              },
            }
          : {}),
      }),
      active: state.active === "direction",
      onActivate: () => command.setActive("direction"),
    },
  ];

  const canConfirm = state.invalid === null && !state.confirming;
  const focusKey = `${draft.scope}|${draft.faces.length}|${draft.body ?? ""}`;

  return (
    <FeatureDialogPanel id="splitSilhouette" failure={notice} failureReserve={failureReserve(t, "splitSilhouette")}>
      <FeatureDialog
        id="splitSilhouette"
        title={t("steps.splitSilhouette.title")}
        glyph={SPLIT_SILHOUETTE_GLYPH}
        ariaLabel={t("steps.splitSilhouette.dialogLabel")}
        closeLabel={t("steps.splitSilhouette.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t)}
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
