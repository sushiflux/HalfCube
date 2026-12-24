// The combine command in the main window: everything that wires it to the window. Its start from the toolbar (the bodies that are selected are what
// it starts with: the first is the target, the others its tools), the choice of the bodies by clicks in the 3D view, the chosen bodies marked in
// the view, Esc, and the dialog. The window itself only knows "a function command is running" (steps/ui-types.ts).
//
// What a click means follows the dialog (pick.ts): the field that is lit takes it. A click on a face stands for the body the face belongs to.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { i18n } from "../../i18n/runtime.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { CombineCommand, type CommittedStep } from "./command.ts";
import { CombinePanel } from "./Dialog.tsx";
import { seedOfSelection } from "./pick.ts";
import { COMBINE_GLYPH } from "./spec.ts";
import { hostOf } from "./start.ts";

function useCombineStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, engineReady, t, viewport, viewportRef, editor, viewSelectionRef, showStatus, endModes, selectStep } = ctx;

  const command = useMemo(() => {
    // The names of new steps follow the language at the moment they are made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.combine.stepName", { n }) });
    return new CombineCommand(host, {}, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  useEffect(() => {
    command.configure({ onCommitted });
  }, [command, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";

  // A combine needs two bodies of earlier steps (one of them is the target); bodies an earlier step used up do not count.
  const bodyCount = bodiesBefore(doc, null, model.document.activeComponent).length;
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : bodyCount < 2 && !running ? t("steps.combine.noBody") : null;

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    // Bodies selected in the view (or faces of them) are what the dialog opens with, in the order of the selection.
    const selected = viewSelectionRef.current.flatMap((e: EntityRef) => (e.kind === "body" || e.kind === "face" ? [e.bodyId] : []));
    command.begin(seedOfSelection(selected, bodiesBefore(doc, null, model.document.activeComponent)));
  }, [editor, command, endModes, viewSelectionRef, doc, model]);

  /** Opens an existing step; with `repick` what an earlier step ended is cleared at once (the menu entry of a step whose body is gone). */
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

  // The bodies are chosen with clicks: a click on a face chooses the body it belongs to; a chosen body is taken out by clicking it again.
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds(["face"]);
    const off = viewport.on("pick", (hit) => {
      if (!hit || (hit.ref.kind !== "face" && hit.ref.kind !== "body")) return;
      const outcome = command.pick(hit.ref.bodyId);
      if (outcome.kind === "notOffered") showStatus({ text: t("steps.combine.notOffered"), tone: "warning" });
      else if (outcome.kind === "isTarget") showStatus({ text: t("steps.combine.isTarget"), tone: "warning" });
    });
    return () => {
      off();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, command, showStatus, t]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it.
  const { target, tools } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const marked: EntityRef[] = [...(target === null ? [] : [target]), ...tools].map((id) => ({ kind: "body", bodyId: id }));
    view.setSelection(marked);
  }, [viewportRef, running, target, tools]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const hint = target === null ? "steps.combine.pickHintTarget" : tools.length === 0 ? "steps.combine.pickHintTools" : null;
  const overlay = running ? (
    <>
      {hint !== null ? <PickHint testId="combine-pick-hint" glyph={COMBINE_GLYPH} text={t(hint)} keyLabel={t("steps.combine.pickHintKey")} /> : null}
      <CombinePanel command={command} state={state} doc={doc} />
    </>
  ) : null;

  return {
    type: "combine",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    repick,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "combine" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "combine", useCommand: useCombineStep });
