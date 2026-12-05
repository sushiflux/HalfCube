// The mirror command in the main window: everything that wires it to the window. Its start from the toolbar (selected bodies are where it starts),
// the pick of the objects and the plane in the 3D view, what is chosen marked in the view, Esc, and the dialog. The window itself only knows "a
// function command is running" (steps/ui-types.ts).
//
// What a click means follows the dialog (mirror-pick.ts): a click on a face chooses its body (source "Körper") or the step that made it (source
// "Schritte"; the step its persistent name starts with, so a face of an earlier copy names the step that was copied) - unless an object is chosen
// and the plane is still missing, then a flat face is the plane (Shift always chooses an object). An origin plane or a construction plane is
// always the plane.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { i18n } from "../../i18n/runtime.ts";
import { bodyNameOf, stepNameOf } from "../common/geom-words.ts";
import { featureNames } from "../../model/index.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { datumPick, type DatumPickRefusal } from "../construction-common/pick.ts";
import { entityOfGeom } from "../construction-common/use-datum-step.tsx";
import { stepOfFace } from "../pattern/pattern-pick.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { MirrorPanel } from "./MirrorPanel.tsx";
import { MirrorCommand, type CommittedStep } from "./mirror-command.ts";
import { faceClickIsPlane, MIRROR_PICK_KINDS, samePlane } from "./mirror-pick.ts";
import { hostOf } from "./mirror-start.ts";

const REFUSAL_KEY = {
  faceUnsuitable: "steps.mirror.faceNotFlat",
  edgeNotStraight: "steps.mirror.planeWrongKind",
  unknown: "steps.mirror.planeWrongKind",
  wrongKind: "steps.mirror.planeWrongKind",
} as const satisfies Readonly<Record<DatumPickRefusal, string>>;

function useMirrorStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, viewport, viewportRef, editor, viewSelectionRef, showStatus, endModes, selectStep } = ctx;

  const command = useMemo(() => {
    // The names of new steps and bodies follow the language at the moment they are made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.mirror.stepName", { n }), body: (n) => featureNames(i18n.getState().t).body(n) });
    return new MirrorCommand(host, {}, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  useEffect(() => {
    command.configure({ onCommitted });
  }, [command, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";

  const hasBody = doc.components.some((c) => c.bodies.length > 0);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.mirror.noBody") : null;

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    // Bodies selected in the view are what the dialog opens with.
    const bodies = viewSelectionRef.current.flatMap((e) => (e.kind === "body" ? [e.bodyId] : []));
    command.begin({ objects: [...new Set(bodies)] });
  }, [editor, command, endModes, viewSelectionRef]);

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      command.edit(featureId);
    },
    [editor, command, endModes],
  );

  // ---- the 3D view: objects and plane to pick, what is chosen --------------------------------------------------------------

  const world = useRef({ bodies: modelView.bodies, timeline: doc.timeline });
  useEffect(() => {
    world.current = { bodies: modelView.bodies, timeline: doc.timeline };
  }, [modelView.bodies, doc.timeline]);
  const { source } = state;
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds([...MIRROR_PICK_KINDS]);
    const warn = (key: Parameters<typeof t>[0]) => showStatus({ text: t(key), tone: "warning" });
    const off = viewport.on("pick", (pick, modifiers) => {
      if (!pick) return;
      const ref: EntityRef = pick.ref;
      if (ref.kind === "face") {
        const now = command.getState();
        if (faceClickIsPlane(now, modifiers.shift)) {
          const found = datumPick(ref, world.current);
          if ("refusal" in found) warn(REFUSAL_KEY[found.refusal]);
          else if (found.asPlane) command.setPlane(samePlane(found.asPlane, now.plane) ? null : found.asPlane);
          else warn("steps.mirror.planeWrongKind");
          return;
        }
        if (now.source === "steps") {
          const step = stepOfFace(ref, world.current.bodies, world.current.timeline);
          if (step) command.toggleObject(step);
          else warn("steps.mirror.objectNoStep");
        } else {
          command.toggleObject(ref.bodyId);
        }
        return;
      }
      // An origin plane or a construction plane (other construction geometry is no plane: the pick says why).
      const found = datumPick(ref, world.current);
      if ("refusal" in found) warn(REFUSAL_KEY[found.refusal]);
      else if (found.asPlane) command.setPlane(samePlane(found.asPlane, command.getState().plane) ? null : found.asPlane);
      else warn("steps.mirror.planeWrongKind");
    });
    return () => {
      off();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, command, showStatus, t]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it. Steps have nothing of their own to mark.
  const { objects, plane } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const marked: EntityRef[] = source === "bodies" ? objects.map((id) => ({ kind: "body", bodyId: id })) : [];
    const chosen = plane ? entityOfGeom(plane, modelView.bodies) : null;
    if (chosen) marked.push(chosen);
    view.setSelection(marked);
  }, [viewportRef, running, source, objects, plane, modelView.bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  // ---- what the dialog shows ------------------------------------------------------------------------------------------------

  const objectTexts = useMemo(
    () =>
      objects.map((id) =>
        source === "bodies" ? bodyNameOf(i18n.getState().t, doc, id) : stepNameOf(i18n.getState().t, doc, id),
      ),
    [objects, source, doc],
  );

  const isActive = useCallback(() => command.active, [command]);
  const overlay = running ? (
    <>
      {state.objects.length === 0 ? <PickHint testId="mirror-pick-hint" glyph="fnMirror" text={t("steps.mirror.pickHint")} keyLabel={t("steps.mirror.pickHintKey")} /> : null}
      <MirrorPanel command={command} state={state} doc={doc} objectTexts={objectTexts} />
    </>
  ) : null;

  return {
    type: "mirror",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "mirror" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "mirror", useCommand: useMirrorStep });
