// "Verbinden" in the main window: everything that wires the tool to the window. It makes a connection between two parts of the active component: the kind first
// in a small window, then the point on the part that moves, then the point it goes to. After the second point the part jumps there as one preview (the view only,
// nothing is written); Tab or the flip button changes to the other position, "Wie gebaut" leaves the parts where they are. "Verbinden" (or Enter) runs the command
// "joint.create", one undo step; Esc, a right-click in the view, "Abbrechen" and the corner tab end the tool and the part goes back. Nothing here ever makes a
// connection by itself.
//
// The command is an entry of the window's list of function commands under the name "joint" (tool.ts), though no step kind has that name.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { pathOfClick, shownRef } from "../../assembly/scene-adapter.ts";
import { uniqueName } from "../../commands/builtin-joint.ts";
import { spaceLookup } from "../../document/joints.ts";
import { expandPlaces, occurrencesOf } from "../../document/occurrences.ts";
import type { Placement } from "../../assembly/placement.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { modelJointSolver, previewJoint, type JointRefusal } from "../../model/joint-edit.ts";
import { ExactCache } from "../../assembly/joint-frames.ts";
import { useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { JointWindow, type JointWindowProps } from "./JointWindow.tsx";
import { jointPick, type JointPoint } from "./pick.ts";
import { JointToolSession, requestOf, stepOf, type JointToolState } from "./session.ts";
import { noteText, refusalText } from "./texts.ts";
import { JOINT } from "./tool.ts";

const PICK_KINDS = ["face", "edge", "vertex"] as const;

/** Whether the shown bodies are not (yet) those of the document: a rebuild runs or failed, or a command previews a step. */
const unsettled = (view: StepUiContext["modelView"]): boolean => view.pending || view.error !== undefined || view.purpose === "preview";

/** Whether the active component's space holds at least one part that can be connected. */
export function hasParts(doc: Pick<HalfCubeDocument, "components" | "occurrences">, component: string): boolean {
  const spaceOf = spaceLookup(doc);
  const space = spaceOf(component);
  return occurrencesOf(doc).some((o) => spaceOf(o.in) === space);
}

/** Where every place of the planned document lies, for the view's preview: only the places that lie elsewhere than now. */
export function movedPlaces(now: HalfCubeDocument, planned: HalfCubeDocument): Map<string, Placement> {
  const before = new Map(expandPlaces(now).map((p) => [p.path, p.at]));
  const out = new Map<string, Placement>();
  for (const p of expandPlaces(planned)) {
    const was = before.get(p.path);
    if (!was || JSON.stringify(was) !== JSON.stringify(p.at)) out.set(p.path, p.at);
  }
  return out;
}

/** The words of a point for a refusal: "Tür · Fläche". */
const pointWords = (t: StepUiContext["t"], p: JointPoint | null): string =>
  p ? t(p.what === "face" ? "steps.joint.pointFace" : p.what === "edge" ? "steps.joint.pointEdge" : "steps.joint.pointVertex", { part: p.partName }) : "";

function useJoint(ctx: StepUiContext): StepCommandUi {
  const { model, doc, modelView, engineReady, t, viewport, editor, endModes, showStatus, report, runCommandAnswer } = ctx;
  const session = useMemo(() => new JointToolSession(), []);
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const running = state.active;
  const cache = useMemo(() => new ExactCache(), []);
  // A new id for the preview's connection, one per run of the tool; the command takes its own.
  const previewId = useRef("j0");
  useEffect(() => () => session.end(), [session]);

  const component = model.document.activeComponent;
  const place = model.document.activePlace;
  const parts = hasParts(doc, component);

  const start = useCallback(() => {
    if (editor) return;
    // Pressing it again while it runs leaves it.
    if (session.getState().active) {
      session.end();
      return;
    }
    endModes();
    previewId.current = model.document.newId("j");
    session.begin();
  }, [editor, session, endModes, model]);

  const cancel = useCallback(() => session.end(), [session]);

  // Esc closes "Mehr" first, then ends the tool.
  const escape = useCallback(() => {
    if (session.getState().more) session.toggleMore(false);
    else session.end();
  }, [session]);
  useEscapeToCancel(running, escape);

  // ---- the 3D view: the clicks, the marks, the right-click, the preview ----------------------------------------------------------------------
  const latest = useRef({ doc, modelView, component, place });
  useEffect(() => {
    latest.current = { doc, modelView, component, place };
  });
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds(PICK_KINDS);
    const offPick = viewport.on("pick", (hit) => {
      if (!hit) return;
      const now = latest.current;
      session.click(jointPick(hit.ref, pathOfClick(viewport, hit.ref), { bodies: now.modelView.bodies, doc: now.doc, component: now.component, place: now.place }));
    });
    // A right-click cancels like Esc.
    const offMenu = viewport.on("contextMenu", () => session.end());
    return () => {
      offPick();
      offMenu();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
      viewport.showMoved(null);
    };
  }, [viewport, running, session]);

  const { moving, target } = state;
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setSelection([moving, target].flatMap((p) => (p ? [shownRef(p.mark, p.path)] : [])));
  }, [viewport, running, moving, target]);

  const nameOf = useCallback((mover: string, staying: string) => t("steps.joint.name", { moving: mover, target: staying }), [t]);

  // The one preview: worked out again for every change of the points, the kind, the position or "Wie gebaut"; an answer for an older state is dropped.
  const settled = !unsettled(modelView);
  useEffect(() => {
    if (!viewport || !running || stepOf(state) !== 3 || state.preview.state !== "computing" || state.busy || !settled) return;
    const asked: JointToolState = state;
    const current = model.document.getSnapshot();
    const request = requestOf(asked, component, nameOf);
    const solver = modelJointSolver(model, cache);
    if (!request || !solver) {
      session.previewDone(asked, { state: "failed", text: t("main.toolbar.engineNotReady") });
      return;
    }
    let gone = false;
    void previewJoint(current, { ...request, name: uniqueName(current, component, request.name) }, solver, previewId.current).then(
      (plan) => {
        if (gone) return;
        if (!plan.ok) {
          if (session.previewDone(asked, { state: "failed", text: refusalText(t, plan.refusal, (side) => pointWords(t, side === "a" ? asked.target : asked.moving)) })) viewport.showMoved(null);
          return;
        }
        if (session.previewDone(asked, { state: "ready" })) viewport.showMoved(movedPlaces(current, plan.doc));
      },
      (error: unknown) => {
        if (gone) return;
        session.previewDone(asked, { state: "failed", text: t("steps.joint.previewFailed", { reason: error instanceof Error ? error.message : String(error) }) });
      },
    );
    return () => {
      gone = true;
    };
  }, [viewport, running, state, settled, model, component, nameOf, cache, session, t]);

  // ---- making it -----------------------------------------------------------------------------------------------------------------------------
  const create = useCallback(async () => {
    const s = session.getState();
    if (stepOf(s) !== 3 || s.preview.state !== "ready" || s.busy) return;
    const current = model.document.getSnapshot();
    const request = requestOf(s, component, nameOf);
    if (!request) return;
    const name = uniqueName(current, component, request.name);
    session.setBusy(true);
    const answer = await runCommandAnswer("joint.create", {
      kind: request.kind,
      a: request.a,
      b: request.b,
      moves: request.moves,
      in: request.in,
      name,
      ...(request.flip ? { flip: true } : {}),
      ...(request.asBuilt ? { asBuilt: true } : {}),
    });
    if (answer.ok) {
      session.end();
      const kind = t(`steps.joint.kind.${request.kind}`);
      showStatus({ text: t(request.asBuilt ? "steps.joint.doneAsBuilt" : "steps.joint.done", { name: String((answer.result as { name?: string }).name ?? name), kind }), tone: "info" });
      return;
    }
    session.setBusy(false);
    const refusal = answer.error.details?.["refusal"] as JointRefusal | undefined;
    if (refusal) {
      session.previewDone(session.getState(), { state: "failed", text: refusalText(t, refusal, (side) => pointWords(t, side === "a" ? s.target : s.moving)) });
      return;
    }
    if (answer.error.code === "busy") return;
    void report({ title: t("steps.joint.failedTitle"), code: "HC-MAIN-053", text: t("steps.component.failedText"), error: new Error(answer.error.message) });
  }, [session, model, component, nameOf, t, showStatus, report, runCommandAnswer]);

  // Tab changes the position and Enter connects, while the focus is not in a field or on a control of the window (there they keep their own meaning). The two
  // toggles are the exception for Enter: after a click on "Wie gebaut" the focus stays on it, and Enter there connects as the line under the steps says;
  // Space still toggles them.
  useEffect(() => {
    if (!running) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      // With a dialog on top and the focus on nothing in it, Enter would connect the parts behind the dialog.
      if (document.getElementById("root")?.hasAttribute("inert")) return;
      const at = document.activeElement as HTMLElement | null;
      const toggle = e.key === "Enter" && !!at?.closest("[data-enter-connects]");
      if (!toggle && at?.closest("input, textarea, select, [contenteditable='true'], [data-testid='joint-window'] button, [role='menu']")) return;
      if (e.key === "Tab" && !e.shiftKey && stepOf(session.getState()) === 3) {
        e.preventDefault();
        session.flip();
      } else if (e.key === "Enter") {
        e.preventDefault();
        void create();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running, session, create]);

  // ---- the window ----------------------------------------------------------------------------------------------------------------------------
  const message = useMemo<JointWindowProps["message"]>(() => {
    if (state.note) return { text: noteText(t, state.note), tone: "warning" };
    if (state.preview.state === "failed") return { text: state.preview.text, tone: "error" };
    if (stepOf(state) === 3) return { text: state.preview.state === "computing" ? t("steps.joint.computing") : t("steps.joint.hintReady"), tone: "hint" };
    return { text: t("steps.joint.hintCancel"), tone: "hint" };
  }, [state, t]);

  const overlay = running ? (
    <JointWindow
      t={t}
      state={state}
      message={message}
      onKind={(k) => session.setKind(k)}
      onMore={(open) => session.toggleMore(open)}
      onFlip={() => session.flip()}
      onAsBuilt={() => session.toggleAsBuilt()}
      onCancel={cancel}
      onCreate={() => void create()}
    />
  ) : null;

  return {
    type: JOINT,
    active: running,
    isActive: () => session.getState().active,
    picked: null,
    unavailable: !engineReady ? t("main.toolbar.engineNotReady") : !parts ? t("steps.joint.noParts") : null,
    start,
    // It has no step to open.
    edit: () => undefined,
    cancel,
    creating: running,
    draft: null,
    editingId: null,
    editingName: null,
    overlay,
  };
}

export default defineStepUi({ type: JOINT, useCommand: useJoint });
