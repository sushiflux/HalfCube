// The button that makes a picture or a film, at the right end of the tool row: the left half starts at once, the right half says with which quality and size and
// opens the choice, for a film also how long it would take. All of it is remembered. The menu stays open while something is chosen, because one usually looks at
// both.
import { useState } from "react";
import { renderSetupOf } from "../../../document/render-setup.ts";
import { useT } from "../../../i18n/runtime.ts";
import { filmDuration, filmSizeOf, MAKINGS, pictureSizeOf } from "../film/film-model.ts";
import { useFilmChoice, useFilms } from "../film/film-hooks.ts";
import { FilmMenuBody, MAKING_GLYPH, MakingSwitch } from "../film/FilmMenu.tsx";
import type { FilmActions } from "../film/use-film-actions.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { settingsStore, useSettings } from "../../../prefs/settings-runtime.ts";
import { pixelsOf, RENDER_QUALITIES, RENDER_SIZES, type RenderQuality } from "../../../render/output.ts";
import { cx } from "../../../ui/cx.ts";
import { FloatingMenu, MenuHeading, MenuItem, MenuNote, MenuSeparator } from "../../../ui/FloatingMenu.tsx";
import { Glyph } from "../../../ui/Glyph.tsx";
import { releaseFocusOnPress } from "../../../ui/pointer-focus.ts";
import { Tip } from "../../../ui/Tip.tsx";
import { useDocument } from "../hooks.ts";
import { useDesk, useRenderSession } from "./hooks.ts";
import { tookKey, type RenderDesk } from "./render-desk.ts";
import { timeText } from "./render-model.ts";

const HALF = "relative flex h-full cursor-pointer items-center whitespace-nowrap text-on-primary hover:bg-[color-mix(in_srgb,var(--c-on-primary)_13%,transparent)] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-on-primary";

export function RenderButton({ model, desk, blocked, onStart, films }: { model: HalfCubeModelImpl; desk: RenderDesk; blocked: string | undefined; onStart: () => void; films: FilmActions }) {
  const t = useT();
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const { renderQuality: quality, renderSize: size } = useSettings();
  const { job } = useRenderSession(model);
  const { menu, took, make } = useDesk(desk);
  const filmState = useFilms(model);
  const choiceOfFilm = useFilmChoice(model, make);
  const { aspect } = renderSetupOf(useDocument(model));
  const choice = `${t(`main.render.quality.${quality}`)} · ${t(`main.render.size.${size}`)}`;
  // Without films (nothing to make them with) the button is the one for pictures.
  const making = filmState.available ? make : "picture";
  const running = filmState.preparing !== null || filmState.films.some((f) => f.phase === "running");
  const lacks = making === "animation" && !choiceOfFilm.animation;
  const off = blocked ?? (running ? t("main.film.busy") : job ? t("main.render.busy") : lacks ? t("main.film.noAnimation") : undefined);
  // A film in the menu says its time beside the button too, except while one is being calculated.
  const planned = choiceOfFilm.plan;
  const duration = making === "picture" || running || lacks ? null : planned?.time ? t("main.film.aboutShort", { time: filmDuration(t, planned.time.seconds) }) : t("main.film.unknownShort");
  const startLabel = (m: (typeof MAKINGS)[number]): string => (m === "picture" ? t("main.render.start") : t(`main.film.start.${m}`));
  const shownSize = making === "picture" ? size : pictureSizeOf(filmSizeOf(size));
  const open = menu === "quality";
  // Only what helps to choose: the ends of the list and the usual one.
  const asideOf = (q: RenderQuality): string | undefined =>
    q === "draft" || q === "standard" ? t(`main.render.qualityHint.${q}`) : q === RENDER_QUALITIES.at(-1) ? t("main.render.qualityHint.best") : undefined;
  const time = took.get(tookKey(quality, size));
  return (
    <div ref={setBox} data-testid="render-split" data-hint="renderStart" className="flex h-10 items-stretch rounded-ctl bg-primary">
      <Tip label={off ?? (making === "picture" ? t("main.render.startTip", { choice }) : t("main.film.startTip", { choice: `${t(`main.render.quality.${quality}`)} · ${t(`main.render.size.${shownSize}`)}` }))} align="end" fixed>
        <button
          type="button"
          aria-disabled={off !== undefined || undefined}
          data-testid="render-start"
          onMouseDown={releaseFocusOnPress}
          onClick={() => {
            if (off !== undefined) return;
            desk.setMenu(null);
            onStart();
          }}
          className={cx(HALF, "gap-2 rounded-l-ctl pr-4 pl-3 text-[14px] font-semibold", off !== undefined && "cursor-not-allowed!")}
        >
          <span className={cx("flex items-center gap-2", off !== undefined && "opacity-[0.62]")}>
            <span aria-hidden="true" className="flex text-[20px] [--c-fn:currentColor]">
              <Glyph name={MAKING_GLYPH[making]} />
            </span>
            {/* Every word lies in the same cell, so the button keeps its width whatever it makes. */}
            <span className="grid text-left">
              {MAKINGS.map((m) => (
                <span key={m} aria-hidden={m !== making} className={cx("col-start-1 row-start-1", m !== making && "invisible")} {...(m === making ? { "data-testid": "render-start-label" } : {})}>
                  {startLabel(m)}
                </span>
              ))}
            </span>
          </span>
        </button>
      </Tip>
      <span aria-hidden="true" className="my-2 w-px bg-on-primary opacity-40" />
      <Tip label={open ? "" : t("main.render.choose")} align="end" fixed>
        <button
          type="button"
          aria-label={`${t("main.render.choose")}: ${t(`main.render.quality.${quality}`)} · ${t(`main.render.size.${shownSize}`)}${duration ? `, ${duration}` : ""}`}
          aria-haspopup="menu"
          aria-expanded={open}
          data-testid="render-choose"
          onClick={() => desk.toggleMenu("quality")}
          className={cx(HALF, "gap-1.5 rounded-r-ctl pr-2.5 pl-3 text-[12.5px] font-medium")}
        >
          {/* Every choice lies in the same cell, so the button is as wide as the longest and nothing beside it moves. */}
          <span className="grid text-left">
            {RENDER_QUALITIES.flatMap((q) =>
              RENDER_SIZES.map((s) => {
                const on = q === quality && s === shownSize;
                return (
                  <span key={`${q}/${s}`} aria-hidden={!on} className={cx("col-start-1 row-start-1 whitespace-nowrap", !on && "invisible")}>
                    <span {...(on ? { "data-testid": "render-choice" } : {})}>{`${t(`main.render.quality.${q}`)} · ${t(`main.render.size.${s}`)}`}</span>
                    {/* How long a film would take follows the choice directly; its room is taken in every line, also while none is said. */}
                    {making === "picture" ? null : (
                      <span className={cx("max-[1100px]:hidden", duration === null && "invisible")}>
                        {" · "}
                        <b className="font-semibold" {...(on && duration !== null ? { "data-testid": "render-duration" } : {})}>
                          {duration ?? t("main.film.unknownShort")}
                        </b>
                      </span>
                    )}
                  </span>
                );
              }),
            )}
          </span>
          <span aria-hidden="true" className="flex text-[14px]">
            <Glyph name="chevronDown" />
          </span>
        </button>
      </Tip>
      {open && box ? (
        <FloatingMenu
          anchor={{ el: box }}
          label={t("main.render.choose")}
          width={Math.max(336, box.offsetWidth)}
          testId="render-menu"
          onClose={(focusBack) => {
            desk.setMenu(null);
            if (focusBack) box?.querySelector<HTMLElement>("[data-testid=render-choose]")?.focus();
          }}
        >
          {filmState.available ? <MakingSwitch making={making} onChange={(m) => desk.setMake(m)} /> : null}
          {making === "picture" ? (
            <>
              <MenuHeading>{t("main.render.qualityHeading")}</MenuHeading>
              {RENDER_QUALITIES.map((q) => (
                <MenuItem key={q} role="menuitemradio" checked={q === quality} initial={q === quality} label={t(`main.render.quality.${q}`)} aside={asideOf(q)} testId={`render-quality-${q}`} onSelect={() => settingsStore.setMany({ renderQuality: q })} />
              ))}
              <MenuSeparator />
              <MenuHeading>{t("main.render.sizeHeading")}</MenuHeading>
              {RENDER_SIZES.map((s) => {
                const { width, height } = pixelsOf(s, aspect);
                return <MenuItem key={s} role="menuitemradio" checked={s === size} label={t(`main.render.size.${s}`)} aside={`${width} × ${height}`} testId={`render-size-${s}`} onSelect={() => settingsStore.setMany({ renderSize: s })} />;
              })}
              <MenuNote testId="render-time">{time === undefined ? t("main.render.notMeasured") : t("main.render.measured", { time: timeText(t, time) })}</MenuNote>
            </>
          ) : (
            <FilmMenuBody
              model={model}
              choice={choiceOfFilm}
              busy={running || job !== null}
              onAnimation={(id) => model.films.choose({ animation: id })}
              onTrial={() => films.trial(choiceOfFilm.settings)}
              onCancelTrial={films.cancelTrial}
            />
          )}
        </FloatingMenu>
      ) : null}
    </div>
  );
}
