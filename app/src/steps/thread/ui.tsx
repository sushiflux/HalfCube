// The UI module of the step kind "thread": everything that wires the thread command to the window. Its start from the toolbar (from a selected
// cylindrical face, or waiting for a click on one), the choice of the face by a click in the 3D view (only cylinders are taken; what the view tells
// about the face sets the side and suggests the size), Esc, and the dialog. The window itself only knows "a function command is running"
// (steps/ui-types.ts).
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { i18n } from "../../i18n/runtime.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import { entityOfGeom } from "../construction-common/use-datum-step.tsx";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { ThreadCommand } from "./command.ts";
import { cylinderOfStored, cylinderPick } from "./face-cylinder.ts";
import { threadStep } from "./feature.ts";
import type { ThreadLengthField } from "./form.ts";
import { THREAD_GLYPH } from "./spec.ts";
import { hostOf } from "./start.ts";
import { ThreadPanel } from "./ThreadPanel.tsx";

function useThreadStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, editor, viewSelectionRef, faceLookup, showStatus, endModes, selectStep } = ctx;

  const command = useMemo(() => {
    // The names of new steps follow the language at the moment they are made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.thread.stepName", { n }) });
    return new ThreadCommand(host, { decimalComma: false, settings: () => model.document.getSnapshot().settings }, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: { featureId: string }) => selectStep(step.featureId, null), [selectStep]);
  const scope = useCallback(
    (featureId: string | null, field: ThreadLengthField) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, [field])),
    [model],
  );
  useEffect(() => {
    command.configure({ decimalComma, settings: () => model.document.getSnapshot().settings, scope, onCommitted });
  }, [command, decimalComma, model, scope, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";

  const hasBody = bodiesBefore(doc, null, model.document.activeComponent).length > 0;
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.thread.noBody") : null;

  const bodies = useRef(modelView.bodies);
  useEffect(() => {
    bodies.current = modelView.bodies;
  }, [modelView.bodies]);

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    // A selected cylindrical face is the face of the new thread; anything else selected is not used.
    for (const entity of viewSelectionRef.current) {
      const found = cylinderPick(entity, bodies.current, faceLookup);
      if (found) {
        command.begin(found.face, found.cylinder);
        return;
      }
    }
    command.begin();
  }, [editor, command, endModes, viewSelectionRef, faceLookup]);

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      const feature = threadStep(model.document.getSnapshot(), featureId);
      command.edit(featureId, feature ? cylinderOfStored(feature.face, bodies.current) : null);
    },
    [editor, command, endModes, model],
  );

  // The face is chosen with a click: only a cylindrical face is taken, another one is refused in the status line.
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds(["face"]);
    const off = viewport.on("pick", (hit) => {
      if (!hit) return;
      const found = cylinderPick(hit.ref, bodies.current, faceLookup);
      if (!found) {
        showStatus({ text: t("steps.thread.pickNotCylinder"), tone: "warning" });
        return;
      }
      command.setFace(found.face, found.cylinder);
    });
    return () => {
      off();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, command, faceLookup, showStatus, t]);

  // The chosen face is marked in the view, as far as the shown model has it.
  const face = state.face;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const entity = face ? entityOfGeom({ kind: "bodyFace", face }, modelView.bodies) : null;
    view.setSelection(entity ? [entity] : []);
  }, [viewportRef, running, face, modelView.bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const overlay = running ? (
    <>
      {state.face === null ? <PickHint testId="thread-pick-hint" glyph={THREAD_GLYPH} text={t("steps.thread.pickHint")} keyLabel={t("steps.thread.pickHintKey")} /> : null}
      <ThreadPanel command={command} state={state} doc={doc} />
    </>
  ) : null;

  return {
    type: "thread",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "thread" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "thread", useCommand: useThreadStep });
