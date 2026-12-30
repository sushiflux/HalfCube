// A film over the 3D view: the finished pictures to look at and play, the bar under them, and what keeps a film from going on. Only calculated pictures are
// ever shown; nothing is put in between.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { branding } from "../../../branding.ts";
import { filmFailureText, type FilmFailure } from "../../../film/failure.ts";
import { FilmPictureError } from "../../../film/pictures.ts";
import type { Film, FilmState } from "../../../film/types.ts";
import { formatBytes } from "../../../files/when.ts";
import { useI18n } from "../../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { Button } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { ErrorNotice } from "../../../ui/ErrorNotice.tsx";
import { Glyph, type GlyphName } from "../../../ui/Glyph.tsx";
import { ScrollArea } from "../../../ui/ScrollArea.tsx";
import { Tip } from "../../../ui/Tip.tsx";
import { ProgressTrack } from "../render/PictureBar.tsx";
import { percentText, timeText } from "../render/render-model.ts";
import { pictureSizeOf, placeText, filmPercent } from "./film-model.ts";
import type { FilmActions } from "./use-film-actions.ts";

const CARD = "pointer-events-auto rounded-card border border-line-strong bg-surface text-fg shadow-card";
const ICON = "grid size-[34px] flex-none cursor-pointer place-items-center rounded-ctl text-[18px] text-muted hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-45";

/** Where the bar of a film stands: over the lower edge of the view, never wider than it. */
function Card({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  // A button of the bar is exchanged for another when the film changes ("Anhalten" for "Weiterrechnen"): the focus goes on to the new one, never to the page.
  const focused = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const last = focused.current;
    if (!last || last.isConnected || document.activeElement !== document.body) return;
    const card = box.current;
    (card?.querySelector<HTMLElement>("[data-bar-actions] button:not(:disabled)") ?? card?.querySelector<HTMLElement>("button:not(:disabled)"))?.focus();
  });
  const box = useRef<HTMLDivElement>(null);
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-[4] flex justify-center px-3">
      <div ref={box} onFocus={(event) => (focused.current = event.target)} role="group" aria-label={label} data-overlay="" data-testid={testId} className={cx(CARD, "grid w-[min(620px,100%)] gap-1 px-2 py-1.5 text-[13px]")}>
        {children}
      </div>
    </div>
  );
}

function IconButton({ glyph, label, testId, disabled, onClick }: { glyph: GlyphName; label: string; testId: string; disabled?: boolean; onClick: () => void }) {
  return (
    <Tip label={label} side="top" fixed>
      <button type="button" aria-label={label} data-testid={testId} disabled={disabled} onClick={onClick} className={ICON}>
        <Glyph name={glyph} />
      </button>
    </Tip>
  );
}

const icon = (name: GlyphName) => (
  <span aria-hidden="true" className="flex text-[15px]">
    <Glyph name={name} />
  </span>
);

// ---- what went wrong -----------------------------------------------------------------------------------------------------------------

export function FilmNotice({ failure, onClose }: { failure: FilmFailure; onClose?: () => void }) {
  const { t, language } = useI18n();
  const { code, headline, details } = filmFailureText(t, language, failure);
  const internal = failure.kind === "film" && failure.reason === "internal";
  return (
    <ErrorNotice
      headline={headline}
      code={code}
      details={details}
      reportable={internal ? "small" : false}
      data-testid="film-failure"
      detailsMaxHeight="min(20vh, 220px)"
      className="pointer-events-auto w-full"
      {...(onClose ? { close: { label: t("main.render.dismiss"), onClick: onClose, testId: "film-failure-close" } } : {})}
    />
  );
}

/** What the film says about itself: why it paused, or why the rest cannot be calculated. */
function filmsOwn(film: Film): FilmFailure | null {
  if (film.failure) return film.failure;
  if (film.phase === "finished" || film.rest === "possible") return null;
  return { kind: "film", reason: film.rest, detail: "" };
}

/** Laid over the view from its top, so nothing moves for it: the failure of the last action and that of the film that is shown. Unfolded it may cover the bar. */
export function FilmNotices({ state, film, actions }: { state: FilmState; film: Film | undefined; actions: FilmActions }) {
  const own = film ? filmsOwn(film) : null;
  if (!own && !state.failure) return null;
  return (
    <div data-testid="film-notices" className="pointer-events-none absolute inset-2 z-[6] [container-type:size]">
      <ScrollArea edgeCues className="pointer-events-auto mx-auto w-[min(520px,100%)]" viewportClassName="max-h-[100cqh]">
        <div data-overlay="" className="grid gap-2">
          {state.failure ? <FilmNotice failure={state.failure} onClose={actions.dismissFailure} /> : null}
          {own ? <FilmNotice failure={own} /> : null}
        </div>
      </ScrollArea>
    </div>
  );
}

// ---- playing -------------------------------------------------------------------------------------------------------------------------

/** The place in the finished pictures and whether they run. */
function usePlayer(model: HalfCubeModelImpl, film: Film, width: number) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [place, setPlace] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [lost, setLost] = useState<FilmFailure | null>(null);
  const playback = useRef<ReturnType<HalfCubeModelImpl["films"]["play"]> | null>(null);
  const { id, done, fps } = film;
  const at = Math.min(place, Math.max(0, done - 1));
  const has = done > 0;

  useEffect(() => {
    const opened = model.films.play(id, width);
    playback.current = opened;
    return () => {
      playback.current = null;
      opened.close();
    };
  }, [model, id, width]);

  const draw = useRef((bitmap: ImageBitmap): void => {
    const el = canvas.current;
    if (!el) return;
    if (el.width !== bitmap.width || el.height !== bitmap.height) {
      el.width = bitmap.width;
      el.height = bitmap.height;
    }
    el.getContext("2d")?.drawImage(bitmap, 0, 0);
    el.dataset.drawn = "true";
  });

  useEffect(() => {
    if (!has) return;
    let gone = false;
    playback.current?.load(at).then(
      (bitmap) => {
        if (gone) return;
        setLost(null);
        draw.current(bitmap);
      },
      (error: unknown) => {
        if (!gone && error instanceof FilmPictureError) setLost({ kind: "film", ...error.problem });
      },
    );
    return () => {
      gone = true;
    };
  }, [at, has, id, width]);

  // Where playing begins; the place moves on while it plays.
  const from = useRef(at);
  useEffect(() => {
    from.current = at;
  }, [at]);

  useEffect(() => {
    if (!playing || !has) return;
    let frame = 0, last = performance.now(), here = from.current;
    const step = (now: number): void => {
      frame = requestAnimationFrame(step);
      if (now - last < 1000 / fps - 2) return;
      // Round and round through what is finished; a picture that is not there yet is waited for, never left out.
      const next = here + 1 >= done ? 0 : here + 1;
      if (!playback.current?.peek(next)) return;
      last = now;
      here = next;
      setPlace(next);
    };
    playback.current?.peek(here);
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, has, done, fps, id, width]);

  return {
    canvas,
    at,
    playing: playing && has,
    lost,
    toggle: () => setPlaying((p) => !p),
    seek: (to: number) => {
      setPlaying(false);
      setPlace(Math.max(0, Math.min(done - 1, Math.round(to))));
    },
  };
}

function Track({ film, at, onSeek }: { film: Film; at: number; onSeek: (to: number) => void }) {
  const { t, language } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const { count, done, fps } = film;
  const share = (n: number): number => (count > 0 ? Math.min(100, (100 * n) / count) : 0);
  const toPointer = (event: PointerEvent): void => {
    const rect = box.current?.getBoundingClientRect();
    if (rect && rect.width > 0) onSeek(((event.clientX - rect.left) / rect.width) * count);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    const step = Math.max(1, Math.round(count / 50));
    const to = { ArrowLeft: at - step, ArrowDown: at - step, ArrowRight: at + step, ArrowUp: at + step, Home: 0, End: done - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    onSeek(to);
  };
  return (
    <div
      role="slider"
      tabIndex={done > 0 ? 0 : -1}
      aria-disabled={done === 0 || undefined}
      aria-label={t("main.film.bar.place")}
      aria-valuemin={0}
      aria-valuemax={count - 1}
      aria-valuenow={at}
      aria-valuetext={placeText(t, language, at, fps)}
      data-testid="film-place"
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        if (event.button !== 0 || done === 0) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        toPointer(event);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) toPointer(event);
      }}
      className="relative mx-1.5 h-7 min-w-0 flex-1 cursor-pointer touch-none rounded-sm focus-visible:outline-2 focus-visible:outline-primary"
    >
      <div ref={box} className="relative h-full">
        <i aria-hidden="true" className="absolute inset-x-0 top-3 h-1 rounded-sm bg-line-strong" />
        <i aria-hidden="true" data-testid="film-finished" className="absolute top-3 left-0 h-1 rounded-sm bg-primary opacity-55" style={{ width: `${share(done)}%` }} />
        {done > 0 ? <i aria-hidden="true" className="absolute top-[7px] -ml-[7px] box-border size-3.5 rounded-full border-2 border-primary bg-surface" style={{ left: `${share(at)}%` }} /> : null}
      </div>
    </div>
  );
}

// ---- the film ------------------------------------------------------------------------------------------------------------------------

export interface FilmViewProps {
  model: HalfCubeModelImpl;
  film: Film;
  state: FilmState;
  /** It was paused already when the program started. */
  reopened: boolean;
  actions: FilmActions;
  /** How wide the picture is on the screen, CSS px. */
  width: number;
  /** Puts the picture into its place over the view, with the bar below it. */
  sheet: (picture: ReactNode) => ReactNode;
}

export function FilmView({ model, film, state, reopened, actions, width, sheet }: FilmViewProps) {
  const { t, language } = useI18n();
  // In steps, so a window that is dragged does not open the film anew with every pixel.
  const player = usePlayer(model, film, Math.ceil((width * window.devicePixelRatio) / 160) * 160);
  // Going on takes a moment; the button says so and cannot be pressed twice.
  const [resuming, setResuming] = useState(false);
  const resume = (): void => {
    setResuming(true);
    void actions.resume(film.id).finally(() => setResuming(false));
  };
  const { done, count, phase } = film;
  const running = phase === "running";
  const elsewhere = phase === "elsewhere";
  const saving = state.saving?.film === film.id ? state.saving : null;
  const facts = t("main.film.bar.facts", { seconds: placeText(t, language, count, film.fps), size: t(`main.render.size.${pictureSizeOf(film.size)}`) });
  const playLabel = player.playing ? t("main.film.bar.stopPlaying") : t("main.film.bar.play");
  const saveButton = (label: string, tip?: string) => {
    const button = (
      <Button size="sm" data-testid="film-save" disabled={done === 0 || state.saving !== null} onClick={() => void actions.save(film)} icon={icon("deviceFloppy")}>
        {label}
      </Button>
    );
    return tip ? (
      <Tip label={tip} side="top" align="end" fixed>
        {button}
      </Tip>
    ) : (
      button
    );
  };
  return (
    <>
      {sheet(
        <>
          <canvas ref={player.canvas} aria-hidden="true" data-testid="film-picture" data-at={player.at} className={cx("block size-full", done === 0 && "invisible")} />
          {done === 0 ? (
            <p className="absolute inset-0 grid place-items-center bg-surface-2 px-4 text-center text-[13px] text-muted" data-testid="film-empty">
              {running ? t("main.film.bar.first") : t("main.film.bar.none")}
            </p>
          ) : null}
        </>,
      )}
      {player.lost ? (
        <div data-overlay="" className="absolute inset-x-0 top-24 z-[5] flex justify-center px-3">
          <FilmNotice failure={player.lost} />
        </div>
      ) : null}
      <Card label={t("main.film.bar.label")} testId="film-bar">
        <div className="flex items-center gap-1">
          <IconButton glyph={player.playing ? "playerPause" : "playerPlay"} label={playLabel} testId="film-play" disabled={done === 0} onClick={player.toggle} />
          <Track film={film} at={player.at} onSeek={player.seek} />
          <span className="min-w-12 flex-none text-right text-[12.5px] text-muted tabular-nums" data-testid="film-time">
            {placeText(t, language, player.at, film.fps)}
          </span>
          <IconButton glyph="trash" label={t("main.film.bar.delete")} testId="film-delete" disabled={elsewhere} onClick={() => void actions.remove(film.id)} />
        </div>
        <div data-bar-actions="" className="flex min-h-9 flex-wrap items-center justify-end gap-x-3 gap-y-1 pl-1.5">
          <span className="mr-auto min-w-0 text-muted tabular-nums" data-testid="film-status">
            {elsewhere ? (
              t("main.film.bar.elsewhere", { product: branding.name })
            ) : phase === "finished" ? (
              <>
                <b className="font-semibold text-fg">{t("main.film.bar.done")}</b> {facts}
              </>
            ) : (
              <>
                <b className="font-semibold text-fg">{percentText(filmPercent(film), language)}</b> {t("main.film.bar.pictures", { done, count })}
                {running && film.secondsLeft !== null ? ` · ${t("main.film.bar.rest", { time: timeText(t, film.secondsLeft * 1000) })}` : ""}
              </>
            )}
          </span>
          {saving ? (
            <span className="flex items-center gap-2" data-testid="film-saving">
              <span className="text-[12.5px] text-muted">{t("main.film.bar.saving")}</span>
              <ProgressTrack percent={Math.floor((100 * saving.done) / Math.max(1, saving.total))} className="w-24" />
              <Button size="sm" data-testid="film-save-cancel" onClick={actions.cancelSave}>
                {t("main.film.bar.cancelSaving")}
              </Button>
            </span>
          ) : elsewhere ? null : phase === "finished" ? (
            saveButton(t("main.render.saveAs"))
          ) : running ? (
            <Button size="sm" data-testid="film-pause" onClick={() => actions.pause(film.id)} icon={icon("playerPause")}>
              {t("main.film.bar.pause")}
            </Button>
          ) : (
            <span className="flex flex-wrap justify-end gap-2">
              {film.rest === "possible" ? (
                <Button size="sm" variant="primary" data-testid="film-resume" loading={resuming} onClick={resume}>
                  {t("main.film.bar.resume")}
                </Button>
              ) : null}
              {saveButton(t("main.film.bar.saveSoFar"), done > 0 ? t("main.film.bar.saveSoFarTip", { time: placeText(t, language, done, film.fps) }) : undefined)}
            </span>
          )}
        </div>
        {reopened ? (
          <p className={cx("px-1.5 text-[12px] leading-[1.4] text-muted", (phase !== "paused" || film.failure !== null) && "invisible")} data-testid="film-reopened">
            {t("main.film.bar.closed", { product: branding.name })}
          </p>
        ) : null}
      </Card>
    </>
  );
}

/** While the scene and the motion are worked out and stored; nothing of it stays when it is cancelled. */
export function PreparingBar({ part, actions }: { part: number; actions: FilmActions }) {
  const { t, language } = useI18n();
  const percent = Math.floor(part * 100);
  return (
    <Card label={t("main.film.bar.label")} testId="film-bar">
      <div className="flex min-h-9 flex-wrap items-center gap-2.5 pl-1.5" data-testid="film-preparing">
        <b className="min-w-[42px] font-semibold tabular-nums">{percentText(percent, language)}</b>
        <ProgressTrack percent={percent} className="w-[160px]" />
        <span className="mr-auto text-muted">{t("main.film.bar.preparing")}</span>
        <Button size="sm" data-testid="film-prepare-cancel" onClick={actions.cancelPreparing}>
          {t("main.film.bar.cancelPreparing")}
        </Button>
      </div>
    </Card>
  );
}

/** A film whose description cannot be read: the message of a damaged film, and how much it takes. */
export function BrokenFilmView({ id, bytes, actions }: { id: string; bytes: number; actions: FilmActions }) {
  const { t, language } = useI18n();
  const { code, headline, details } = filmFailureText(t, language, { kind: "film", reason: "damaged", detail: "" });
  return (
    <div className="size-full bg-surface-2 p-3">
      <div className="pointer-events-auto mx-auto h-full w-[min(520px,100%)] [container-type:size]" data-overlay="">
        <ScrollArea edgeCues viewportClassName="max-h-[100cqh]">
          <ErrorNotice
          headline={headline}
          code={code}
          details={[...details, { kind: "text", text: t("main.film.broken.size", { size: formatBytes(bytes, language) }) }]}
          reportable={false}
          defaultOpen
          data-testid="film-broken"
          actions={
            <Button variant="destructive" data-testid="film-broken-delete" onClick={() => void actions.removeBroken(id)}>
              {t("main.film.bar.delete")}
            </Button>
          }
          />
        </ScrollArea>
      </div>
    </div>
  );
}
