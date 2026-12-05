// The primitive commands in the main window: everything that wires one of them (box, cylinder, sphere, torus) to the window. Its start from the
// toolbar, the choice of the plane by a click on an origin plane or a flat face in the 3D view, Esc, and the dialog. The window itself only knows
// "a function command is running" (steps/ui-types.ts). The four kinds differ only in their table row (spec.ts), so one hook serves all of them.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { bodyFacePlane, constructionPlaneRef, defaultSketchUp, facePlaneRefusal } from "../../document/index.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { Feature, PlaneRef, Vec3 } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { faceByName } from "../../screens/main/profile-bridge.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import { useStoredFaceLookup } from "../common/use-face-lookup.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { PrimitiveCommand } from "./command.ts";
import { PrimitivePanel } from "./Dialog.tsx";
import { hostOf } from "./host.ts";
import { PRIMITIVES, type PrimitiveType, type SizeField } from "./spec.ts";

/**
 * The plane a construction pick stands for when it is a construction plane step that worked in the shown model (its datum gives the normal, from
 * which the up direction of the plane follows, as for a sketch on it); null for any other step (an axis, a point), an id that is none, or a plane
 * that is not built (failed, not yet answered).
 */
function constructionPlaneOf(timeline: readonly Feature[], steps: readonly StepStatus[], stepId: string): PlaneRef | null {
  if (timeline.find((f) => f.id === stepId)?.type !== "constructionPlane") return null;
  const datum = steps.find((s) => s.featureId === stepId)?.datum;
  return datum?.kind === "plane" && datum.direction ? constructionPlaneRef(stepId, defaultSketchUp(datum.direction)) : null;
}

/** The face lookup types the plane loosely (the engine's FacePlane: a point and the outward normal). */
const normalOf = (plane: unknown): Vec3 => (plane as { normal: Vec3 }).normal;

function usePrimitiveStep(type: PrimitiveType, ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, editor, viewSelectionRef, faceLookup: windowFaceLookup, showStatus, endModes, selectStep } = ctx;
  // A face of a modelled thread's groove is stored by its set name (naming rule 6).
  const faceLookup = useStoredFaceLookup(windowFaceLookup, model);
  // The engine's answer read at the moment a pick happens (the datum of a construction plane), not at render.
  const modelViewRef = useRef(modelView);
  useEffect(() => {
    modelViewRef.current = modelView;
  }, [modelView]);

  const command = useMemo(() => {
    // The names of new steps and bodies follow the language at the moment they are made.
    const host = hostOf(model, { step: (kind, n) => i18n.getState().t(`steps.${kind}.stepName`, { n }), body: (n) => featureNames(i18n.getState().t).body(n) });
    return new PrimitiveCommand(
      type,
      host,
      { decimalComma: false, settings: () => model.document.getSnapshot().settings },
      workspace,
    );
  }, [model, workspace, type]);

  const onCommitted = useCallback((step: { featureId: string; bodyId: string | null }) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  const scope = useCallback((featureId: string | null, field: SizeField) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, [field])), [model]);
  useEffect(() => {
    command.configure({ decimalComma, settings: () => model.document.getSnapshot().settings, scope, onCommitted });
  }, [command, decimalComma, model, scope, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";

  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : null;

  /** The plane a selected flat face stands for, so the dialog opens with it chosen; null when nothing or something else is selected. */
  const selectedPlane = useCallback((): PlaneRef | null => {
    const sel = viewSelectionRef.current;
    const only = sel.length === 1 ? sel[0] : undefined;
    // A selected construction plane is the plane too.
    if (only?.kind === "construction") return constructionPlaneOf(model.document.getSnapshot().timeline, modelViewRef.current.steps, only.stepId);
    if (only?.kind !== "face") return null;
    const face = faceLookup(only.bodyId, only.faceId);
    if (!face?.plane) return null;
    const ref = { body: only.bodyId, face: face.name };
    if (facePlaneRefusal(model.document.getSnapshot(), null, ref) !== null) return null;
    return bodyFacePlane(ref, normalOf(face.plane));
  }, [viewSelectionRef, faceLookup, model]);

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    command.begin(selectedPlane());
  }, [editor, command, endModes, selectedPlane]);

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      command.edit(featureId);
    },
    [editor, command, endModes],
  );

  // The plane is chosen with a click: an origin plane, a construction plane or a flat face. A face that cannot carry the solid says why in the status line.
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
        showStatus({ text: t("steps.primitive.faceNotPlanar"), tone: "warning" });
        return;
      }
      const chosen = { body: ref.bodyId, face: face.name };
      const now = command.getState();
      if (facePlaneRefusal(model.document.getSnapshot(), now.mode === "edit" ? now.featureId : null, chosen) !== null) {
        showStatus({ text: t("steps.primitive.faceNotBefore"), tone: "warning" });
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

  // The chosen face is marked in the view, so the user sees what the solid stands on.
  const plane = state.plane;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const found = plane?.kind === "bodyFace" ? faceByName(modelView.bodies, plane.face) : null;
    view.setSelection(
      plane?.kind === "bodyFace" && found
        ? [{ kind: "face", bodyId: plane.face.body, faceId: found.faceId }]
        : plane?.kind === "construction"
          ? [{ kind: "construction", stepId: plane.step }]
          : [],
    );
  }, [viewportRef, running, plane, modelView.bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const overlay = running ? (
    <>
      {state.plane === null ? <PickHint testId={`${type}-pick-hint`} glyph={PRIMITIVES[type].glyph} text={t("steps.primitive.pickHint")} keyLabel={t("steps.primitive.pickHintKey")} /> : null}
      <PrimitivePanel type={type} command={command} state={state} doc={doc} />
    </>
  ) : null;

  return {
    type,
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

/** The UI module of a primitive kind (steps/<kind>/ui.tsx default-exports it). */
export const definePrimitiveUi = (type: PrimitiveType) => defineStepUi({ type, useCommand: (ctx) => usePrimitiveStep(type, ctx) });
