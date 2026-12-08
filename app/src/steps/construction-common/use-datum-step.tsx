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
import { coordinateSystemPartId } from "../../viewport/construction-pick.ts";
import { ORIGIN_POINT_STEP_ID, originAxisStepId } from "../../viewport/construction.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { chainClick, chainOf, entitiesOfChain, type ChainRefusal } from "../common/chain-pick.ts";
import type { StepCommandUi, StepUiContext } from "../ui-types.ts";
import { applyCrossingMarks, crossingMarksOf } from "./crossing-model.ts";
import { DatumCommand, type DatumType } from "./datum-command.ts";
import { canConfirm, datumFields, datumWarningNotice, datumFailureReserve, datumMessage, datumWords, failureText, messageReserve, methodTitle } from "./datum-dialog.ts";
import { DATUM_GLYPH } from "./glyphs.ts";
import { entitiesOf, hasPath, isBlock6Method, needsBody, pointKeys, slotForPick, slotsOf, valueOf, type DatumMethod, type PathMode, type RefKey } from "./methods.ts";
import { datumPick, type DatumPickRefusal } from "./pick.ts";
import { isMethodReady } from "./ready.ts";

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
    case "coordinateSystem":
      return { kind: "construction", stepId: coordinateSystemPartId(geom.step, geom.part) };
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

/** What is said about a click on a link that does not fit the path (the plane and the point have the same three sentences, each in its own kind's texts). */
const CHAIN_REFUSAL_KEY: Readonly<Record<"constructionPlane" | "constructionPoint", Readonly<Record<ChainRefusal, MessageKey>>>> = {
  constructionPlane: {
    notUsable: "steps.constructionPlane.chainNotUsable",
    afterClosed: "steps.constructionPlane.chainAfterClosed",
    closedWithOthers: "steps.constructionPlane.chainClosedWithOthers",
  },
  constructionPoint: {
    notUsable: "steps.constructionPoint.chainNotUsable",
    afterClosed: "steps.constructionPoint.chainAfterClosed",
    closedWithOthers: "steps.constructionPoint.chainClosedWithOthers",
  },
};

/** What is said about a click that serves no field of the method. */
function refusalKey(method: DatumMethod, type: DatumType, refusal: DatumPickRefusal): MessageKey {
  // The extended ways take faces, edges, curves and centres: the words of the old refusals (not flat, not straight, not a corner) would mislead.
  if (isBlock6Method(method)) return type === "constructionPoint" ? "steps.constructionPoint.wrongRef" : REFUSAL_KEY[type].wrongKind;
  return takesPoints(method) ? NOT_A_POINT_KEY[type] : REFUSAL_KEY[type][refusal];
}

/**
 * What pressing the tool of a method does: a way that is not switched on in ready.ts yet does not start (the engine would answer unsupported_feature);
 * the tool of the running new step again ends it, like a second press of any tool that asks for an input; any other press while a command runs
 * is ignored; otherwise the step starts.
 */
export function startVerdict(next: DatumMethod, running: { active: boolean; method: DatumMethod | null; mode: "create" | "edit" }): "refuse" | "end" | "ignore" | "start" {
  if (!isMethodReady(next)) return "refuse";
  if (running.active) return running.method === next && running.mode === "create" ? "end" : "ignore";
  return "start";
}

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
    (method: DatumMethod): string | null => {
      if (!engineReady) return t("main.toolbar.engineNotReady");
      // An extended way whose engine side is not built yet (ready.ts) does not start, whatever tool asks for it.
      if (!isMethodReady(method)) return t("main.toolbar.notYet");
      if (needsBody(method) && !hasBody && !active) return t(method === "tangent" || method === "tangentAngle" ? "steps.constructionPlane.noBodyFace" : `steps.${type}.noBody`);
      return null;
    },
    [engineReady, hasBody, active, t, type],
  );
  const unavailable = unavailableFor(firstMethod);

  const startAs = useCallback(
    (next: DatumMethod) => {
      if (editor) return;
      const running = command.getState();
      const verdict = startVerdict(next, { active: command.active, method: running.method, mode: running.mode });
      if (verdict === "end") command.cancel();
      if (verdict !== "start") return;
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
      if (hasPath(method)) {
        // The path is a chain: clicks add links in order, a chosen link leaves again (the rules of the sweep path, steps/common/chain-pick.ts).
        const click = chainClick(pick.ref, world.current, chainOf(command.getState().refs.path ?? []));
        if ("refusal" in click) showStatus({ text: t(CHAIN_REFUSAL_KEY[type === "constructionPoint" ? "constructionPoint" : "constructionPlane"][click.refusal]), tone: "warning" });
        else command.setPath(click.chain);
        return;
      }
      const found = datumPick(pick.ref, world.current, method);
      if ("refusal" in found) {
        showStatus({ text: t(refusalKey(method, type, found.refusal)), tone: "warning" });
        return;
      }
      const slot = slotForPick(method, command.getState().refs, found);
      if (!slot) {
        showStatus({ text: t(refusalKey(method, type, "wrongKind")), tone: "warning" });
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
      const key = slot.key;
      if (key === "path") return entitiesOfChain(chainOf(refs.path ?? []), modelView.bodies);
      const geom = refs[key];
      const entity = geom ? entityOfGeom(geom, modelView.bodies) : null;
      return entity ? [entity] : [];
    });
    viewport.setSelection(marked);
  }, [viewport, active, method, refs, modelView.bodies]);

  // The chosen crossing of "Schnittpunkt k von n" is highlighted while the preview is valid and current (crossingMarksOf says when it is not); the cleanup
  // clears it at once on any change, so a stale mark never stays: OK, Cancel, Esc, a tool change and unmount all end the effect.
  const marks = active ? crossingMarksOf(state) : null;
  const markPoint = marks?.chosen?.point;
  const markX = markPoint?.[0];
  const markY = markPoint?.[1];
  const markZ = markPoint?.[2];
  const markNumber = marks?.chosen?.number;
  const markCount = marks?.chosen?.count;
  useEffect(() => {
    if (!viewport || markX === undefined || markY === undefined || markZ === undefined || markNumber === undefined) return;
    return applyCrossingMarks(viewport, { chosen: { point: [markX, markY, markZ], number: markNumber, ...(markCount !== undefined ? { count: markCount } : {}) }, others: [] });
  }, [viewport, markX, markY, markZ, markNumber, markCount]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(active, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  // ---- the dialog --------------------------------------------------------------------------------------------------------------

  const words = useMemo(() => datumWords(t, doc), [t, doc]);
  const featureId = state.featureId;
  const position = state.extras.position;
  const names = useMemo(() => {
    if (featureId === null || method === null) return null;
    // The number's own place in the definition ("distance", "angle", "position/fraction") is the formula slot it must not use itself in.
    const field = valueOf(method, position)?.path.split("/") ?? ["distance"];
    return { sign: "any" as const, settings: doc.settings, decimalComma, scope: documentScope(doc, fieldSlotId(featureId, ["definition", ...field])) };
  }, [doc, decimalComma, featureId, method, position]);
  const onText = useCallback((text: string) => command.setText(text), [command]);
  const clear = useCallback((key: RefKey) => command.setRef(key, null), [command]);
  const clearPath = useCallback(() => command.setPath([]), [command]);
  const setPosition = useCallback((mode: PathMode) => command.setPosition(mode), [command]);
  const setFlip = useCallback((flip: boolean) => command.setFlip(flip), [command]);
  const setWhichText = useCallback((text: string) => command.setWhichText(text), [command]);
  const originPoint = useCallback(() => command.toggleOriginPoint(), [command]);
  const confirm = useCallback(() => command.confirm(), [command]);

  let overlay = null;
  if (active && method !== null) {
    const title = methodTitle(t, method);
    const fields = datumFields(t, state, words, {
      clear,
      clearPath,
      setPosition,
      setFlip,
      setWhichText,
      originPoint,
      number: { unit: unitLabelOf(doc.settings), unitName: unitName(t, lengthUnitOf(doc.settings)), decimalComma, onText, names },
    });
    const failure = failureText(t, state, doc, decimalComma);
    const warning = datumWarningNotice(t, state, doc, decimalComma);
    overlay = (
      <FeatureDialogPanel id="construction" failure={failure} failureReserve={datumFailureReserve(t, method)} warning={warning}>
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
