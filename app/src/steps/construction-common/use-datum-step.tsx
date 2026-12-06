// The construction command (a plane, an axis or a point) wired to the main window, shared by steps/constructionPlane/ui.tsx,
// steps/constructionAxis/ui.tsx and steps/constructionPoint/ui.tsx: its start from the toolbar tools (one per method), the pick of its references in the 3D view, Esc, and the
// dialog. The view draws nothing of a construction step yet; what is chosen is marked as the selection.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { unitLabelOf } from "../../document/display.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { lengthUnitOf } from "../../document/units.ts";
import type { GeomRef } from "../../document/types.ts";
import type { MessageKey } from "../../i18n/types.ts";
import type { BodyView } from "../../model/editors.ts";
import { unitName } from "../../screens/main/unit-labels.ts";
import { FeatureDialog, FeatureDialogPanel, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import { ORIGIN_POINT_STEP_ID, originAxisStepId } from "../../viewport/construction.ts";
import type { EntityRef } from "../../viewport/types.ts";
import type { StepCommandUi, StepUiContext } from "../ui-types.ts";
import { DatumCommand, type DatumType } from "./datum-command.ts";
import { canConfirm, datumFields, datumFailureReserve, datumMessage, datumWords, failureText, messageReserve, methodTitle } from "./datum-dialog.ts";
import { DATUM_GLYPH } from "./glyphs.ts";
import { entitiesOf, needsBody, pointKeys, slotForPick, slotsOf, type DatumMethod } from "./methods.ts";
import { datumPick, type DatumPickRefusal } from "./pick.ts";

/** The command of a construction kind as the window and the toolbar tools use it: the step command plus the start of one method. */
export interface DatumStepUi extends StepCommandUi {
  /** Starts a new step made this way (the toolbar tool of the method); pressing the same tool again while it runs ends it. */
  startAs: (method: DatumMethod) => void;
  /** The method of the running command, or null. */
  readonly method: DatumMethod | null;
  /** Why the tool of a method cannot start now (the engine is not ready, the method needs a body and there is none); null: it can. */
  unavailableFor: (method: DatumMethod) => string | null;
}

/** Whether a step command is the one of a construction kind (the toolbar tools find it in the window's list by its type). */
export const isDatumStepUi = (command: StepCommandUi | undefined): command is DatumStepUi => typeof (command as Partial<DatumStepUi> | undefined)?.startAs === "function";

/** The thing of the view a stored reference stands for in the shown model, to mark it as chosen; null when the view has none. */
export function entityOfGeom(geom: GeomRef, bodies: readonly BodyView[]): EntityRef | null {
  switch (geom.kind) {
    case "originPlane":
      return { kind: "plane", plane: geom.plane };
    case "construction":
      return { kind: "construction", stepId: geom.step };
    // The view does not show the parts of a coordinate system yet (Block 6, package 6d).
    case "coordinateSystem":
      return null;
    case "bodyFace": {
      const body = bodies.find((b) => b.id === geom.face.body && !b.preview);
      const faceId = body?.faces.findIndex((f) => (f.refName ?? f.name) === geom.face.face || f.name === geom.face.face) ?? -1;
      return faceId >= 0 ? { kind: "face", bodyId: geom.face.body, faceId } : null;
    }
    case "bodyEdge": {
      const body = bodies.find((b) => b.id === geom.edge.body && !b.preview);
      const edgeId = body?.edges.findIndex((e) => (e.refName ?? e.name) === geom.edge.edge || e.name === geom.edge.edge) ?? -1;
      return edgeId >= 0 ? { kind: "edge", bodyId: geom.edge.body, edgeId } : null;
    }
    case "sketchCurve": {
      const n = Number(geom.curve.slice(1));
      return Number.isInteger(n) ? { kind: "sketch", sketchId: geom.sketch, entityId: n } : null;
    }
    case "bodyVertex": {
      const body = bodies.find((b) => b.id === geom.vertex.body && !b.preview);
      const vertexId = body?.vertices?.findIndex((v) => (v.refName ?? v.name) === geom.vertex.vertex || v.name === geom.vertex.vertex) ?? -1;
      return vertexId >= 0 ? { kind: "vertex", bodyId: geom.vertex.body, vertexId } : null;
    }
    // The origin axes and the origin point are construction pick targets of the view with reserved ids (viewport/construction.ts).
    case "originAxis":
      return { kind: "construction", stepId: originAxisStepId(geom.axis) };
    case "originPoint":
      return { kind: "construction", stepId: ORIGIN_POINT_STEP_ID };
    case "sketchPoint":
      return { kind: "sketchPoint", sketchId: geom.sketch, pointId: geom.point };
  }
}

const REFUSAL_KEY: Readonly<Record<DatumType, Readonly<Record<DatumPickRefusal, MessageKey>>>> = {
  constructionPlane: {
    faceUnsuitable: "steps.constructionPlane.faceUnsuitable",
    edgeNotStraight: "steps.constructionPlane.edgeNotStraight",
    unknown: "steps.constructionPlane.wrongKind",
    wrongKind: "steps.constructionPlane.wrongKind",
  },
  constructionAxis: {
    faceUnsuitable: "steps.constructionAxis.faceNotRound",
    edgeNotStraight: "steps.constructionAxis.edgeNotStraight",
    unknown: "steps.constructionAxis.wrongKind",
    wrongKind: "steps.constructionAxis.wrongKind",
  },
  constructionPoint: {
    faceUnsuitable: "steps.constructionPoint.wrongKind",
    edgeNotStraight: "steps.constructionPoint.wrongKind",
    unknown: "steps.constructionPoint.wrongKind",
    wrongKind: "steps.constructionPoint.wrongKind",
  },
};

/** What is said about a click that is no point, where the method takes points (the other refusals speak of faces and edges, which is no help there). */
const NOT_A_POINT_KEY: Readonly<Record<DatumType, MessageKey>> = {
  constructionPlane: "steps.constructionPlane.notAPoint",
  constructionAxis: "steps.constructionAxis.notAPoint",
  constructionPoint: "steps.constructionPoint.wrongKind",
};

/** The method builds on points (a list of points, or a corner). */
const takesPoints = (method: DatumMethod): boolean => method === "vertex" || pointKeys(method).length > 0;

export function useDatumStep(ctx: StepUiContext, type: DatumType, firstMethod: DatumMethod): DatumStepUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, editor, showStatus, report, endModes, selectStep } = ctx;

  const onCommitted = useCallback((id: string) => selectStep(id, null), [selectStep]);
  const scope = useCallback((featureId: string, field: string) => documentScope(model.document.getSnapshot(), fieldSlotId(featureId, ["definition", field])), [model]);
  const defaultName = useCallback((n: number) => t(`steps.${type}.defaultName`, { n }), [t, type]);
  const settings = useCallback(() => model.document.getSnapshot().settings, [model]);
  const command = useMemo(() => new DatumCommand(model, { type, defaultName: (n) => String(n), settings, decimalComma: false, scope }, workspace), [model, workspace, type, settings, scope]);
  useEffect(() => {
    command.configure({ defaultName, decimalComma, onCommitted, scope, settings });
  }, [command, defaultName, decimalComma, onCommitted, scope, settings]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const active = state.phase !== "idle";
  const method = state.method;

  const hasBody = modelView.bodies.some((b) => !b.preview);
  const unavailableFor = useCallback(
    (method: DatumMethod): string | null => (!engineReady ? t("main.toolbar.engineNotReady") : needsBody(method) && !hasBody && !active ? t(`steps.${type}.noBody`) : null),
    [engineReady, hasBody, active, t, type],
  );
  const unavailable = unavailableFor(firstMethod);

  const startAs = useCallback(
    (next: DatumMethod) => {
      if (editor) return;
      if (command.active) {
        // The tool of the running method again ends it, like a second press of any tool that asks for an input.
        if (command.getState().method === next && command.getState().mode === "create") command.cancel();
        return;
      }
      endModes();
      try {
        command.begin(next);
      } catch (error) {
        command.cancel();
        void report({ title: t(`steps.${type}.failedTitle`), code: "HC-CONSTRUCT-START", error });
      }
    },
    [editor, command, endModes, report, t, type],
  );
  const start = useCallback(() => startAs(firstMethod), [startAs, firstMethod]);

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      try {
        command.edit(featureId);
      } catch (error) {
        void report({ title: t(`steps.${type}.failedEditTitle`), code: "HC-CONSTRUCT-EDIT", error });
      }
    },
    [editor, command, endModes, report, t, type],
  );

  // ---- the 3D view: what the method's references can be, and what a click chooses -------------------------------------------

  const world = useRef({ bodies: modelView.bodies, timeline: doc.timeline });
  useEffect(() => {
    world.current = { bodies: modelView.bodies, timeline: doc.timeline };
  }, [modelView.bodies, doc.timeline]);
  useEffect(() => {
    if (!viewport || !active || method === null) return;
    viewport.setPickKinds(entitiesOf(method));
    const off = viewport.on("pick", (pick) => {
      if (!pick) return;
      const found = datumPick(pick.ref, world.current);
      if ("refusal" in found) {
        showStatus({ text: t(takesPoints(method) ? NOT_A_POINT_KEY[type] : REFUSAL_KEY[type][found.refusal]), tone: "warning" });
        return;
      }
      const slot = slotForPick(method, command.getState().refs, found);
      if (!slot) {
        showStatus({ text: t(takesPoints(method) ? NOT_A_POINT_KEY[type] : REFUSAL_KEY[type].wrongKind), tone: "warning" });
        return;
      }
      command.setRef(slot.key, slot.geom);
    });
    return () => {
      off();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, active, method, command, showStatus, t, type]);
  // What is chosen is marked in the view (the selection look), as far as the shown model has it.
  const refs = state.refs;
  useEffect(() => {
    if (!viewport || !active || method === null) return;
    const marked = slotsOf(method).flatMap((slot) => {
      const geom = refs[slot.key];
      const entity = geom ? entityOfGeom(geom, modelView.bodies) : null;
      return entity ? [entity] : [];
    });
    viewport.setSelection(marked);
  }, [viewport, active, method, refs, modelView.bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(active, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  // ---- the dialog --------------------------------------------------------------------------------------------------------------

  const words = useMemo(() => datumWords(t, doc), [t, doc]);
  const featureId = state.featureId;
  const names = useMemo(() => {
    if (featureId === null || method === null) return null;
    return { sign: "any" as const, settings: doc.settings, decimalComma, scope: documentScope(doc, fieldSlotId(featureId, ["definition", method === "angle" ? "angle" : "distance"])) };
  }, [doc, decimalComma, featureId, method]);
  const onText = useCallback((text: string) => command.setText(text), [command]);
  const clear = useCallback((key: Parameters<DatumCommand["setRef"]>[0]) => command.setRef(key, null), [command]);
  const originPoint = useCallback(() => command.toggleOriginPoint(), [command]);
  const confirm = useCallback(() => command.confirm(), [command]);

  let overlay = null;
  if (active && method !== null) {
    const title = methodTitle(t, method);
    const fields = datumFields(t, state, words, {
      clear,
      originPoint,
      number: { unit: unitLabelOf(doc.settings), unitName: unitName(t, lengthUnitOf(doc.settings)), decimalComma, onText, names },
    });
    const failure = failureText(t, state, doc, decimalComma);
    overlay = (
      <FeatureDialogPanel id="construction" failure={failure} failureReserve={datumFailureReserve(t, method)}>
        <FeatureDialog
          id="construction"
          title={title}
          glyph={DATUM_GLYPH[method]}
          ariaLabel={title}
          closeLabel={t(`steps.${type}.close`, { title })}
          fields={fields}
          message={datumMessage(t, state, decimalComma)}
          messageReserve={messageReserve(t, method, decimalComma)}
          focusKey={`${state.featureId ?? ""}:${method}`}
          canConfirm={canConfirm(state)}
          confirming={state.confirming}
          onConfirm={confirm}
          onCancel={cancel}
          pending={state.view.pending}
          mode={state.mode}
        />
      </FeatureDialogPanel>
    );
  }

  const isActive = useCallback(() => command.active, [command]);
  return {
    type,
    active,
    isActive,
    unavailable,
    unavailableFor,
    start,
    startAs,
    method,
    edit,
    cancel,
    creating: active && state.mode === "create",
    draft: active && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type } : null,
    editingId: active ? state.featureId : null,
    editingName: active ? state.name : null,
    overlay,
  };
}
