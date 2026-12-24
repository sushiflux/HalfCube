// The remove command in the main window: everything that wires it to the window. Its start from the toolbar (the bodies that are selected are what it
// starts with), the choice of bodies by clicks in the 3D view, the chosen bodies marked in the view, Esc, and the dialog. The window itself only knows
// "a function command is running" (steps/ui-types.ts).
//
// This module also carries the two tools next to "Entfernen" that are no step kind of their own, because only a step UI module has the window's
// selection, the question dialog and the status line: "Löschen" (use-delete.tsx) and "Alle berechnen". The toolbar tools (screens/main/toolbar/
// delete.ts) find them by the guard of tools.ts.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { i18n } from "../../i18n/runtime.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { defineStepUi, type StepUiContext } from "../ui-types.ts";
import { RemoveCommand, type CommittedStep } from "./command.ts";
import { RemovePanel } from "./Dialog.tsx";
import { hostOf } from "./start.ts";
import { REMOVE_GLYPH } from "./spec.ts";
import { bodiesOfSelection } from "./selection.ts";
import { summaryOf } from "./recompute.ts";
import type { RemoveStepUi } from "./tools.ts";
import { useDeleteBodies } from "./use-delete.tsx";

function useRemoveStep(ctx: StepUiContext): RemoveStepUi {
  const { model, workspace, doc, engineReady, t, viewport, viewportRef, editor, viewSelectionRef, showStatus, runCommand, endModes, selectStep } = ctx;

  const command = useMemo(() => {
    // The names of new steps follow the language at the moment they are made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.remove.stepName", { n }) });
    return new RemoveCommand(host, {}, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, null), [selectStep]);
  useEffect(() => {
    command.configure({ onCommitted });
  }, [command, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";

  const hasBody = doc.components.some((c) => c.bodies.length > 0);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.remove.noBody") : null;

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    command.begin(bodiesOfSelection(viewSelectionRef.current, model.document.getSnapshot()).filter((b) => bodiesBefore(model.document.getSnapshot(), null, model.document.activeComponent).includes(b)));
  }, [editor, command, endModes, viewSelectionRef, model]);

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      command.edit(featureId);
    },
    [editor, command, endModes],
  );

  // The bodies are chosen with clicks: a click on a chosen body takes it out, another body joins it.
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds(["body"]);
    const off = viewport.on("pick", (hit) => {
      if (!hit || hit.ref.kind !== "body") return;
      command.toggleBody(hit.ref.bodyId);
    });
    return () => {
      off();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, command]);

  // What is chosen is marked in the view (the selection look).
  const { bodies } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const marked: EntityRef[] = bodies.map((bodyId) => ({ kind: "body", bodyId }));
    view.setSelection(marked);
  }, [viewportRef, running, bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  // ---- Löschen -----------------------------------------------------------------------------------------------------------------------
  const deleteBodies = useDeleteBodies(ctx);
  const deleteSelected = useCallback(() => {
    if (running) return;
    endModes();
    void deleteBodies();
  }, [running, endModes, deleteBodies]);
  const deleteUnavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody ? t("steps.remove.noBody") : null;

  // ---- Alle berechnen -----------------------------------------------------------------------------------------------------------------
  const hasStep = doc.timeline.length > 0;
  const recomputeAll = useCallback(() => {
    if (running) return;
    endModes();
    void (async () => {
      showStatus({ text: t("steps.remove.recomputeBusy"), tone: "info" });
      const done = await runCommand("model.recomputeAll", {}, (error) => ({ title: t("steps.remove.recomputeFailedTitle"), code: "HC-REMOVE-RECOMPUTE", text: t("steps.remove.recomputeFailedText"), error }));
      if (!done) return;
      // The answer is the view now: ModelSync applied it before the command's own wait ended.
      const r = summaryOf(model.getModelView());
      const seconds = (r.ms / 1000).toFixed(1);
      showStatus({
        text: r.failed > 0 ? t("steps.remove.recomputeDoneProblems", { count: r.steps, failed: r.failed, seconds }) : r.steps === 1 ? t("steps.remove.recomputeDoneOne", { seconds }) : t("steps.remove.recomputeDone", { count: r.steps, seconds }),
        tone: r.failed > 0 ? "warning" : "info",
      });
    })();
  }, [running, endModes, showStatus, t, model, runCommand]);
  const recomputeUnavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasStep ? t("steps.remove.recomputeNothing") : null;

  const isActive = useCallback(() => command.active, [command]);
  const overlay = running ? (
    <>
      {state.bodies.length === 0 ? <PickHint testId="remove-pick-hint" glyph={REMOVE_GLYPH} text={t("steps.remove.pickHint")} keyLabel={t("steps.remove.pickHintKey")} /> : null}
      <RemovePanel command={command} state={state} doc={doc} />
    </>
  ) : null;

  return {
    type: "remove",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "remove" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
    deleteSelected,
    deleteUnavailable,
    recomputeAll,
    recomputeUnavailable,
  };
}

export default defineStepUi({ type: "remove", useCommand: useRemoveStep });
