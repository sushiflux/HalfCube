// Ties the render workspace to the window: the picture program runs while the workspace is open, the 3D view is shown alone and without anything that is no body,
// the command that makes a picture learns what the view shows and where, and what the tools and panels do becomes commands.
import { useCallback, useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import { requestAppearanceDialog } from "../../../commands/builtin-appearance.ts";
import type { HalfCubeDocument } from "../../../document/types.ts";
import type { Translate } from "../../../i18n/core.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import type { RenderSizeName } from "../../../render/output.ts";
import { knownDevices } from "../../../render/known-devices.ts";
import { changeRenderSetup } from "../../../render/session.ts";
import { documentIdOf } from "../../../viewport/scene-id.ts";
import type { ViewGroup } from "../../../viewport/view-group.ts";
import type { ExplodeView } from "../explode-view.ts";
import type { ScenePlaces } from "../../../viewport/placed-content.ts";
import { openDialogTool } from "../toolbar-dialog.ts";
import type { StatusMessage } from "../use-status-line.ts";
import { LIGHT_RESET } from "./render-model.ts";
import { RenderDesk, type RenderNote } from "./render-desk.ts";
import type { RenderMenusProps } from "./RenderMenus.tsx";
import type { LightPanelProps } from "./LightPanel.tsx";
import type { RenderToolWiring } from "./tool-wiring.ts";
import { usePictureActions, type PictureActions } from "./use-picture-actions.ts";

export interface RenderWorkspaceOptions {
  t: Translate;
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  /** The workspace is open. */
  on: boolean;
  scene: ViewGroup | null;
  places: ScenePlaces;
  explosion: ExplodeView;
  /** The project has changes that are in no file. */
  dirty: boolean;
  dialog: string | null;
  show: (message: StatusMessage) => void;
}

export interface RenderWorkspace {
  desk: RenderDesk;
  /** A picture covers the 3D view. */
  covered: boolean;
  tools: RenderToolWiring | undefined;
  actions: PictureActions;
  start: () => void;
  cancel: () => void;
  startIn: (size: RenderSizeName) => void;
  light: Pick<LightPanelProps, "onLight" | "onGround" | "onReset">;
  menus: Pick<RenderMenusProps, "onCamera" | "onView">;
}

export function useRenderWorkspace({ t, model, doc, on, scene, places, explosion, dirty, dialog, show }: RenderWorkspaceOptions): RenderWorkspace {
  const desk = useMemo(() => new RenderDesk({ session: model.render, pictures: model.pictures }), [model]);
  const actions = usePictureActions(model, show);
  const { workspace } = model.commands;

  useEffect(() => desk.connect(), [desk]);
  useEffect(() => {
    const note = (): void => knownDevices.note(model.render.getState().devices);
    note();
    return model.render.subscribe(note);
  }, [model]);
  useEffect(() => {
    return desk.listenEnd((note: RenderNote) => {
      if (note === "cancelled" || note === "cancelledEmpty") show({ text: t(`main.render.${note}`), tone: "info" });
      else if (!on) show({ text: t(`main.render.${note}Elsewhere`), tone: note === "failed" ? "warning" : "info" });
    });
  }, [desk, on, show, t]);
  useEffect(() => {
    if (!dirty) desk.saved();
  }, [desk, dirty]);
  useEffect(() => () => desk.reset(), [desk, doc.documentId]);

  // The picture program: there while the workspace is open; a picture that is being made goes on after it was left.
  useEffect(() => {
    if (!on) return;
    model.render.open();
    return () => {
      model.render.close();
      desk.leave();
    };
  }, [on, model, desk]);

  // One view, which is the camera of the picture. The light and the lens of the picture come from RenderStage and go with it.
  useLayoutEffect(() => {
    if (!on || !scene) return;
    scene.showAlone();
    explosion.setQuiet(true);
    return () => {
      explosion.setQuiet(false);
      scene.setPictureLook(null);
      scene.showAll();
    };
  }, [on, scene, explosion]);

  // What the view shows is what the picture shows: isolated, taken apart, with the connections where they stand.
  useEffect(() => {
    if (!scene) return;
    workspace.provideRenderPlaces(() => {
      const apart = explosion.placements();
      return scene.bodyIds().map((id) => {
        const { id: body, path } = documentIdOf(id);
        return { body, path, at: apart?.get(id) ?? places.placesOf("body", body).find((p) => p.path === path)?.at };
      });
    });
    return () => workspace.provideRenderPlaces(null);
  }, [workspace, scene, places, explosion]);

  const run = useCallback((id: string, params: Record<string, unknown> = {}) => void model.commands.run(id, params, { source: "ui" }), [model]);
  /** A change of what the picture will look like: the model comes back, because it shows it. */
  const change = (id: string, params: Record<string, unknown>): void => {
    desk.show(null);
    run(id, params);
    desk.preview(null);
  };
  const menu = useSyncExternalStore(desk.subscribe, () => desk.getState().menu);
  const covered = useSyncExternalStore(
    (listener) => {
      const offs = [desk.subscribe(listener), model.render.subscribe(listener)];
      return () => offs.forEach((off) => off());
    },
    () => {
      const { shown } = desk.getState();
      return on && shown !== null && (shown.kind !== "job" || (model.render.getState().job?.picture ?? null) !== null);
    },
  );

  return {
    desk,
    covered,
    tools: on
      ? {
          menu: menu === "quality" ? null : menu,
          toggle: (which) => desk.toggleMenu(which),
          hasViews: (doc.views ?? []).length > 0,
          appearance: () => {
            desk.show(null);
            openDialogTool({ t, onToolRefused: (text) => show({ text, tone: "warning" }) }, requestAppearanceDialog);
          },
          appearanceOpen: dialog === "appearance",
        }
      : undefined,
    actions,
    start: () => run("render.start"),
    startIn: (size) => run("render.start", { size }),
    cancel: () => run("render.cancel"),
    light: {
      onLight: (patch) => change("render.setLight", patch),
      onGround: (patch) => change("render.setGround", patch),
      onReset: () => {
        desk.show(null);
        // The light and the ground go back together: one undo step.
        changeRenderSetup(model.document, { ...LIGHT_RESET, mirror: false, transparent: false });
      },
    },
    menus: {
      onCamera: (patch) => change("render.setCamera", patch),
      onView: (id) => {
        desk.show(null);
        run("view.recallById", { id });
      },
    },
  };
}
