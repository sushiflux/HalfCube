// "Drücken/Ziehen" in the main window: everything that wires the command to the window. Its start from the toolbar (what is selected
// decides where it goes, target.ts), the click that chooses its target while it waits, the hand-offs (a sketch area to the extrusion, a fillet face
// to its fillet step), the dialog once a face is chosen with the drag arrow on a flat face, the chosen faces marked in the view, and Esc.
//
// The command is an entry of the window's list of function commands under the name "pressPull" (tool.ts), though no step kind has that name: the
// step it writes is an offset face step, which the timeline shows with the push/pull icon while it is being made. The window remembers the tool for
// the repeat key when its toolbar button is clicked (toolbar-registry.ts); `creating` stays true while the command runs, under its own name.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { isNamedBy, referenceName } from "../../model/index.ts";
import { faceHandle, restingProfiles, type FaceBody } from "../../screens/main/profile-bridge.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { useStoredFaceLookup } from "../common/use-face-lookup.ts";
import { offsetFaceNames } from "../offsetFace/names.ts";
import { OffsetFacePanel } from "../offsetFace/Dialog.tsx";
import { PRESS_PULL_GLYPH } from "../offsetFace/spec.ts";
import { hostOf } from "../offsetFace/start.ts";
import { defineStepUi, type FaceLookup, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { PressPullCommand, type CommittedStep, type PressPullOutcome } from "./command.ts";
import { seedOfSelection, targetOfPick, type FacePlane } from "./target.ts";
import { PRESS_PULL, type PressPullStepUi } from "./tool.ts";

/** A face of the shown bodies by its stored name, preview bodies included: an offset keeps every face name, so the preview shows the same faces. */
function shownFaceId(bodies: readonly FaceBody[], face: { body: string; face: string }): number | null {
  const body = bodies.find((b) => b.id === face.body);
  const index = body ? body.faces.findIndex((f) => isNamedBy(f, face.face)) : -1;
  return index >= 0 ? index : null;
}

function usePressPull(ctx: StepUiContext): PressPullStepUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, catalogue, editor, viewSelectionRef, faceLookup: windowFaceLookup, showStatus, endModes, selectStep } = ctx;
  // A face of a modelled thread's groove is stored by its set name (naming rule 6).
  const faceLookup = useStoredFaceLookup(windowFaceLookup, model);

  const command = useMemo(() => {
    // The name of a new step follows the language at the moment it is made.
    const host = hostOf(model, offsetFaceNames);
    return new PressPullCommand(host, { decimalComma: false, settings: () => model.document.getSnapshot().settings }, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  const scope = useCallback((featureId: string | null) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, ["distance"])), [model]);
  useEffect(() => {
    command.configure({ decimalComma, settings: () => model.document.getSnapshot().settings, scope, onCommitted });
  }, [command, decimalComma, model, scope, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";

  const hasBody = modelView.bodies.some((b) => !b.preview && b.faces.length > 0);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && catalogue.length === 0 && !running ? t("steps.pressPull.noTarget") : null;

  // The bodies the view shows and the extrusion's command, read at the moment of a click (the shown model changes with each preview).
  const shownRef = useRef(modelView.bodies);
  useEffect(() => {
    shownRef.current = modelView.bodies;
  }, [modelView.bodies]);
  const extrudeRef = useRef<StepCommandUi | null>(null);

  /** Hands a sketch area to the extrusion: it starts from what is selected, so the area is what is selected for the moment of its start. */
  const startExtrusion = useCallback(
    (area: Extract<EntityRef, { kind: "profile" }> | null) => {
      const extrude = extrudeRef.current;
      if (!extrude || extrude.unavailable !== null) {
        showStatus({ text: extrude?.unavailable ?? t("steps.pressPull.extrudeMissing"), tone: "warning" });
        return;
      }
      if (!area) {
        extrude.start();
        return;
      }
      if (!extrude.startFromArea) {
        showStatus({ text: t("steps.pressPull.extrudeMissing"), tone: "warning" });
        return;
      }
      extrude.startFromArea({ sketchId: area.sketchId, regionId: area.regionId });
    },
    [showStatus, t],
  );

  /** What a start or a click did, said in the status line or handed on. */
  const follow = useCallback(
    (outcome: PressPullOutcome) => {
      switch (outcome.kind) {
        case "extrude":
          startExtrusion(outcome.area);
          return;
        case "fillet": {
          const step = model.document.getSnapshot().timeline.find((f) => f.id === outcome.featureId)?.name ?? outcome.featureId;
          // The fillet's module opens its step at once when nothing else runs (steps/fillet/ui.tsx); then the workspace holds its dialog.
          const opened = workspace.getState().dialog !== null;
          const key = !opened ? "steps.pressPull.filletNotOpened" : outcome.corner ? "steps.pressPull.filletCorner" : "steps.pressPull.filletOpened";
          showStatus({ text: t(key, { step }), tone: opened ? "info" : "warning" });
          return;
        }
        case "notNamed":
          showStatus({ text: t("steps.pressPull.faceNotNamed"), tone: "warning" });
          return;
        case "dialog":
        case "pick":
        case "ignored":
        // Another dialog, a sketch or a command holds the model: the start is ignored, like any input while the program is busy.
        case "busy":
          return;
      }
    },
    [model, workspace, startExtrusion, showStatus, t],
  );

  const startWith = useCallback(
    (extrude: StepCommandUi | null) => {
      extrudeRef.current = extrude;
      if (editor) return;
      if (command.active) {
        command.cancel();
        return;
      }
      endModes();
      follow(command.begin(seedOfSelection(model.document.getSnapshot(), shownRef.current, viewSelectionRef.current, faceLookup)));
    },
    [editor, command, endModes, follow, model, viewSelectionRef, faceLookup],
  );
  const start = useCallback(() => startWith(extrudeRef.current), [startWith]);

  /** A face of the view while the dialog is open: the window's lookup, or the same face on the preview body (an offset keeps every name). */
  const dialogFace = useCallback<FaceLookup>(
    (bodyId, faceId) => {
      const found = faceLookup(bodyId, faceId);
      if (found) return found;
      const face = shownRef.current.find((b) => b.id === bodyId && b.preview)?.faces[faceId];
      return face && command.getState().faces[0]?.body === bodyId ? { name: referenceName(face) } : undefined;
    },
    [faceLookup, command],
  );

  // ---- the 3D view: the click that chooses the target, the faces of the dialog, the marks, the drag arrow ------------------------------------

  const { phase } = state;
  useEffect(() => {
    if (!viewport || phase === "idle") return;
    const picking = phase === "pick";
    // While it waits, the areas of the shown sketches are offered like in the selection (an area on a face wins over the face, E112).
    if (picking) viewport.setProfiles(restingProfiles(catalogue, doc.timeline));
    viewport.setPickKinds(picking ? ["profile", "face"] : ["face"]);
    const off = viewport.on("pick", (hit) => {
      if (!hit) return;
      if (command.getState().phase === "pick") {
        follow(command.pick(targetOfPick(model.document.getSnapshot(), shownRef.current, hit.ref, faceLookup)));
        return;
      }
      if (hit.ref.kind !== "face") return;
      const face = dialogFace(hit.ref.bodyId, hit.ref.faceId);
      if (!face) {
        showStatus({ text: t("steps.pressPull.faceNotNamed"), tone: "warning" });
        return;
      }
      const plane = (face.plane ?? null) as FacePlane | null;
      if (command.toggleFace({ face: { body: hit.ref.bodyId, face: face.name }, plane }) === "otherBody") showStatus({ text: t("steps.pressPull.otherBody"), tone: "warning" });
    });
    return () => {
      off();
      if (picking) viewport.setProfiles(null);
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, phase, catalogue, doc.timeline, command, model, faceLookup, dialogFace, follow, showStatus, t]);

  // What is chosen is marked in the view (the selection look), on the preview body too.
  const { faces } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || phase !== "dialog") return;
    const marked = faces.flatMap((f) => {
      const faceId = shownFaceId(modelView.bodies, f);
      return faceId === null ? [] : [{ kind: "face" as const, bodyId: f.body, faceId }];
    });
    view.setSelection(marked);
  }, [viewportRef, phase, faces, modelView.bodies]);

  // The drag arrow of the extrusion (viewport/extrude-handle.ts) on the first flat chosen face, along its outward normal, as long as the field
  // reads: it starts on the face as it was and its tip is where the face goes. The extrusion's own effect clears the arrow whenever the shown
  // model or the catalogue changes while it is idle; this effect runs after it (the commands' hooks run sorted by name) on the same changes.
  const { arrow, distanceMm: distance } = state;
  useEffect(() => {
    if (!viewport || phase !== "dialog") return;
    viewport.setExtrudeHandle(arrow && distance !== null ? faceHandle(arrow, distance, false) : null);
  }, [viewport, phase, arrow, distance, modelView.bodies, catalogue]);
  useEffect(() => {
    if (!viewport || phase !== "dialog") return;
    const off = viewport.on("extrudeHandle", (signed) => command.dragHandle(signed));
    return () => {
      off();
      viewport.setExtrudeHandle(null);
    };
  }, [viewport, phase, command]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  // Opening a step is never this command's: a step it wrote is an offset face step, which the offset face dialog opens under this command's name.
  const edit = useCallback((_featureId: string) => undefined, []);
  const overlay =
    phase === "pick" ? (
      <PickHint testId="press-pull-pick-hint" glyph={PRESS_PULL_GLYPH} text={t("steps.pressPull.pickHint")} keyLabel={t("steps.pressPull.pickHintKey")} />
    ) : phase === "dialog" ? (
      <OffsetFacePanel command={command.dialog} state={command.dialog.getState()} doc={doc} />
    ) : null;

  return {
    type: PRESS_PULL,
    active: running,
    isActive,
    unavailable,
    start,
    startWith,
    edit,
    cancel,
    creating: running,
    draft: phase === "dialog" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "offsetFace", glyph: PRESS_PULL_GLYPH } : null,
    editingId: phase === "dialog" ? state.featureId : null,
    editingName: phase === "dialog" && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: PRESS_PULL, useCommand: usePressPull });
