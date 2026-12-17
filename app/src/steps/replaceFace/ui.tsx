// The replace face command in the main window: everything that wires it to the window. Its start from the toolbar (the faces that are selected are
// what it starts with), the choice of the faces and of the target with clicks in the 3D view, what is chosen marked in the view, Esc, and the dialog.
// The window itself only knows "a function command is running" (steps/ui-types.ts).
//
// What a click means depends on the row of the dialog that is aimed at (state.aim): for the faces a face of the view joins the choice or leaves it;
// for the target a face of any body (of any surface), an origin plane or a construction plane becomes the target.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { BodyFaceRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { faceByName } from "../../screens/main/profile-bridge.ts";
import { entityKindsOf, PickHint, pickGeomRef, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { useStoredFaceLookup } from "../common/use-face-lookup.ts";
import { usePreviewPicks } from "../common/use-preview-pick.ts";
import { entityOfGeom } from "../construction-common/use-datum-step.tsx";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { ReplaceFaceCommand, type CommittedStep } from "./command.ts";
import { ReplaceFacePanel } from "./Dialog.tsx";
import { REPLACE_FACE_GLYPH, type ReplaceFaceAim } from "./spec.ts";
import { hostOf } from "./start.ts";

/** The kinds of thing the view offers for the click of each row. */
const PICK_KINDS: Readonly<Record<ReplaceFaceAim, readonly EntityRef["kind"][]>> = { faces: ["face"], target: entityKindsOf(["plane", "face"]) };

function useReplaceFaceStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, viewport, viewportRef, editor, viewSelectionRef, faceLookup: windowFaceLookup, showStatus, endModes, selectStep } = ctx;
  // A face of a modelled thread's groove is stored by its set name (naming rule 6).
  const faceLookup = useStoredFaceLookup(windowFaceLookup, model);

  const command = useMemo(() => {
    // The name of a new step follows the language at the moment it is made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.replaceFace.stepName", { n }) });
    return new ReplaceFaceCommand(host, {}, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  useEffect(() => {
    command.configure({ onCommitted });
  }, [command, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";
  const { bodies: shownBodies, face: faceOn, refuses } = usePreviewPicks(ctx, running, state.featureId, state.faces);

  const hasBody = modelView.bodies.some((b) => !b.preview && b.faces.length > 0);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.replaceFace.noBody") : null;

  /** The faces that are selected in the view (of the first one's body), so the dialog opens with them chosen. */
  const selectedFaces = useCallback((): BodyFaceRef[] => {
    const faces = viewSelectionRef.current.flatMap((e: EntityRef) => {
      if (e.kind !== "face") return [];
      const found = faceLookup(e.bodyId, e.faceId);
      return found ? [{ body: e.bodyId, face: found.name }] : [];
    });
    return faces.filter((f) => f.body === faces[0]?.body);
  }, [viewSelectionRef, faceLookup]);

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    command.begin(selectedFaces());
  }, [editor, command, endModes, selectedFaces]);

  /** Opens an existing step; with `repick` its faces are cleared at once (the menu entry of a step whose faces are lost). */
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

  // ---- the 3D view: what a click means for the row that is aimed at, what is chosen ------------------------------------------------

  const world = useRef({ bodies: shownBodies, doc });
  useEffect(() => {
    world.current = { bodies: shownBodies, doc };
  }, [shownBodies, doc]);
  const aim = state.aim;
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds([...PICK_KINDS[aim]]);
    const warn = (key: Parameters<typeof t>[0]) => showStatus({ text: t(key), tone: "warning" });
    const off = viewport.on("pick", (hit) => {
      if (!hit) return;
      const ref: EntityRef = hit.ref;
      if (refuses(ref)) return;
      const now = command.getState();
      if (now.aim === "faces") {
        if (ref.kind !== "face") return;
        const face = faceOn(ref.bodyId, ref.faceId);
        if (!face) {
          // The shown model has just changed and has no such face any more.
          warn("steps.replaceFace.faceNotNamed");
          return;
        }
        if (command.toggleFace({ body: ref.bodyId, face: face.name }) === "otherBody") warn("steps.replaceFace.otherBody");
        return;
      }
      // The target: a face of any surface by its stored name, an origin plane or a construction plane as the reference the document stores.
      const picked = pickGeomRef(ref, "plane", {
        bodies: world.current.bodies,
        stepType: (id) => world.current.doc.timeline.find((f) => f.id === id)?.type,
        lookup: (r) => {
          if (r.kind !== "face") return null;
          const face = faceOn(r.bodyId, r.faceId);
          return face ? { kind: "bodyFace", face: { body: r.bodyId, face: face.name } } : null;
        },
      });
      if (!picked.ok) {
        warn(ref.kind === "face" ? "steps.replaceFace.faceNotNamed" : "steps.replaceFace.targetWrongKind");
        return;
      }
      command.setTarget(picked.geom);
    });
    return () => {
      off();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, aim, command, faceOn, refuses, showStatus, t]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it.
  const { faces, target } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const marked: EntityRef[] = faces.flatMap((f) => {
      const found = faceByName(shownBodies, f);
      return found ? [{ kind: "face" as const, bodyId: f.body, faceId: found.faceId }] : [];
    });
    const entity = target ? entityOfGeom(target, shownBodies) : null;
    if (entity) marked.push(entity);
    view.setSelection(marked);
  }, [viewportRef, running, faces, target, shownBodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const hint = state.aim === "faces" && state.faces.length === 0 ? "steps.replaceFace.pickHintFaces" : state.aim === "target" && state.target === null ? "steps.replaceFace.pickHintTarget" : null;
  const overlay = running ? (
    <>
      {hint ? <PickHint testId="replace-face-pick-hint" glyph={REPLACE_FACE_GLYPH} text={t(hint)} keyLabel={t("steps.replaceFace.pickHintKey")} /> : null}
      <ReplaceFacePanel command={command} state={state} doc={doc} />
    </>
  ) : null;

  return {
    type: "replaceFace",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    repick,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "replaceFace" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "replaceFace", useCommand: useReplaceFaceStep });
