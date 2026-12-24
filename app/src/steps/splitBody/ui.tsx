// The split body command in the main window: everything that wires it to the window. Its start from the toolbar (the body that is selected, or the
// body of a selected face, is what it starts with), the choice of the body and the tools with clicks in the 3D view, what is chosen marked in the
// view, Esc, and the dialog. The window itself only knows "a function command is running" (steps/ui-types.ts).
//
// What a click means follows the row that is lit: for the body a face or a body chooses the body; for the tools a click on a face takes that face (or,
// with "Werkzeug ist: Körper", its whole body), a click on an origin or construction plane takes the plane; a chosen tool is taken out again by
// clicking it once more (split-common/tools.ts).
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { usePreviewPickable } from "../common/use-preview-pick.ts";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { SplitCommand, type CommittedStep } from "../split-common/command.ts";
import { bodyToolOf, shownToolEntities, surfaceToolOf, toggledTools, type ToolRefusal } from "../split-common/tools.ts";
import { SplitBodyPanel } from "./Dialog.tsx";
import { SPLIT_BODY_GLYPH } from "./spec.ts";
import { commandKind, defaultDraft, hostOf } from "./start.ts";

const REFUSAL_KEY: Readonly<Record<ToolRefusal, "toolWrongKind" | "toolNotPlane" | "toolUnknown" | "toolSelfBody">> = {
  wrongKind: "toolWrongKind",
  notPlane: "toolNotPlane",
  unknown: "toolUnknown",
  selfBody: "toolSelfBody",
  otherSketch: "toolWrongKind",
};

function useSplitBodyStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, viewport, viewportRef, editor, viewSelectionRef, showStatus, endModes, selectStep } = ctx;

  const command = useMemo(() => {
    // The names of a new step and of its pieces follow the language at the moment they are made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.splitBody.stepName", { n }), body: (n) => featureNames(i18n.getState().t).body(n) });
    return new SplitCommand(commandKind(host), "body", {}, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  useEffect(() => {
    command.configure({ onCommitted });
  }, [command, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";
  // Further tools are chosen while the preview shows the pieces; a click on a piece says why it is no tool.
  usePreviewPickable(viewport, running);

  const hasBody = modelView.bodies.some((b) => !b.preview && b.faces.length > 0);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.splitBody.noBody") : null;

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    // The body that is selected in the view (a body itself, or the body of a face) is what the dialog opens with.
    const offered = bodiesBefore(doc, null, model.document.activeComponent);
    const body = viewSelectionRef.current.flatMap((e: EntityRef) => (e.kind === "body" || e.kind === "face" ? [e.bodyId] : [])).find((id) => offered.includes(id)) ?? null;
    command.begin(defaultDraft(body));
  }, [editor, command, endModes, viewSelectionRef, doc, model]);

  const open = useCallback(
    (featureId: string, repick: boolean) => {
      if (editor || command.active) return;
      endModes();
      command.edit(featureId, { repick });
    },
    [editor, command, endModes],
  );
  const edit = useCallback((featureId: string) => open(featureId, false), [open]);
  const repick = useCallback((featureId: string) => open(featureId, true), [open]);

  // ---- the 3D view: what a click means for the row that is lit, what is chosen ----------------------------------------------------

  const world = useRef({ bodies: modelView.bodies, doc });
  useEffect(() => {
    world.current = { bodies: modelView.bodies, doc };
  }, [modelView.bodies, doc]);
  const target = state.active;
  const toolKind = state.draft?.toolKind ?? "surface";
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds(target === "body" || toolKind === "body" ? ["face", "body"] : ["face", "plane", "construction"]);
    const warn = (key: Parameters<typeof t>[0]) => showStatus({ text: t(key), tone: "warning" });
    const off = viewport.on("pick", (hit) => {
      if (!hit) return;
      const ref: EntityRef = hit.ref;
      const now = command.getState();
      const draft = now.draft;
      if (!draft) return;
      const offered = bodiesBefore(world.current.doc, now.mode === "edit" ? now.featureId : null, model.document.activeComponent);
      if (now.active === "body") {
        if (ref.kind !== "face" && ref.kind !== "body") {
          warn("steps.splitBody.bodyWrongKind");
          return;
        }
        // Only a body that a step before this one makes can be split (a piece the preview shows is made by this step).
        if (!offered.includes(ref.bodyId)) {
          warn("steps.splitBody.bodyNotBefore");
          return;
        }
        // A body tool that is the new body cannot split it any more: it leaves the tools.
        const tools = draft.tools.filter((tool) => tool.kind !== "body" || tool.body !== ref.bodyId);
        command.update({ body: ref.bodyId, tools }, "tools");
        return;
      }
      const picked =
        draft.toolKind === "body"
          ? bodyToolOf(ref, draft.body)
          : ref.kind === "face" && world.current.bodies.find((b) => b.id === ref.bodyId)?.preview
            ? // A face of a body the preview shows split has the name of a piece; the step stores the names of the body before it.
              ("previewFace" as const)
            : surfaceToolOf(ref, { bodies: world.current.bodies, timeline: world.current.doc.timeline }, now.featureId);
      if (picked === "previewFace") {
        warn("steps.splitBody.toolPreviewFace");
        return;
      }
      if ("refusal" in picked) {
        warn(`steps.splitBody.${REFUSAL_KEY[picked.refusal]}`);
        return;
      }
      if (picked.tool.kind === "body" && !offered.includes(picked.tool.body)) {
        warn("steps.splitBody.toolBodyNotBefore");
        return;
      }
      command.update({ tools: toggledTools(draft.tools, picked.tool).tools });
    });
    return () => {
      off();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, target, toolKind, command, showStatus, t, model]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it.
  const draft = state.draft;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running || !draft) return;
    const marked: EntityRef[] = draft.body === null ? [] : [{ kind: "body", bodyId: draft.body }];
    marked.push(...shownToolEntities(draft.tools, modelView.bodies));
    view.setSelection(marked);
  }, [viewportRef, running, draft, modelView.bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const hint = !draft ? null : draft.body === null ? "steps.splitBody.pickHintBody" : draft.tools.length === 0 ? "steps.splitBody.pickHintTools" : null;
  const overlay = running ? (
    <>
      {hint !== null ? <PickHint testId="splitBody-pick-hint" glyph={SPLIT_BODY_GLYPH} text={t(hint)} keyLabel={t("steps.splitBody.pickHintKey")} /> : null}
      <SplitBodyPanel command={command} state={state} doc={doc} />
    </>
  ) : null;

  return {
    type: "splitBody",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    repick,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "splitBody" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "splitBody", useCommand: useSplitBodyStep });
