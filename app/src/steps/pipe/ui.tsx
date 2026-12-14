// The pipe in the main window: everything that wires the step to the window. Its start from the toolbar menu (a selected curve chain is where it
// starts), the pick of the path links in the 3D view, what is chosen marked in the view, Esc, and the dialog. The window itself only knows "a
// function command is running" (steps/ui-types.ts).
//
// What a click on a curve of a sketch or an edge of a body means as a link of the path is decided by the shared chain selection
// (steps/common/chain-pick.ts).
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { i18n } from "../../i18n/runtime.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import { CHAIN_PICK_KINDS, chainClick, curve3dLookup, chainOf, entitiesOfChain, type ChainRef, type ChainRefusal, type ChainWorld } from "../common/chain-pick.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { PipePanel } from "./PipeDialog.tsx";
import { PipeCommand, type CommittedPipe, type PipeModelApi } from "./pipe-command.ts";
import type { PipeFieldId } from "./pipe-form.ts";
import { editPipeEditor, pipeContextOf, startPipeEditor } from "./pipe-start.ts";

const REFUSAL_KEY = {
  notUsable: "steps.pipe.pathNotUsable",
  afterClosed: "steps.pipe.pathAfterClosed",
  closedWithOthers: "steps.pipe.pathClosedWithOthers",
} as const satisfies Readonly<Record<ChainRefusal, string>>;

function usePipeStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, editor, viewSelectionRef, showStatus, endModes, selectStep } = ctx;

  const command = useMemo(() => {
    // The names of new steps and bodies follow the language at the moment they are made.
    const contextOf = () => {
      const made = pipeContextOf(model, i18n.getState().t);
      if (!made) throw new Error("This model has no engine side; a pipe cannot be previewed on it.");
      return made;
    };
    const api: PipeModelApi = { startPipe: (path) => startPipeEditor(contextOf(), path), editPipe: (id) => editPipeEditor(contextOf(), id) };
    return new PipeCommand(api, { decimalComma: false, settings: () => model.document.getSnapshot().settings }, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedPipe) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  const scope = useCallback((featureId: string | null, field: PipeFieldId) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, [field])), [model]);
  useEffect(() => {
    command.configure({ decimalComma, settings: () => model.document.getSnapshot().settings, scope, onCommitted });
  }, [command, decimalComma, model, scope, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";

  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : null;

  // A 3D curve is a link of the path as well (taken whole).
  const world = useRef<ChainWorld>({ bodies: modelView.bodies, timeline: doc.timeline, curves: curve3dLookup(modelView.steps) });
  useEffect(() => {
    world.current = { bodies: modelView.bodies, timeline: doc.timeline, curves: curve3dLookup(modelView.steps) };
  }, [modelView.bodies, modelView.steps, doc.timeline]);

  /** The curves and edges that are selected in the view, in the order of the selection, as far as they chain (a closed one only alone), so the dialog opens with them chosen. */
  const selectedPath = useCallback((): ChainRef[] => {
    let chain: ChainRef[] = [];
    for (const entity of viewSelectionRef.current) {
      const click = chainClick(entity, world.current, chain);
      if (!("refusal" in click) && click.change === "added") chain = click.chain;
    }
    return chain;
  }, [viewSelectionRef]);

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    command.begin(selectedPath());
  }, [editor, command, endModes, selectedPath]);

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      command.edit(featureId);
    },
    [editor, command, endModes],
  );

  // The links of the path are picked with clicks: curves of sketches and edges of bodies.
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds([...CHAIN_PICK_KINDS, "construction"]);
    const off = viewport.on("pick", (pick) => {
      if (!pick) return;
      const result = command.clickPath(pick.ref, world.current);
      if (result !== "added" && result !== "removed") showStatus({ text: t(REFUSAL_KEY[result]), tone: "warning" });
    });
    return () => {
      off();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, command, showStatus, t]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it.
  const path = state.form?.path;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    view.setSelection(entitiesOfChain(chainOf(path ?? []), modelView.bodies));
  }, [viewportRef, running, path, modelView.bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const overlay = running ? (
    <>
      {(state.form?.path.length ?? 0) === 0 ? <PickHint testId="pipe-pick-hint" glyph="fnPipe" text={t("steps.pipe.pickHint")} keyLabel={t("steps.pipe.pickHintKey")} /> : null}
      <PipePanel command={command} state={state} doc={doc} />
    </>
  ) : null;

  return {
    type: "pipe",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "pipe" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "pipe", useCommand: usePipeStep });
