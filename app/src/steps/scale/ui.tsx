// The scale command in the main window: everything that wires it to the window. Its start from the toolbar (the bodies that are selected are what it
// starts with), the choice of bodies and of the reference point with clicks in the 3D view, what is chosen marked in the view, Esc, and the dialog.
// The window itself only knows "a function command is running" (steps/ui-types.ts).
//
// What a click means: a face or a body chooses its body (or takes it out again); a corner, a construction point, the origin point or a sketch point
// is the reference point (a second click on it puts the point back to the origin).
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { GeomRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { PickHint, pickGeomRef, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { entityOfGeom } from "../construction-common/use-datum-step.tsx";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { ScaleCommand, type CommittedStep } from "./command.ts";
import { ScalePanel } from "./Dialog.tsx";
import { fieldPath, type FieldKey } from "./form.ts";
import { SCALE_GLYPH } from "./spec.ts";
import { hostOf, ORIGIN_POINT } from "./start.ts";

/** What a click in the view can be for the scale: a body (by a face or by itself) or the reference point. */
const SCALE_PICK_KINDS = ["face", "body", "vertex", "construction", "sketchPoint"] as const;

const sameRef = (a: GeomRef, b: GeomRef): boolean => JSON.stringify(a) === JSON.stringify(b);

function useScaleStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, editor, viewSelectionRef, showStatus, endModes, selectStep } = ctx;

  const command = useMemo(() => {
    // The name of a new step follows the language at the moment it is made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.scale.stepName", { n }) });
    return new ScaleCommand(host, { decimalComma: false }, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  const scope = useCallback(
    (featureId: string | null, key: FieldKey) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, fieldPath(key))),
    [model],
  );
  useEffect(() => {
    command.configure({ decimalComma, scope, onCommitted });
  }, [command, decimalComma, scope, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";

  const hasBody = modelView.bodies.some((b) => !b.preview && b.faces.length > 0);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.scale.noBody") : null;

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    // The bodies that are selected in the view (a body itself, or the body of a face) are what the dialog opens with.
    const bodies = viewSelectionRef.current.flatMap((e: EntityRef) => (e.kind === "body" || e.kind === "face" ? [e.bodyId] : []));
    command.begin([...new Set(bodies)]);
  }, [editor, command, endModes, viewSelectionRef]);

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      command.edit(featureId);
    },
    [editor, command, endModes],
  );

  // ---- the 3D view: bodies and the reference point to pick, what is chosen ----------------------------------------------------------

  const world = useRef({ bodies: modelView.bodies, doc });
  useEffect(() => {
    world.current = { bodies: modelView.bodies, doc };
  }, [modelView.bodies, doc]);
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds([...SCALE_PICK_KINDS]);
    const warn = (key: Parameters<typeof t>[0]) => showStatus({ text: t(key), tone: "warning" });
    const off = viewport.on("pick", (pick) => {
      if (!pick) return;
      const ref: EntityRef = pick.ref;
      if (ref.kind === "face" || ref.kind === "body") {
        const now = command.getState();
        // Only a body that a step before this one makes can be scaled (an edit of an earlier step does not offer later bodies).
        if (!bodiesBefore(world.current.doc, now.mode === "edit" ? now.featureId : null, model.document.activeComponent).includes(ref.bodyId)) {
          warn("steps.scale.bodyNotBefore");
          return;
        }
        command.toggleBody(ref.bodyId);
        return;
      }
      const picked = pickGeomRef(ref, "point", { bodies: world.current.bodies, stepType: (id) => world.current.doc.timeline.find((f) => f.id === id)?.type });
      if (!picked.ok) {
        warn(picked.refusal === "wrongConstruction" ? "steps.scale.pointWrongConstruction" : "steps.scale.pointWrongKind");
        return;
      }
      // A second click on the chosen point puts the reference point back to the origin.
      command.setPoint(sameRef(picked.geom, command.getState().point) ? null : picked.geom);
    });
    return () => {
      off();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, command, showStatus, t, model]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it.
  const { bodies, point } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const marked: EntityRef[] = bodies.map((id) => ({ kind: "body" as const, bodyId: id }));
    const chosen = sameRef(point, ORIGIN_POINT) ? null : entityOfGeom(point, modelView.bodies);
    if (chosen) marked.push(chosen);
    view.setSelection(marked);
  }, [viewportRef, running, bodies, point, modelView.bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const overlay = running ? (
    <>
      {state.bodies.length === 0 ? <PickHint testId="scale-pick-hint" glyph={SCALE_GLYPH} text={t("steps.scale.pickHint")} keyLabel={t("steps.scale.pickHintKey")} /> : null}
      <ScalePanel command={command} state={state} doc={doc} />
    </>
  ) : null;

  return {
    type: "scale",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "scale" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "scale", useCommand: useScaleStep });
