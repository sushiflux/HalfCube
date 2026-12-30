// A film that is being calculated, in the status bar while the window is in another workspace: one builds on, and a click leads to it.
import { useI18n } from "../../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { Tip } from "../../../ui/Tip.tsx";
import { ProgressTrack } from "../render/PictureBar.tsx";
import { percentText, timeText } from "../render/render-model.ts";
import { filmKindKey, filmPercent } from "./film-model.ts";
import { useFilms } from "./film-hooks.ts";

export function FilmChip({ model, onOpen }: { model: HalfCubeModelImpl; onOpen: (film: string) => void }) {
  const { t, language } = useI18n();
  const film = useFilms(model).films.find((f) => f.phase === "running");
  if (!film) return null;
  const percent = filmPercent(film);
  return (
    <Tip label={t("main.film.toFilm")} side="top" align="end" fixed>
      <button type="button" onClick={() => onOpen(film.id)} data-testid="status-film" className="inline-flex h-[20px] cursor-pointer items-center gap-2 rounded-ctl px-1.5 font-medium whitespace-nowrap text-fg hover:bg-surface-2">
        {t(filmKindKey(film.kind))}
        <ProgressTrack percent={percent} className="w-24" />
        <span className="min-w-8 text-right tabular-nums">{percentText(percent, language)}</span>
        {film.secondsLeft === null ? null : <span className="font-normal text-muted max-[1100px]:hidden">{t("main.film.bar.rest", { time: timeText(t, film.secondsLeft * 1000) })}</span>}
      </button>
    </Tip>
  );
}
