// What can be done with a film: measure with a trial picture, pause it, go on with it, save it as a video and delete it (after a question, because a film
// cannot be brought back). What goes wrong is in the state of the films and shown over the view.
import { useMemo } from "react";
import { branding } from "../../../branding.ts";
import type { Film, FilmResult } from "../../../film/types.ts";
import type { FilmSettings } from "../../../film/settings.ts";
import { useI18n } from "../../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { settingsStore } from "../../../prefs/settings-runtime.ts";
import { useConfirm } from "../../../ui/Confirm.tsx";
import type { StatusMessage } from "../use-status-line.ts";
import { filmFileName, filmKindKey } from "./film-model.ts";
import { filmViewOf } from "./film-view.ts";

export interface FilmActions {
  trial: (settings: FilmSettings) => void;
  cancelTrial: () => void;
  cancelPreparing: () => void;
  pause: (film: string) => void;
  resume: (film: string) => Promise<void>;
  save: (film: Film) => Promise<void>;
  cancelSave: () => void;
  remove: (film: string) => Promise<void>;
  removeBroken: (film: string) => Promise<void>;
  dismissFailure: () => void;
}

export function useFilmActions(model: HalfCubeModelImpl, show: (message: StatusMessage) => void): FilmActions {
  const { t } = useI18n();
  const confirm = useConfirm();
  return useMemo<FilmActions>(() => {
    const films = (): HalfCubeModelImpl["films"] => model.films;
    // After the question the keyboard is where it was; when that went with the film, at the model. The dialog needs a moment to leave.
    const focusAgain = (from: Element | null): void =>
      void setTimeout(() => {
        const now = document.activeElement;
        if (now && now !== document.body && document.getElementById("root")?.contains(now)) return;
        const to = from?.isConnected ? (from as HTMLElement) : document.querySelector<HTMLElement>("[data-testid=render-strip] [data-tile]");
        to?.focus();
      }, 300);
    const ask = async (film: string, text: string): Promise<void> => {
      const from = document.activeElement;
      const yes = await confirm({ title: t("main.film.remove.title"), message: text, confirmLabel: t("main.film.remove.confirm"), cancelLabel: t("main.film.remove.keep"), tone: "destructive" });
      if (yes) await films().delete(film);
      focusAgain(from);
    };
    // Another calculation was faster: said in the status bar, nothing has happened.
    const unlessBusy = (result: FilmResult): void => {
      if (!result.ok && result.reason === "busy") show({ text: t("main.film.busyOther"), tone: "warning" });
    };
    return {
      trial: (settings) => {
        const view = filmViewOf(model.commands.workspace, settingsStore.getState().renderDevice);
        if (!view) return;
        films().choose(settings);
        void films().trial(view).then(unlessBusy);
      },
      cancelTrial: () => void model.render.cancel(),
      cancelPreparing: () => films().cancelStart(),
      pause: (film) => void films().pause(film),
      resume: async (film) => unlessBusy(await films().resume(film)),
      save: async (film) => {
        const result = await films().saveVideo(film.id, {
          suggestedName: filmFileName(film.project, t(filmKindKey(film.kind))),
          labels: { title: t("main.film.saveTitle"), filterName: t("main.film.filterName") },
        });
        // Only another video being written stands in the way of saving; a calculation does not.
        if (!result.ok && result.reason === "busy") show({ text: t("main.film.busySaving"), tone: "warning" });
        if (result.ok) show({ text: t("main.film.saved", { name: result.name }), tone: "info" });
      },
      cancelSave: () => films().cancelSave(),
      remove: async (id) => {
        const film = films().getState().films.find((f) => f.id === id);
        if (!film) return;
        await ask(id, film.phase === "finished" ? t("main.film.remove.textFinished") : t("main.film.remove.text", { done: film.done, product: branding.name }));
      },
      removeBroken: (id) => ask(id, t("main.film.remove.textBroken")),
      dismissFailure: () => films().dismissFailure(),
    };
  }, [model, show, t, confirm]);
}
