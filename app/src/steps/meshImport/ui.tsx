// The command "insert mesh" in the main window: its tool asks for a file at once, the dialog follows with the preview. Nothing is picked in the 3D view.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { MeshOpenResult } from "../../files/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { getDesktopBridge } from "../../platform.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { MeshImportCommand, type CommittedStep } from "./command.ts";
import { MeshImportPanel } from "./Dialog.tsx";
import type { MeshFileFailure } from "./file.ts";
import { fieldPath } from "./form.ts";
import { fileFailureWords } from "./messages.ts";
import { MESH_GLYPH, type MeshAxis } from "./spec.ts";
import { hostOf } from "./start.ts";

/** The native file dialog of the main process, which reads the file and checks its size. */
function chooseFile(): Promise<MeshOpenResult> {
  const files = getDesktopBridge()?.files;
  if (!files) return Promise.reject(new Error("Files can only be chosen in the desktop program."));
  const { t } = i18n.getState();
  return files.openMesh({ labels: { title: t("steps.meshImport.title"), filterName: t("steps.meshImport.filterName") } });
}

const NOTHING = { subscribe: () => () => undefined, getState: () => null };

function useMeshImportStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, engineReady, t, decimalComma, editor, endModes, selectStep, report } = ctx;

  const command = useMemo(() => {
    // The names of a new step and its body follow the language at the moment they are made.
    const names = { step: (n: number) => i18n.getState().t("steps.meshImport.defaultName", { n }), body: (n: number) => featureNames(i18n.getState().t).body(n) };
    const host = hostOf(model, names);
    return host && new MeshImportCommand(host, chooseFile, { decimalComma: false }, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, `body:${step.bodyId}`), [selectStep]);
  const onNoFile = useCallback(
    (failure: MeshFileFailure) => {
      const { t: now, language } = i18n.getState();
      const words = fileFailureWords(now, language, failure);
      void report({ title: now("steps.meshImport.fileFailedTitle"), code: words.code, text: words.text, ...(failure.kind === "engine" || failure.kind === "bridge" ? { error: words.details.map((d) => d.text).join("\n") } : {}) });
    },
    [report],
  );
  const scope = useCallback(
    (featureId: string | null, axis: MeshAxis) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, fieldPath(axis))),
    [model],
  );
  useEffect(() => command?.configure({ decimalComma, scope, onCommitted, onNoFile }), [command, decimalComma, scope, onCommitted, onNoFile]);
  useEffect(() => () => command?.dispose(), [command]);
  const source = command ?? NOTHING;
  const state = useSyncExternalStore(source.subscribe, source.getState);
  const running = state !== null && state.phase !== "idle";

  const start = useCallback(() => {
    if (editor || !command) return;
    if (command.active) return command.cancel();
    endModes();
    void command.begin();
  }, [editor, command, endModes]);
  const edit = useCallback(
    (featureId: string) => {
      if (editor || !command || command.active) return;
      endModes();
      command.edit(featureId);
    },
    [editor, command, endModes],
  );
  const cancel = useCallback(() => command?.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command?.engineReady();
  }, [engineReady, command]);

  const unavailable = !command || !getDesktopBridge() ? t("steps.meshImport.desktopOnly") : !engineReady ? t("main.toolbar.engineNotReady") : null;
  const dialog = running && state.phase === "dialog";
  const creating = running && state.mode === "create";
  return {
    type: "meshImport",
    active: running,
    isActive: useCallback(() => command?.active ?? false, [command]),
    unavailable,
    start,
    edit,
    cancel,
    creating,
    draft: creating && state.featureId !== null && state.name !== null ? { featureId: state.featureId, label: state.name, type: "meshImport" } : null,
    editingId: dialog ? state.featureId : null,
    editingName: dialog ? state.name : null,
    overlay:
      command && dialog ? (
        <MeshImportPanel command={command} state={state} doc={doc} />
      ) : running ? (
        <PickHint testId="mesh-import-choosing" glyph={MESH_GLYPH} text={t("steps.meshImport.choosing")} keyLabel="Esc" />
      ) : null,
  };
}

export default defineStepUi({ type: "meshImport", useCommand: useMeshImportStep });
