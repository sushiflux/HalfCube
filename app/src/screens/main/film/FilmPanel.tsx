// The tab of a film beside the model: how long a turn takes and which way, or which animation, the preview in the 3D view, and below how long it would take.
import { useState } from "react";
import { MAX_TURN_SECONDS, MIN_TURN_SECONDS, TURN_DIRECTIONS, type TurnDirection } from "../../../film/settings.ts";
import { useI18n } from "../../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { Button } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { Glyph } from "../../../ui/Glyph.tsx";
import { ScrollArea } from "../../../ui/ScrollArea.tsx";
import { Segmented } from "../../../ui/Segmented.tsx";
import { useDesk } from "../render/hooks.ts";
import type { RenderDesk } from "../render/render-desk.ts";
import { evenScale, SetupSlider } from "../render/SetupSlider.tsx";
import { animationEnd } from "./film-model.ts";
import { chooseTurn, useFilmChoice, useFilms } from "./film-hooks.ts";
import { FilmEstimate } from "./FilmEstimate.tsx";
import type { FilmActions } from "./use-film-actions.ts";

const SECONDS = { min: MIN_TURN_SECONDS, max: MAX_TURN_SECONDS, step: 1 };

export function FilmPanel({ model, desk, actions, viewApart }: { model: HalfCubeModelImpl; desk: RenderDesk; actions: FilmActions; viewApart: boolean }) {
  const { t, language } = useI18n();
  const { make, preview } = useDesk(desk);
  const state = useFilms(model);
  const choice = useFilmChoice(model, make);
  const { settings, animations, animation, plan } = choice;
  const lacks = settings.kind === "animation" && !animation;
  const running = state.preparing !== null || state.films.some((f) => f.phase === "running");
  // The value that is being dragged.
  const [drag, setDrag] = useState<number | null>(null);
  const seconds = drag ?? settings.seconds;
  const previewButton = (
    <Button
      size="sm"
      className="justify-self-start"
      data-testid="film-preview"
      aria-pressed={preview}
      disabled={lacks}
      icon={
        <span aria-hidden="true" className="flex text-[15px]">
          <Glyph name={preview ? "playerPause" : "playerPlay"} />
        </span>
      }
      onClick={() => desk.setPreview(!preview)}
    >
      {/* Both words take room, so the button keeps its width. */}
      <span className="grid text-left">
        <span className={cx("col-start-1 row-start-1", preview && "invisible")} aria-hidden={preview}>
          {t("main.film.preview")}
        </span>
        <span className={cx("col-start-1 row-start-1", !preview && "invisible")} aria-hidden={!preview}>
          {t("main.film.previewStop")}
        </span>
      </span>
    </Button>
  );
  return (
    <div data-testid="film-panel" className="flex min-h-0 flex-1 flex-col">
      <ScrollArea className="flex-1" viewportClassName="px-3.5 py-3">
        <div className="grid content-start gap-2">
          {settings.kind === "turntable" ? (
            <>
              <SetupSlider
                label={t("main.film.duration")}
                scale={evenScale(SECONDS)}
                from={MIN_TURN_SECONDS}
                value={seconds}
                text={t("main.render.seconds", { n: seconds })}
                end={<SecondsField value={seconds} onChange={(value) => chooseTurn(model, { seconds: value })} />}
                onPreview={setDrag}
                onCommit={(value) => {
                  setDrag(null);
                  chooseTurn(model, { seconds: value });
                }}
                onCancel={() => setDrag(null)}
                testId="film-duration"
              />
              <div className="flex items-center gap-2.5">
                <span className="min-w-[72px] flex-none text-[12.5px] font-medium">{t("main.film.direction")}</span>
                <Segmented<TurnDirection>
                  label={t("main.film.direction")}
                  size="sm"
                  className="min-w-0 flex-1 [&>*]:flex-1 [&_[role=radio]]:w-full [&_[role=radio]]:justify-center"
                  value={settings.direction}
                  onChange={(direction) => chooseTurn(model, { direction })}
                  options={TURN_DIRECTIONS.map((direction) => ({
                    value: direction,
                    testId: `film-direction-${direction}`,
                    tip: t(`main.film.${direction}Tip`),
                    label: (
                      <>
                        <span aria-hidden="true" className="flex text-[17px]">
                          <Glyph name={direction === "left" ? "turnLeft" : "turnRight"} />
                        </span>
                        {t(`main.film.${direction}`)}
                      </>
                    ),
                  }))}
                />
              </div>
              <p className="my-0.5 text-[12.5px] leading-[1.45] font-medium text-muted">{t("main.film.fromView")}</p>
            </>
          ) : lacks ? (
            <p data-testid="film-no-animation" className="text-[12.5px] leading-[1.45] font-medium text-muted">
              {t("main.film.noAnimation")}
            </p>
          ) : (
            <>
              <h4 className="text-[12px] font-semibold text-muted">{t("main.film.animation")}</h4>
              <div role="radiogroup" aria-label={t("main.film.animation")} className="-mx-3.5 grid">
                {animations
                  .filter((a) => a.moves.length > 0)
                  .map((a) => {
                    const on = a.id === animation?.id;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        data-testid={`film-animation-${a.id}`}
                        onClick={() => {
                          desk.setPreview(false);
                          model.films.choose({ animation: a.id });
                        }}
                        className={cx(
                          "relative flex min-h-8 cursor-pointer items-center justify-between gap-3 px-3.5 py-1 text-left text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                          on ? "bg-primary-soft font-semibold" : "font-medium hover:bg-surface-2",
                        )}
                      >
                        <span className="min-w-0 [overflow-wrap:anywhere]">{a.name}</span>
                        <span className="flex-none text-[12px] font-normal text-muted tabular-nums">{t("main.render.seconds", { n: (Math.round(animationEnd(a) / 100) / 10).toLocaleString(language) })}</span>
                        {on ? <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" /> : null}
                      </button>
                    );
                  })}
              </div>
              <p className="my-0.5 text-[12.5px] leading-[1.45] font-medium text-muted">{t("main.film.animationHint")}</p>
              {/* Its room is taken from the start, so the button below it stays where it is. */}
              <p data-testid="film-video-whole" className={cx("text-[12.5px] leading-[1.45] font-medium text-fg", !viewApart && "invisible")}>
                {t("main.film.videoWhole")}
              </p>
            </>
          )}
          {lacks ? null : previewButton}
        </div>
      </ScrollArea>
      {!running && !lacks && plan ? <FilmEstimate model={model} plan={plan} busy={running} onTrial={() => actions.trial(settings)} onCancelTrial={actions.cancelTrial} /> : null}
    </div>
  );
}

/** The duration as a number: a value out of range stays in the field, turns it red and says the rule; it is not taken over. */
function SecondsField({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const { t } = useI18n();
  const [typed, setTyped] = useState<string | null>(null);
  const number = typed === null ? value : /^\s*\d+\s*$/.test(typed) ? Number(typed) : NaN;
  const bad = !(number >= MIN_TURN_SECONDS && number <= MAX_TURN_SECONDS);
  const rule = t("main.film.durationRule", { min: MIN_TURN_SECONDS, max: MAX_TURN_SECONDS });
  return (
    <span className="relative flex-none">
      <span className={cx("flex h-7 w-[64px] items-center gap-1 rounded-ctl border bg-surface px-2 focus-within:outline-2 focus-within:outline-primary", bad ? "border-destructive" : "border-line-strong")}>
        <input
          inputMode="numeric"
          autoComplete="off"
          aria-label={`${t("main.film.duration")}, ${t("main.film.seconds")}`}
          aria-invalid={bad || undefined}
          data-testid="film-seconds"
          value={typed ?? String(value)}
          onChange={(event) => {
            const text = event.target.value;
            setTyped(text);
            const n = /^\s*\d+\s*$/.test(text) ? Number(text) : NaN;
            if (n >= MIN_TURN_SECONDS && n <= MAX_TURN_SECONDS) onChange(n);
          }}
          onBlur={() => setTyped(null)}
          className="w-full min-w-0 bg-transparent text-right text-[12.5px] tabular-nums outline-none"
        />
        <span aria-hidden="true" className="text-[11.5px] text-muted">
          {t("main.film.secondsUnit")}
        </span>
      </span>
      {/* Laid over what follows, so nothing moves for it. */}
      {bad ? (
        <span role="alert" data-testid="film-seconds-rule" className="absolute top-full right-0 z-[1] mt-1 w-[210px] rounded-ctl border border-destructive bg-surface px-2 py-1 text-right text-[11.5px] leading-[1.35] text-error shadow-card">
          {rule}
        </span>
      ) : null}
    </span>
  );
}
