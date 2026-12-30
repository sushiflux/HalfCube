// The films of the program as React state, and what the view would make right now.
import { useCallback, useSyncExternalStore } from "react";
import type { FilmPlan, FilmState } from "../../../film/types.ts";
import type { FilmSettings } from "../../../film/settings.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { settingsStore, useSettings } from "../../../prefs/settings-runtime.ts";
import { animationsOf } from "../../../document/animations.ts";
import type { RenderAspect } from "../../../document/render-setup.ts";
import type { Animation } from "../../../document/types.ts";
import { useDocument } from "../hooks.ts";
import { useDesk } from "../render/hooks.ts";
import type { RenderDesk } from "../render/render-desk.ts";
import { FILM_ASPECT, filmChoice, filmSizeOf, NO_FILMS, type Making } from "./film-model.ts";

export function useFilms(model: Pick<HalfCubeModelImpl, "films">): FilmState {
  const films = model.films as HalfCubeModelImpl["films"] | undefined;
  const subscribe = useCallback((listener: () => void) => films?.subscribe(listener) ?? (() => undefined), [films]);
  return useSyncExternalStore(subscribe, () => films?.getState() ?? NO_FILMS);
}

export interface FilmChoice {
  settings: FilmSettings;
  animations: readonly Animation[];
  animation: Animation | undefined;
  plan: FilmPlan | null;
}

/** What a film started now would be. `making` "picture": the plan of the film chosen last, for the menu. */
export function useFilmChoice(model: HalfCubeModelImpl, making: Making): FilmChoice {
  const state = useFilms(model);
  const doc = useDocument(model);
  const { renderQuality, renderSize, filmSeconds, filmDirection } = useSettings();
  const animations = animationsOf(doc);
  const kind = making === "picture" ? state.settings.kind : making;
  const { settings, animation, endMs } = filmChoice({ ...state.settings, kind, quality: renderQuality, size: filmSizeOf(renderSize), seconds: Number(filmSeconds), direction: filmDirection }, animations);
  return { settings, animations, animation, plan: (model.films as HalfCubeModelImpl["films"] | undefined)?.plan(settings, endMs) ?? null };
}

/** Duration and direction of a turn: remembered on this PC, and told to the store at once. */
export function chooseTurn(model: Pick<HalfCubeModelImpl, "films">, patch: Partial<Pick<FilmSettings, "seconds" | "direction">>): void {
  settingsStore.setMany({ ...(patch.seconds === undefined ? {} : { filmSeconds: String(patch.seconds) }), ...(patch.direction ? { filmDirection: patch.direction } : {}) });
  model.films.choose(patch);
}

/** The shape of the frame in the view: a film is always 16 : 9, a picture has the format chosen for it (which stays remembered meanwhile). */
export function useFrameAspect(model: HalfCubeModelImpl, desk: RenderDesk, format: RenderAspect): { aspect: RenderAspect; film: boolean } {
  const { make } = useDesk(desk);
  const film = useFilms(model).available && make !== "picture";
  return { aspect: film ? FILM_ASPECT : format, film };
}
