// The coil in the main window: everything that wires the step to the window. Its start from the toolbar menu, the choice of the plane by a click on
// an origin plane or a flat face in the 3D view, Esc, and the dialog. The window itself only knows "a function command is running" (steps/ui-types.ts).
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { bodyFacePlane, facePlaneRefusal } from "../../document/index.ts";
import type { PlaneRef, Vec3 } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { faceByName } from "../../screens/main/profile-bridge.ts";
import { useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import { coordinateSystemPartId } from "../../viewport/construction-pick.ts";
import { useStoredFaceLookup } from "../common/use-face-lookup.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { constructionPlaneOf } from "../primitive-common/construction-plane.ts";
import { CoilPanel } from "./CoilDialog.tsx";
import { CoilCommand, type CoilModelApi } from "./coil-command.ts";
import type { CoilFieldId } from "./coil-form.ts";
import { coilContextOf, editCoilEditor, startCoilEditor } from "./coil-start.ts";

/** The face lookup types the plane loosely (the engine's FacePlane: a point and the outward normal). */
const normalOf = (plane: unknown): Vec3 => (plane as { normal: Vec3 }).normal;

/** A new coil stands on the xy plane unless a flat face is selected. */
const DEFAULT_PLANE: PlaneRef = { kind: "originPlane", plane: "xy" };

function useCoilStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, editor, viewSelectionRef, faceLookup: windowFaceLookup, showStatus, endModes, selectStep } = ctx;
  // A face of a modelled thread's groove is stored by its set name (naming rule 6).
  const faceLookup = useStoredFaceLookup(windowFaceLookup, model);

  const command = useMemo(() => {
    // The names of new steps and bodies follow the language at the moment they are made.
    const api: CoilModelApi = {
      startCoil: (plane) => {
        const made = coilContextOf(model, i18n.getState().t);
        if (!made) throw new Error("This model has no engine side; a coil cannot be previewed on it.");
        return startCoilEditor(made, plane);
      },
      editCoil: (id) => {
        const made = coilContextOf(model, i18n.getState().t);
        if (!made) throw new Error("This model has no engine side; a coil cannot be previewed on it.");
        return editCoilEditor(made, id);
      },
    };
    return new CoilCommand(api, { decimalComma: false, settings: () => model.document.getSnapshot().settings }, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: { featureId: string; bodyId: string }) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  const scope = useCallback((featureId: string | null, field: CoilFieldId) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, [field])), [model]);
  useEffect(() => {
    command.configure({ decimalComma, settings: () => model.document.getSnapshot().settings, scope, onCommitted });
  }, [command, decimalComma, model, scope, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";

  const modelViewRef = useRef(modelView);
  useEffect(() => {
    modelViewRef.current = modelView;
  }, [modelView]);

  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : null;

  /** The plane a selected flat face stands for, so the dialog opens with it chosen; the xy plane when nothing or something else is selected. */
  const startPlane = useCallback((): PlaneRef => {
    const sel = viewSelectionRef.current;
    const only = sel.length === 1 ? sel[0] : undefined;
    // A selected construction plane (or plane of a coordinate system) is the plane too.
    if (only?.kind === "construction") return constructionPlaneOf(model.document.getSnapshot().timeline, modelViewRef.current.steps, only.stepId) ?? DEFAULT_PLANE;
    if (only?.kind !== "face") return DEFAULT_PLANE;
    const face = faceLookup(only.bodyId, only.faceId);
    if (!face?.plane) return DEFAULT_PLANE;
    const ref = { body: only.bodyId, face: face.name };
    if (facePlaneRefusal(model.document.getSnapshot(), null, ref, model.document.activeComponent) !== null) return DEFAULT_PLANE;
    return bodyFacePlane(ref, normalOf(face.plane));
  }, [viewSelectionRef, faceLookup, model]);

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    command.begin(startPlane());
  }, [editor, command, endModes, startPlane]);

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      command.edit(featureId);
    },
    [editor, command, endModes],
  );

  // The plane is chosen with a click: an origin plane or a flat face. A face that cannot carry the coil says why in the status line.
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPlaneChoice(true);
    viewport.setPickKinds(["plane", "construction", "face"]);
    const off = viewport.on("pick", (hit) => {
      if (!hit) return;
      const ref = hit.ref;
      if (ref.kind === "plane") {
        command.setPlane({ kind: "originPlane", plane: ref.plane });
        return;
      }
      if (ref.kind === "construction") {
        const chosenPlane = constructionPlaneOf(model.document.getSnapshot().timeline, modelViewRef.current.steps, ref.stepId);
        if (chosenPlane) command.setPlane(chosenPlane);
        else showStatus({ text: t("steps.primitive.notAPlane"), tone: "warning" });
        return;
      }
      if (ref.kind !== "face") return;
      const face = faceLookup(ref.bodyId, ref.faceId);
      if (!face) return;
      if (!face.plane) {
        showStatus({ text: t("steps.coil.faceNotPlanar"), tone: "warning" });
        return;
      }
      const chosen = { body: ref.bodyId, face: face.name };
      const now = command.getState();
      if (facePlaneRefusal(model.document.getSnapshot(), now.mode === "edit" ? now.featureId : null, chosen, model.document.activeComponent) !== null) {
        showStatus({ text: t("steps.coil.faceNotBefore"), tone: "warning" });
        return;
      }
      command.setPlane(bodyFacePlane(chosen, normalOf(face.plane)));
    });
    return () => {
      off();
      viewport.setPlaneChoice(false);
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, command, faceLookup, model, showStatus, t]);

  // The chosen face is marked in the view, so the user sees what the coil stands on.
  const plane = state.form?.plane ?? null;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const found = plane?.kind === "bodyFace" ? faceByName(modelView.bodies, plane.face) : null;
    view.setSelection(
      plane?.kind === "bodyFace" && found
        ? [{ kind: "face", bodyId: plane.face.body, faceId: found.faceId }]
        : plane?.kind === "construction"
          ? [{ kind: "construction", stepId: plane.step }]
          : plane?.kind === "coordinateSystem"
            ? [{ kind: "construction", stepId: coordinateSystemPartId(plane.step, plane.part) }]
            : [],
    );
  }, [viewportRef, running, plane, modelView.bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const overlay = running ? <CoilPanel command={command} state={state} doc={doc} /> : null;

  return {
    type: "coil",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "coil" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "coil", useCommand: useCoilStep });
