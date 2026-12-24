// The hole in the main window: everything that wires the step to the window. Its start from the toolbar (what is selected is where it starts),
// the choice of the places by a click in the 3D view (a circle or an arc of a sketch; or a face and two of its edges), Esc, and the dialog. The
// window itself only knows "a function command is running" (steps/ui-types.ts).
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { idNumber } from "../../document/id-number.ts";
import { facePlaneRefusal } from "../../document/index.ts";
import { curveElements } from "../../document/sketch-elements.ts";
import type { BodyEdgeRef, Feature, GeomRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import type { BodyView } from "../../model/editors.ts";
import { faceByName } from "../../screens/main/profile-bridge.ts";
import { useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { entityOfGeom } from "../construction-common/use-datum-step.tsx";
import { useStoredFaceLookup } from "../common/use-face-lookup.ts";
import { usePreviewPicks } from "../common/use-preview-pick.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { HolePanel } from "./HoleDialog.tsx";
import { HoleCommand, type HoleModelApi, type HoleSeed } from "./hole-command.ts";
import type { HoleFieldId } from "./hole-form.ts";
import { editHoleEditor, holeContextOf, startHoleEditor } from "./hole-start.ts";

/** The curves whose centre can take a hole. */
const CENTRED = new Set(["circle", "arc", "ellipse", "ellipseArc"]);

/** The view numbers the curves of a sketch by the digits of their ids ("c6" is 6). */
const numberOf = (id: string): number => idNumber(id) ?? -1;

/** The curve of a finished sketch a thing of the view stands for, as the place of a hole (its centre); null for anything that has no centre. */
export function centreOfPick(ref: EntityRef, timeline: readonly Feature[]): GeomRef | null {
  if (ref.kind !== "sketch") return null;
  const step = timeline.find((f) => f.id === ref.sketchId);
  if (step?.type !== "sketch") return null;
  const curve = curveElements(step.sketch).find((c) => numberOf(c.id) === ref.entityId);
  return curve && CENTRED.has(curve.kind) ? { kind: "sketchCurve", sketch: step.id, curve: curve.id } : null;
}

/** The edge of a body in the shown model as a new reference stores it, or null when the model does not have it. */
function edgeRefOf(ref: EntityRef, bodies: readonly BodyView[]): BodyEdgeRef | null {
  if (ref.kind !== "edge") return null;
  const body = bodies.find((b) => b.id === ref.bodyId && !b.preview);
  const edge = body?.edges[ref.edgeId];
  return body && edge ? { body: body.id, edge: edge.refName ?? edge.name } : null;
}

function useHoleStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, editor, viewSelectionRef, faceLookup: windowFaceLookup, showStatus, endModes, selectStep } = ctx;
  // A face of a modelled thread's groove is stored by its set name (naming rule 6).
  const faceLookup = useStoredFaceLookup(windowFaceLookup, model);

  const command = useMemo(() => {
    // The names of new steps follow the language at the moment they are made.
    const api: HoleModelApi = {
      startHole: () => {
        const made = holeContextOf(model, i18n.getState().t);
        if (!made) throw new Error("This model has no engine side; a hole cannot be previewed on it.");
        return startHoleEditor(made);
      },
      editHole: (id) => {
        const made = holeContextOf(model, i18n.getState().t);
        if (!made) throw new Error("This model has no engine side; a hole cannot be previewed on it.");
        return editHoleEditor(made, id);
      },
    };
    return new HoleCommand(api, { decimalComma: false, settings: () => model.document.getSnapshot().settings }, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: { featureId: string }) => selectStep(step.featureId, null), [selectStep]);
  const scope = useCallback((featureId: string | null, field: HoleFieldId) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, [field])), [model]);
  useEffect(() => {
    command.configure({ decimalComma, settings: () => model.document.getSnapshot().settings, scope, onCommitted });
  }, [command, decimalComma, model, scope, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";
  const { bodies: shownBodies, face: faceOn, refuses } = usePreviewPicks(ctx, running && state.form?.mode === "face", state.featureId, state.form?.face ? [state.form.face] : []);

  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : null;

  /** What the dialog opens with: the circles or the face that are selected, and the body when the document has only one. */
  const seed = useCallback((): HoleSeed => {
    const snapshot = model.document.getSnapshot();
    const offered = bodiesBefore(snapshot, null, model.document.activeComponent);
    const seeded: HoleSeed = offered.length === 1 ? { body: offered[0]! } : {};
    const selection = viewSelectionRef.current;
    const centres = selection.flatMap((e) => {
      const c = centreOfPick(e, snapshot.timeline);
      return c ? [c] : [];
    });
    if (centres.length > 0) return { ...seeded, mode: "points", points: centres };
    const only = selection.length === 1 ? selection[0] : undefined;
    if (only?.kind === "face") {
      const face = faceLookup(only.bodyId, only.faceId);
      if (face?.plane) {
        const ref = { body: only.bodyId, face: face.name };
        if (facePlaneRefusal(snapshot, null, ref, model.document.activeComponent) === null) return { ...seeded, mode: "face", face: ref, body: only.bodyId };
      }
    }
    return seeded;
  }, [model, viewSelectionRef, faceLookup]);

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    command.begin(seed());
  }, [editor, command, endModes, seed]);

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      command.edit(featureId);
    },
    [editor, command, endModes],
  );

  // ---- the 3D view: what to pick, what is chosen ------------------------------------------------------------------------------

  const world = useRef({ bodies: shownBodies, timeline: doc.timeline });
  useEffect(() => {
    world.current = { bodies: shownBodies, timeline: doc.timeline };
  }, [shownBodies, doc.timeline]);

  const mode = state.form?.mode ?? "points";
  useEffect(() => {
    if (!viewport || !running) return;
    // Circles and arcs of sketches for the places; a flat face and its edges for the other way.
    viewport.setPickKinds(mode === "points" ? ["sketch"] : ["face", "edge"]);
    const off = viewport.on("pick", (hit) => {
      if (!hit) return;
      const ref = hit.ref;
      if (refuses(ref)) return;
      const now = command.getState();
      if (ref.kind === "sketch") {
        const centre = centreOfPick(ref, world.current.timeline);
        if (!centre) {
          showStatus({ text: t("steps.hole.pickNotCircle"), tone: "warning" });
          return;
        }
        command.togglePoint(centre);
        return;
      }
      if (ref.kind === "face") {
        const face = faceOn(ref.bodyId, ref.faceId);
        if (!face) return;
        if (!face.plane) {
          showStatus({ text: t("steps.hole.faceNotPlanar"), tone: "warning" });
          return;
        }
        const chosen = { body: ref.bodyId, face: face.name };
        if (facePlaneRefusal(model.document.getSnapshot(), now.mode === "edit" ? now.featureId : null, chosen, model.document.activeComponent) !== null) {
          showStatus({ text: t("steps.hole.faceNotBefore"), tone: "warning" });
          return;
        }
        command.setFace(chosen);
        return;
      }
      if (ref.kind === "edge") {
        if (!now.form?.face) {
          showStatus({ text: t("steps.hole.edgeNeedsFace"), tone: "warning" });
          return;
        }
        const edge = edgeRefOf(ref, world.current.bodies);
        if (edge) command.pickEdge(edge);
      }
    });
    return () => {
      off();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, mode, command, faceOn, refuses, model, showStatus, t]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it.
  const form = state.form;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running || !form) return;
    const marked: EntityRef[] = [];
    if (form.mode === "points") {
      for (const p of form.points) {
        const entity = entityOfGeom(p, modelView.bodies);
        if (entity) marked.push(entity);
      }
    } else {
      const face = form.face ? faceByName(shownBodies, form.face) : null;
      if (form.face && face) marked.push({ kind: "face", bodyId: form.face.body, faceId: face.faceId });
      for (const edge of [form.edge1, form.edge2]) {
        const entity = edge ? entityOfGeom({ kind: "bodyEdge", edge }, shownBodies) : null;
        if (entity) marked.push(entity);
      }
    }
    view.setSelection(marked);
  }, [viewportRef, running, form, modelView.bodies, shownBodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const overlay = running ? <HolePanel command={command} state={state} doc={doc} /> : null;

  return {
    type: "hole",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "hole" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "hole", useCommand: useHoleStep });
