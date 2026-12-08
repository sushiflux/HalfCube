// The coordinate system command in the main window: its start from the toolbar, the choice of its references in the 3D view (the lit field of the
// dialog takes the click), what is chosen marked in the view, Esc, and the dialog.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { i18n } from "../../i18n/runtime.ts";
import { useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { sameGeom } from "../construction-common/methods.ts";
import { entityOfGeom } from "../construction-common/use-datum-step.tsx";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { CoordinateSystemCommand } from "./command.ts";
import { CoordinateSystemPanel } from "./Dialog.tsx";
import { fieldsOf, targetOf, wantOf } from "./draft.ts";
import { pickedRef, viewKindsOf } from "./pick.ts";
import { COORDINATE_SYSTEM_READY } from "./ready.ts";

// The name of a new step follows the language at the moment it is made.
const defaultName = (n: number): string => i18n.getState().t("steps.coordinateSystem.defaultName", { n });

function useCoordinateSystemStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, viewport, editor, showStatus, report, endModes, selectStep } = ctx;

  const command = useMemo(() => new CoordinateSystemCommand(model, { defaultName }, workspace), [model, workspace]);
  useEffect(() => {
    command.configure({ defaultName, onCommitted: (id) => selectStep(id, `datum:${id}`) });
  }, [command, selectStep]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const active = state.phase !== "idle";

  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !COORDINATE_SYSTEM_READY ? t("main.toolbar.notYet") : null;

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    if (!COORDINATE_SYSTEM_READY) return;
    endModes();
    try {
      command.begin();
    } catch (error) {
      void report({ title: t("steps.coordinateSystem.failedTitle"), code: "HC-COORDSYS-START", error });
    }
  }, [editor, command, endModes, report, t]);

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      try {
        command.edit(featureId);
      } catch (error) {
        void report({ title: t("steps.coordinateSystem.failedEditTitle"), code: "HC-COORDSYS-EDIT", error });
      }
    },
    [editor, command, endModes, report, t],
  );

  // ---- the 3D view: what the lit field takes, and what a click chooses -------------------------------------------------------

  const world = useRef({ bodies: modelView.bodies, timeline: doc.timeline });
  useEffect(() => {
    world.current = { bodies: modelView.bodies, timeline: doc.timeline };
  }, [modelView.bodies, doc.timeline]);

  const want = wantOf(targetOf(state.draft, state.aimed));
  useEffect(() => {
    if (!viewport || !active) return;
    viewport.setPickKinds(viewKindsOf(want));
    return () => viewport.setPickKinds(null);
  }, [viewport, active, want]);

  useEffect(() => {
    if (!viewport || !active) return;
    const off = viewport.on("pick", (pick) => {
      if (!pick) return;
      const { draft, aimed } = command.getState();
      const field = targetOf(draft, aimed);
      const geom = pickedRef(pick.ref, wantOf(field), world.current);
      if (!geom) showStatus({ text: t(wantOf(field) === "axis" ? "steps.coordinateSystem.notAnAxis" : "steps.coordinateSystem.notAPoint"), tone: "warning" });
      // A second click on the chosen thing takes it out again.
      else command.setRef(field, sameGeom(draft.refs[field], geom) ? null : geom);
    });
    return () => {
      off();
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, active, command, showStatus, t]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it.
  const { way, refs } = state.draft;
  useEffect(() => {
    if (!viewport || !active) return;
    viewport.setSelection(
      fieldsOf(way).flatMap((field): EntityRef[] => {
        const geom = refs[field];
        if (!geom) return [];
        const entity = entityOfGeom(geom, modelView.bodies);
        return entity ? [entity] : [];
      }),
    );
  }, [viewport, active, way, refs, modelView.bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(active, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const creating = active && state.mode === "create";
  return {
    type: "coordinateSystem",
    active,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating,
    draft: creating && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "coordinateSystem" } : null,
    editingId: state.featureId,
    editingName: state.name,
    overlay: active ? <CoordinateSystemPanel command={command} state={state} doc={doc} /> : null,
  };
}

export default defineStepUi({ type: "coordinateSystem", useCommand: useCoordinateSystemStep });
