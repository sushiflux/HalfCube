// The start view of the document in the main window, in one place: gives the 3D view the direction the document stores (so Home goes
// there, also after an undo, a redo or opening another file), and runs the two commands behind the menu of the Home button (one undo
// step each, or a hint in the status line when the model is busy). The 3D view's own Home click needs nothing from here.
import { useCallback, useEffect, useMemo, useRef } from "react";
import { cameraLooksAlong } from "../../document/start-view.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import type { HomeMenuProps } from "../../viewport/HomeButton.tsx";
import type { PaneViewport, Viewport } from "../../viewport/index.ts";
import { inDocument, poseInDocument } from "../../viewport/document-view.ts";
import type { SceneId } from "../../viewport/scene-id.ts";
import { startDirectionOf, viewPoseOf } from "./camera-bridge.ts";
import type { Failure } from "./report.tsx";
import type { StatusMessage } from "./use-status-line.ts";

export interface StartViewOptions {
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  viewport: Viewport | null;
  show: (message: StatusMessage) => void;
  report: (failure: Failure) => Promise<void>;
}

export function useStartView({ model, doc, viewport, show, report }: StartViewOptions): HomeMenuProps {
  const { t } = useI18n();
  const start = doc.startView;

  useEffect(() => {
    if (viewport) inDocument(viewport).setStartDirection(startDirectionOf(start));
  }, [viewport, start]);

  // Opening a document (or "Neu") turns every free view to its start view. Only a load does this: setting, undoing or redoing the start
  // view changes `start` alone and moves no camera. Runs after the effect above, so the view already knows the new document's direction.
  const handledLoad = useRef(-1);
  useEffect(() => {
    if (!viewport) return;
    const store = model.document;
    if (store.lastChange !== "load" || handledLoad.current === store.changeCount) return;
    handledLoad.current = store.changeCount;
    viewport.showStartView();
  }, [viewport, model, doc]);

  /** The ending that both commands share: busy says so in the status line, anything else opens the failure dialog. Returns true when the command worked. */
  const finish = useCallback(
    (answer: Awaited<ReturnType<HalfCubeModelImpl["commands"]["run"]>>): boolean => {
      if (answer.ok) return true;
      if (answer.error.code === "busy") {
        show({ text: t("main.views.busy"), tone: "warning" });
        return false;
      }
      void report({ title: t("main.errors.startViewTitle"), code: "HC-MAIN-024", text: t("main.errors.viewEditText"), error: new Error(answer.error.message) });
      return false;
    },
    [show, report, t],
  );

  const onSet = useCallback(
    (pane: PaneViewport<SceneId>) => {
      // The direction of the view the menu was opened in (not necessarily the active one).
      const pose = viewPoseOf(poseInDocument(viewport, pane.getCameraPose()));
      const direction = { x: pose.eye.x - pose.target.x, y: pose.eye.y - pose.target.y, z: pose.eye.z - pose.target.z };
      void model.commands.run("view.setStart", { view: { direction, up: pose.up } }).then((answer) => {
        if (!finish(answer)) return;
        const { changed } = answer.ok ? (answer.result as { changed: boolean }) : { changed: false };
        show({ text: changed ? t("main.views.startSet") : t("main.views.startSame"), tone: "info" });
      });
    },
    [model, viewport, finish, show, t],
  );

  const onReset = useCallback(() => {
    void model.commands.run("view.clearStart", {}).then((answer) => {
      if (!finish(answer)) return;
      const { changed } = answer.ok ? (answer.result as { changed: boolean }) : { changed: false };
      show({ text: changed ? t("main.views.startReset") : t("main.views.startNone"), tone: "info" });
    });
  }, [model, finish, show, t]);

  return useMemo<HomeMenuProps>(
    () => ({
      own: start !== undefined,
      isStart: (pane) => start !== undefined && cameraLooksAlong(viewPoseOf(poseInDocument(viewport, pane.getCameraPose())), start),
      onSet,
      onReset,
    }),
    [start, viewport, onSet, onReset],
  );
}
