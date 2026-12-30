// What the menu of the render button holds for films: the choice between picture, turntable and video as the first row, and for a film its animation, the quality
// with the time each would take, the size and the estimate.
import type { KeyboardEvent, ReactNode } from "react";
import { FILM_PIXELS, FILM_SIZES, type FilmSizeName } from "../../../film/settings.ts";
import { useI18n } from "../../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { settingsStore } from "../../../prefs/settings-runtime.ts";
import { RENDER_QUALITIES, type RenderQuality } from "../../../render/output.ts";
import { cx } from "../../../ui/cx.ts";
import { MenuHeading } from "../../../ui/FloatingMenu.tsx";
import { Glyph, type GlyphName } from "../../../ui/Glyph.tsx";
import { animationEnd, filmDuration, MAKINGS, pictureSizeOf, type Making } from "./film-model.ts";
import type { FilmChoice } from "./film-hooks.ts";
import { FilmEstimate } from "./FilmEstimate.tsx";

export const MAKING_GLYPH: Readonly<Record<Making, GlyphName>> = { picture: "workspaceRender", turntable: "turntable", animation: "animVideo" };

/** A connected bar of radio entries inside a menu; Left and Right move along it, Up and Down go on through the menu. */
function MenuSegments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: ReactNode; testId: string }[]; onChange: (value: T) => void }) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (by === 0) return;
    event.preventDefault();
    event.stopPropagation();
    const at = options.findIndex((o) => o.value === value);
    const next = options[(at + by + options.length) % options.length]!;
    onChange(next.value);
    event.currentTarget.querySelector<HTMLElement>(`[data-testid="${next.testId}"]`)?.focus();
  };
  return (
    <div role="group" aria-label={label} onKeyDown={onKeyDown} className="flex overflow-hidden rounded-ctl border border-line-strong">
      {options.map((option, i) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="menuitemradio"
            aria-checked={on}
            tabIndex={-1}
            data-testid={option.testId}
            onClick={() => onChange(option.value)}
            className={cx(
              "relative flex min-h-8 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 px-1.5 py-1 text-center text-[12.5px] leading-tight focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
              i > 0 && "border-l border-line",
              on ? "bg-primary-soft font-semibold text-fg" : "font-medium text-muted hover:bg-surface-2 hover:text-fg",
            )}
          >
            {option.label}
            {on ? <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-[3px] bg-primary" /> : null}
          </button>
        );
      })}
    </div>
  );
}

export function MakingSwitch({ making, onChange }: { making: Making; onChange: (making: Making) => void }) {
  const { t } = useI18n();
  return (
    <div className="px-3.5 pt-2 pb-2">
      <MenuSegments<Making>
        label={t("main.film.what")}
        value={making}
        onChange={onChange}
        options={MAKINGS.map((m) => ({
          value: m,
          testId: `render-make-${m}`,
          label: (
            <>
              <span aria-hidden="true" className="flex flex-none text-[17px]">
                <Glyph name={MAKING_GLYPH[m]} />
              </span>
              <span className="min-w-0 [overflow-wrap:anywhere]">{m === "picture" ? t("main.film.picture") : t(`main.film.kind.${m}`)}</span>
            </>
          ),
        }))}
      />
    </div>
  );
}

function Row({ on, initial, testId, onSelect, name, small, end }: { on: boolean; initial?: boolean; testId: string; onSelect: () => void; name: string; small?: string | undefined; end: string }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={on}
      tabIndex={-1}
      data-initial={initial ? "" : undefined}
      data-testid={testId}
      onClick={onSelect}
      className={cx(
        "relative flex min-h-8 w-full cursor-pointer items-center gap-3 py-1 pr-3.5 pl-3.5 text-left text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
        on ? "bg-primary-soft font-semibold" : "font-medium hover:bg-surface-2",
      )}
    >
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5">
        <span className="[overflow-wrap:anywhere]">{name}</span>
        {small ? <small className="text-[11.5px] font-normal text-muted">{small}</small> : null}
      </span>
      <span className="flex-none text-right text-[12px] font-normal text-muted tabular-nums">{end}</span>
      {on ? <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" /> : null}
    </button>
  );
}

export function FilmMenuBody({ model, choice, busy, onAnimation, onTrial, onCancelTrial }: { model: HalfCubeModelImpl; choice: FilmChoice; busy: boolean; onAnimation: (id: string) => void; onTrial: () => void; onCancelTrial: () => void }) {
  const { t, language } = useI18n();
  const { settings, animations, animation, plan } = choice;
  const asideOf = (q: RenderQuality): string | undefined =>
    q === "draft" || q === "standard" ? t(`main.render.qualityHint.${q}`) : q === RENDER_QUALITIES.at(-1) ? t("main.render.qualityHint.best") : undefined;
  const endMs = animationEnd(animation);
  const lacks = settings.kind === "animation" && !animation;
  return (
    <>
      {settings.kind === "animation" ? (
        lacks ? (
          <p data-testid="film-no-animation" className="px-3.5 pt-1 pb-2 text-[12.5px] leading-[1.45] text-muted">
            {t("main.film.noAnimation")}
          </p>
        ) : (
          <>
            <MenuHeading>{t("main.film.animation")}</MenuHeading>
            {animations
              .filter((a) => a.moves.length > 0)
              .map((a) => (
                <Row key={a.id} on={a.id === animation?.id} testId={`film-menu-animation-${a.id}`} onSelect={() => onAnimation(a.id)} name={a.name} end={t("main.render.seconds", { n: (Math.round(animationEnd(a) / 100) / 10).toLocaleString(language) })} />
              ))}
          </>
        )
      ) : null}
      <div className="flex justify-between gap-3 px-3.5 pt-1.5 pb-1 text-[11.5px] font-semibold text-muted">
        <span>{t("main.render.qualityHeading")}</span>
        <span>{t("main.film.time")}</span>
      </div>
      {RENDER_QUALITIES.map((q) => {
        const time = lacks ? null : model.films.plan({ ...settings, quality: q }, endMs).time;
        return (
          <Row
            key={q}
            on={q === settings.quality}
            initial={q === settings.quality}
            testId={`render-quality-${q}`}
            onSelect={() => settingsStore.setMany({ renderQuality: q })}
            name={t(`main.render.quality.${q}`)}
            small={asideOf(q)}
            end={time ? filmDuration(t, time.seconds) : "–"}
          />
        );
      })}
      <MenuHeading>{t("main.render.sizeHeading")}</MenuHeading>
      <div className="px-3.5 pb-2.5">
        <MenuSegments<FilmSizeName>
          label={t("main.render.sizeHeading")}
          value={settings.size}
          onChange={(size) => settingsStore.setMany({ renderSize: pictureSizeOf(size) })}
          options={FILM_SIZES.map((s) => ({
            value: s,
            testId: `render-size-${pictureSizeOf(s)}`,
            label: <span data-size={`${FILM_PIXELS[s].width}x${FILM_PIXELS[s].height}`}>{t(`main.render.size.${pictureSizeOf(s)}`)}</span>,
          }))}
        />
      </div>
      {!lacks && plan ? <FilmEstimate model={model} plan={plan} busy={busy} onTrial={onTrial} onCancelTrial={onCancelTrial} menu /> : null}
    </>
  );
}
