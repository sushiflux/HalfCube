// How long a film would take and how much room it needs, said before the start, in the menu of the button and under the settings of the film. Without a measured
// picture it says so and offers to render one as a test. The box keeps its least height, so what it says next does not move the rows above it.
import { useState, useEffect } from "react";
import { useI18n } from "../../../i18n/runtime.ts";
import type { FilmPlan } from "../../../film/types.ts";
import { formatBytes } from "../../../files/when.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { cx } from "../../../ui/cx.ts";
import { useRenderSession } from "../render/hooks.ts";
import { ProgressTrack } from "../render/PictureBar.tsx";
import { percentOf, percentText } from "../render/render-model.ts";
import { eachText, filmDuration, finishText } from "./film-model.ts";

const LINK = "h-7 cursor-pointer justify-self-start rounded-ctl px-2 -ml-2 text-left text-[12.5px] font-medium text-primary hover:bg-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-45";

export function FilmEstimate({ model, plan, busy, onTrial, onCancelTrial, menu = false }: { model: HalfCubeModelImpl; plan: FilmPlan; busy: boolean; onTrial: () => void; onCancelTrial: () => void; menu?: boolean }) {
  const { t, language } = useI18n();
  const { job, phase } = useRenderSession(model);
  const trial = job?.trial ? job : null;
  // "Ready around ..." moves on with the clock.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const percent = trial ? percentOf(phase, trial) : 0;
  return (
    <div data-testid="film-estimate" className={cx("grid min-h-[112px] content-start gap-1 bg-surface-2 px-3.5 py-2.5 text-[12.5px] leading-[1.45]", menu && "border-t border-line")}>
      {trial ? (
        <>
          <b className="text-[13px] font-semibold">{t("main.film.estimate.trying")}</b>
          <span className="flex items-center gap-2">
            <ProgressTrack percent={percent} className="min-w-0 flex-1" />
            <span className="min-w-9 text-right tabular-nums">{percentText(percent, language)}</span>
          </span>
          <button type="button" role={menu ? "menuitem" : undefined} tabIndex={menu ? -1 : undefined} data-testid="film-trial-cancel" onClick={onCancelTrial} className={LINK}>
            {t("main.render.cancel")}
          </button>
        </>
      ) : plan.time === null ? (
        <>
          <b className="text-[13px] font-semibold">{t("main.film.estimate.unknown")}</b>
          <span className="text-muted">{t("main.film.estimate.unknownText")}</span>
          <button type="button" role={menu ? "menuitem" : undefined} tabIndex={menu ? -1 : undefined} data-testid="film-trial" disabled={busy} onClick={onTrial} className={LINK}>
            {t("main.film.estimate.try")}
          </button>
        </>
      ) : (
        <>
          <b className="text-[13px] font-semibold" data-testid="film-estimate-time">
            {t("main.film.estimate.head", { time: filmDuration(t, plan.time.seconds) })}
          </b>
          <span className="text-muted">
            {t("main.film.estimate.text", { count: plan.count, each: eachText(t, language, plan.time.secondsPerPicture), when: finishText(t, language, now, plan.time.seconds) })}
          </span>
        </>
      )}
      {trial ? null : plan.fits === false ? (
        <span className="font-medium text-error" data-testid="film-nospace">
          {t("main.film.estimate.noSpace", { free: formatBytes(model.films.getState().freeBytes ?? 0, language) })} {t("main.film.estimate.space", { size: formatBytes(plan.bytes, language) })}
        </span>
      ) : (
        <span className="text-muted">{t("main.film.estimate.space", { size: formatBytes(plan.bytes, language) })}</span>
      )}
    </div>
  );
}
