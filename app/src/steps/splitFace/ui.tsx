// The split face command in the main window: everything that wires it to the window. Its start from the toolbar (the faces that are selected are what
// it starts with), the choice of the faces, the tool and the projection direction with clicks in the 3D view, what is chosen marked in the view, Esc,
// and the dialog. The window itself only knows "a function command is running" (steps/ui-types.ts).
//
// What a click means follows the row that is lit: for the faces a face joins the choice or leaves it (also a piece of a chosen face in the preview,
// split-common/faces.ts); for the tool an origin or construction plane or a face becomes the tool, or a curve of a sketch joins the curves; for the
// direction an axis, a straight edge or a sketch line becomes the direction. A second click on the chosen tool or direction takes it out again.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { BodyFaceRef, GeomRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { entityKindsOf, PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { entitiesOfChain } from "../common/chain-pick.ts";
import { usePreviewPicks } from "../common/use-preview-pick.ts";
import { datumPick } from "../construction-common/pick.ts";
import { entityOfGeom } from "../construction-common/use-datum-step.tsx";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { SplitCommand, type CommittedStep } from "../split-common/command.ts";
import { shownFaceName, shownFacesOf, showsChosen, toggledFaces } from "../split-common/faces.ts";
import { sameTool, shownToolEntities, surfaceToolOf, toggledCurves, type ToolRefusal } from "../split-common/tools.ts";
import { SplitFacePanel } from "./Dialog.tsx";
import { SPLIT_FACE_GLYPH } from "./spec.ts";
import { commandKind, defaultDraft, hostOf } from "./start.ts";

const DIRECTION_KINDS = entityKindsOf(["axis", "edge", "curve"]);

const REFUSAL_KEY: Readonly<Record<ToolRefusal, "toolWrongKind" | "toolNotPlane" | "toolUnknown" | "curvesWrongKind" | "curvesOtherSketch">> = {
  wrongKind: "toolWrongKind",
  notPlane: "toolNotPlane",
  unknown: "toolUnknown",
  selfBody: "toolWrongKind",
  otherSketch: "curvesOtherSketch",
};

const sameRef = (a: GeomRef | null, b: GeomRef | null): boolean => a === b || (a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));

/** The chosen faces are read by their own names here (shownFaceName). */
const NO_FACES: readonly BodyFaceRef[] = [];

function useSplitFaceStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, viewport, viewportRef, editor, viewSelectionRef, showStatus, endModes, selectStep } = ctx;

  const command = useMemo(() => {
    // The name of a new step follows the language at the moment it is made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.splitFace.stepName", { n }) });
    return new SplitCommand(commandKind(host), "faces", {}, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  useEffect(() => {
    command.configure({ onCommitted });
  }, [command, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";
  // Further faces are chosen on the previewed body, where a chosen face shows as its pieces.
  const { shown, refuses } = usePreviewPicks(ctx, running, state.featureId, NO_FACES);

  const hasBody = modelView.bodies.some((b) => !b.preview && b.faces.length > 0);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.splitFace.noBody") : null;

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    // The faces that are selected in the view (of the first one's body) are what the dialog opens with.
    const offered = bodiesBefore(doc, null, model.document.activeComponent);
    const faces = viewSelectionRef.current.flatMap((e: EntityRef) => {
      if (e.kind !== "face" || !offered.includes(e.bodyId)) return [];
      const name = shownFaceName(modelView.bodies, e.bodyId, e.faceId, doc.timeline);
      return name === null ? [] : [{ body: e.bodyId, face: name }];
    });
    command.begin(defaultDraft(faces.filter((f) => f.body === faces[0]?.body)));
  }, [editor, command, endModes, viewSelectionRef, doc, modelView.bodies, model]);

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      command.edit(featureId);
    },
    [editor, command, endModes],
  );

  // ---- the 3D view: what a click means for the row that is lit, what is chosen ----------------------------------------------------

  const world = useRef({ bodies: modelView.bodies, doc });
  useEffect(() => {
    world.current = { bodies: modelView.bodies, doc };
  }, [modelView.bodies, doc]);
  const target = state.active;
  const toolKind = state.draft?.toolKind ?? "surface";
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds(target === "faces" ? ["face"] : target === "direction" ? [...DIRECTION_KINDS] : toolKind === "curves" ? ["sketch"] : ["face", "plane", "construction"]);
    const warn = (key: Parameters<typeof t>[0]) => showStatus({ text: t(key), tone: "warning" });
    const off = viewport.on("pick", (hit) => {
      if (!hit) return;
      const ref: EntityRef = hit.ref;
      const now = command.getState();
      const draft = now.draft;
      if (!draft) return;
      const { bodies, doc: current } = world.current;
      if (now.active === "faces") {
        if (ref.kind !== "face") return;
        if (!bodiesBefore(current, now.mode === "edit" ? now.featureId : null, model.document.activeComponent).includes(ref.bodyId)) {
          warn("steps.splitFace.faceNotBefore");
          return;
        }
        const name = shownFaceName(bodies, ref.bodyId, ref.faceId, current.timeline);
        if (name === null) {
          warn("steps.splitFace.faceUnknown");
          return;
        }
        const toggle = toggledFaces(draft.faces, { body: ref.bodyId, face: name }, { bodies, faceId: ref.faceId });
        if ("refusal" in toggle) {
          warn("steps.splitFace.faceOtherBody");
          return;
        }
        command.update({ faces: toggle.faces });
        return;
      }
      if (now.active === "direction") {
        if (refuses(ref)) return;
        const picked = datumPick(ref, { bodies: shown(), timeline: current.timeline });
        const axis = "refusal" in picked ? undefined : picked.asAxis;
        if (!axis) {
          warn("steps.splitFace.directionWrongKind");
          return;
        }
        // A second click on the chosen direction takes it out again.
        command.update({ direction: sameRef(axis, draft.direction) ? null : axis });
        return;
      }
      if (draft.toolKind === "curves") {
        const base = { project: draft.project, ...(draft.direction ? { direction: draft.direction } : {}) };
        const before = draft.curves ? { kind: "curves" as const, sketch: draft.curves.sketch, curves: [...draft.curves.curves], ...base } : null;
        const toggled = toggledCurves(before, ref, current.timeline, base);
        if ("refusal" in toggled) {
          warn(toggled.refusal === "otherSketch" ? "steps.splitFace.curvesOtherSketch" : "steps.splitFace.curvesWrongKind");
          return;
        }
        command.update({ curves: toggled.tool ? { sketch: toggled.tool.sketch, curves: toggled.tool.curves } : null });
        return;
      }
      // A face that is split cannot be the tool (in the preview a chosen face shows as its pieces).
      if (ref.kind === "face") {
        const name = shownFaceName(bodies, ref.bodyId, ref.faceId, current.timeline);
        if (name !== null && showsChosen(bodies, ref.bodyId, ref.faceId, draft.faces, name)) {
          warn("steps.splitFace.toolIsTarget");
          return;
        }
      }
      const picked = surfaceToolOf(ref, { bodies, timeline: current.timeline }, now.featureId);
      if ("refusal" in picked) {
        warn(`steps.splitFace.${REFUSAL_KEY[picked.refusal]}`);
        return;
      }
      const tool = picked.tool;
      if (tool.kind !== "plane" && tool.kind !== "face") return;
      // A second click on the chosen tool takes it out again.
      command.update({ surface: draft.surface && sameTool(draft.surface, tool) ? null : tool });
    });
    return () => {
      off();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, target, toolKind, command, shown, refuses, showStatus, t, model]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it.
  const draft = state.draft;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running || !draft) return;
    const marked: EntityRef[] = [...shownFacesOf(modelView.bodies, draft.faces)];
    if (draft.toolKind === "surface" && draft.surface) marked.push(...shownToolEntities([draft.surface], modelView.bodies));
    if (draft.toolKind === "curves" && draft.curves) {
      const sketch = draft.curves.sketch;
      marked.push(...entitiesOfChain(draft.curves.curves.map((curve) => ({ kind: "sketchCurve" as const, sketch, curve })), modelView.bodies));
    }
    const direction = draft.toolKind === "curves" && draft.project === "along" && draft.direction ? entityOfGeom(draft.direction, modelView.bodies) : null;
    if (direction) marked.push(direction);
    view.setSelection(marked);
  }, [viewportRef, running, draft, modelView.bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const hint = !draft
    ? null
    : state.active === "faces" && draft.faces.length === 0
      ? "steps.splitFace.pickHintFaces"
      : state.active === "tool" && (draft.toolKind === "curves" ? !draft.curves : !draft.surface)
        ? draft.toolKind === "curves"
          ? "steps.splitFace.pickHintCurves"
          : "steps.splitFace.pickHintTool"
        : state.active === "direction" && draft.direction === null
          ? "steps.splitFace.pickHintDirection"
          : null;
  const overlay = running ? (
    <>
      {hint !== null ? <PickHint testId="splitFace-pick-hint" glyph={SPLIT_FACE_GLYPH} text={t(hint)} keyLabel={t("steps.splitFace.pickHintKey")} /> : null}
      <SplitFacePanel command={command} state={state} doc={doc} />
    </>
  ) : null;

  return {
    type: "splitFace",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "splitFace" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "splitFace", useCommand: useSplitFaceStep });
