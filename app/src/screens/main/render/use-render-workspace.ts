// Ties the render workspace to the window: the picture program runs while the workspace is open, the 3D view is shown alone and without anything that is no body,
// the command that makes a picture learns what the view shows and where, and what the tools and panels do becomes commands.
import { useCallback, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { commandErrorText } from "../../../commands/common.ts";
import type { HalfCubeDocument } from "../../../document/types.ts";
import type { FilmView } from "../../../film/types.ts";
import type { Translate } from "../../../i18n/core.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import type { RenderSizeName } from "../../../render/output.ts";
import { LampsInView } from "../../../lights/lamps-in-view.ts";
import { useModelView } from "../hooks.ts";
import { knownDevices } from "../../../render/known-devices.ts";
import { changeRenderSetup } from "../../../render/session.ts";
import { documentIdOf } from "../../../viewport/scene-id.ts";
import type { ViewGroup } from "../../../viewport/view-group.ts";
import type { ExplodeView } from "../explode-view.ts";
import type { ScenePlaces } from "../../../viewport/placed-content.ts";
import type { StatusMessage } from "../use-status-line.ts";
import { LIGHT_RESET } from "./render-model.ts";
import { patchUrl, readUrlState } from "../url-state.ts";
import { RenderDesk, type RenderNote } from "./render-desk.ts";
import type { RenderMenusProps } from "./RenderMenus.tsx";
import type { LightPanelProps } from "./LightPanel.tsx";
import type { RenderToolWiring } from "./tool-wiring.ts";
import { useFilmActions, type FilmActions } from "../film/use-film-actions.ts";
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
  show: (message: StatusMessage) => void;
  /** Where the animations of a film come from, and the name of the project. */
  filmContext: () => { motion: FilmView["motion"]; project: string };
}

export interface RenderWorkspace {
  desk: RenderDesk;
  /** A picture covers the 3D view. */
  covered: boolean;
  tools: RenderToolWiring | undefined;
  actions: PictureActions;
  films: FilmActions;
  start: () => void;
  cancel: () => void;
  startIn: (size: RenderSizeName) => void;
  light: Pick<LightPanelProps, "onLight" | "onGround" | "onReset" | "onOwnLight" | "lampsLeft">;
  menus: Pick<RenderMenusProps, "onCamera" | "onView">;
}

export function useRenderWorkspace({ t, model, doc, on, scene, places, explosion, dirty, show, filmContext }: RenderWorkspaceOptions): RenderWorkspace {
  // A reload stays on the tab it was on (the address remembers it).
  const [fromUrl] = useState(() => readUrlState());
  const desk = useMemo(() => new RenderDesk({ session: model.render, pictures: model.pictures, films: model.films }, fromUrl.beside, fromUrl.make), [model, fromUrl]);
  const actions = usePictureActions(model, show);
  const films = useFilmActions(model, show);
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
      else if (note === "filmReady" || note === "filmPaused") {
        const key = note === "filmReady" ? "ready" : "paused";
        show({ text: t(on ? `main.film.${key}` : `main.film.${key}Elsewhere`), tone: note === "filmPaused" ? "warning" : "info" });
      } else if (!on) show({ text: t(`main.render.${note}Elsewhere`), tone: note === "failed" ? "warning" : "info" });
    });
  }, [desk, on, show, t]);
  // The picture program was taken by another window in the same moment: no picture and no failure, only this line.
  useEffect(() => {
    let seen = model.render.getState().last;
    return model.render.subscribe(() => {
      const { last } = model.render.getState();
      if (last === seen) return;
      seen = last;
      if (last?.kind === "busy") show({ text: t("main.film.busyOther"), tone: "warning" });
    });
  }, [model, show, t]);
  useEffect(() => desk.lights.sayWith(show), [desk, show]);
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

  // The lamps of the project light the view, as far as it can show it; a lamp that is being dragged already where it will be.
  const { lightEditor } = model;
  const [lamps] = useState(() => new LampsInView());
  const lit = useSyncExternalStore(lightEditor.subscribe, () => lightEditor.shown(model.document.getSnapshot()));
  const view = useModelView(model);
  useEffect(() => (on && scene ? lamps.attach(scene) : undefined), [on, scene, lamps]);
  useEffect(() => {
    if (!on) return lamps.show(null);
    lamps.show({
      doc: doc === model.document.getSnapshot() ? lit : doc,
      bodies: new Map(view.bodies.map((b) => [b.id, b])),
    });
  }, [on, lamps, lit, doc, view, model]);
  const lampsLeft = useSyncExternalStore(lamps.subscribe, () => lamps.getState().left);

  const run = useCallback((id: string, params: Record<string, unknown> = {}) => void model.commands.run(id, params, { source: "ui" }), [model]);
  /** A change of what the picture will look like: the model comes back, because it shows it. */
  const change = (id: string, params: Record<string, unknown>): void => {
    desk.show(null);
    run(id, params);
    desk.preview(null);
  };
  useEffect(() => {
    workspace.provideFilmContext(filmContext);
    return () => workspace.provideFilmContext(null);
  }, [workspace, filmContext]);

  const panel = useSyncExternalStore(desk.subscribe, () => desk.getState().panel);
  const make = useSyncExternalStore(desk.subscribe, () => desk.getState().make);
  useEffect(() => patchUrl({ beside: on && panel !== "light" ? panel : null, make: on && make !== "picture" ? make : null }), [on, panel, make]);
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
          filmChosen: make !== "picture" && model.films?.getState().available === true,
          appearance: () => {
            desk.show(null);
            desk.setPanel("surfaces");
          },
          appearanceOpen: panel === "surfaces",
        }
      : undefined,
    actions,
    films,
    start: () => {
      if (make === "picture") return run("render.start");
      // The preview turns the parts on the screen; the film is made of where they really are.
      flushSync(() => desk.setPreview(false));
      run("film.start", { kind: make });
    },
    startIn: (size) => run("render.start", { size }),
    cancel: () => run("render.cancel"),
    light: {
      lampsLeft,
      onLight: (patch) => change("render.setLight", patch),
      onGround: (patch) => change("render.setGround", patch),
      onOwnLight: (what) => {
        desk.show(null);
        void model.commands.run(what === "load" ? "render.loadLight" : "render.removeLight", {}, { source: "ui" }).then((answer) => {
          // Why a file was not taken is in the panel, in full.
          if (!answer.ok && model.ownLight.getState().failure === null) show({ text: answer.error.details?.["reason"] === "other_document" ? t("main.render.ownLight.otherProject") : commandErrorText(t, answer.error), tone: "warning" });
        });
      },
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
