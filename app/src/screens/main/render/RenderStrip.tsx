// The strip under the view: the model and every picture of the project, the newest first. A click shows one of them; the picture that is being made grows in its tile.
import { useEffect, useRef, type KeyboardEvent } from "react";
import { useI18n } from "../../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { Glyph } from "../../../ui/Glyph.tsx";
import { Tip } from "../../../ui/Tip.tsx";
import { FilmTiles } from "../film/FilmTiles.tsx";
import { useFilms } from "../film/film-hooks.ts";
import type { FilmActions } from "../film/use-film-actions.ts";
import { useDesk, usePictures, useRenderSession } from "./hooks.ts";
import { ProgressTrack } from "./PictureBar.tsx";
import { LiveThumb, Thumb } from "./PictureCanvas.tsx";
import { pictureName } from "./picture-words.ts";
import type { RenderDesk } from "./render-desk.ts";
import { percentOf, percentText } from "./render-model.ts";
import { Tile } from "./StripTile.tsx";
import { tileWidth } from "./tile-size.ts";
import type { PictureActions } from "./use-picture-actions.ts";

export function RenderStrip({ model, desk, actions, films }: { model: HalfCubeModelImpl; desk: RenderDesk; actions: PictureActions; films: FilmActions }) {
  const { t, language } = useI18n();
  const { shown, unsaved } = useDesk(desk);
  const session = useRenderSession(model);
  const { phase, failure } = session;
  const job = session.job?.trial ? null : session.job;
  const filmState = useFilms(model);
  const pictures = usePictures(model);
  const row = useRef<HTMLDivElement>(null);
  const key = shown === null ? "model" : shown.kind === "picture" ? shown.checksum : shown.kind === "film" ? (shown.id ?? "preparing") : shown.kind;
  // The chosen tile is always in sight, also when it was chosen with the keyboard or by itself.
  useEffect(() => {
    row.current?.querySelector("[aria-checked=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [key]);
  const onKeyDown = (event: KeyboardEvent): void => {
    const tiles = Array.from(row.current?.querySelectorAll<HTMLElement>("[data-tile]") ?? []);
    const here = tiles.indexOf(document.activeElement as HTMLElement);
    if (here < 0) return;
    if (event.key === "Delete" && shown?.kind === "picture") {
      const picture = model.pictures.byChecksum(shown.checksum);
      event.preventDefault();
      event.stopPropagation();
      if (picture) void actions.remove(picture);
      return;
    }
    const film = tiles[here]!.dataset.film;
    if (event.key === "Delete" && film) {
      event.preventDefault();
      event.stopPropagation();
      if (filmState.broken.some((b) => b.id === film)) void films.removeBroken(film);
      else void films.remove(film);
      return;
    }
    const to = { ArrowRight: here + 1, ArrowLeft: here - 1, Home: 0, End: tiles.length - 1 }[event.key];
    const next = to === undefined ? undefined : tiles[Math.min(tiles.length - 1, Math.max(0, to))];
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    next.click();
    next.focus();
  };
  const percent = job ? percentOf(phase, job) : 0;
  const none = pictures.length === 0 && !job && !failure && !filmState.preparing && filmState.films.length === 0 && filmState.broken.length === 0;
  return (
    <section className="flex h-[104px] flex-none items-stretch border-t border-line bg-surface" data-testid="render-strip" data-hint="renderStrip">
      <div
        ref={row}
        role="radiogroup"
        aria-label={t("main.render.strip")}
        aria-orientation="horizontal"
        onKeyDown={onKeyDown}
        onWheel={(event) => {
          if (event.deltaX === 0 && row.current) row.current.scrollLeft += event.deltaY;
        }}
        className="flex min-w-0 flex-1 gap-2 overflow-x-auto px-3 pt-2 pb-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <Tile id="model" name={t("main.render.model")} text={t("main.render.model")} width={86} selected={shown === null} onSelect={() => desk.show(null)}>
          <span aria-hidden="true" className="grid size-full place-items-center bg-surface-2 text-[28px] text-muted">
            <Glyph name="component" />
          </span>
        </Tile>
        <span role="presentation" className="mt-1 h-[60px] w-px flex-none bg-line-strong" />
        {job ? (
          <Tile
            id="job"
            name={`${t("main.render.running")}, ${percentText(percent, language)}`}
            text={percentText(percent, language)}
            width={tileWidth(job.size)}
            selected={shown?.kind === "job"}
            onSelect={() => desk.show({ kind: "job" })}
            transparent={job.setup.transparent}
          >
            {job.picture ? <LiveThumb picture={job.picture} className="block size-full" /> : <span aria-hidden="true" className="size-full bg-surface-2" />}
            <ProgressTrack percent={percent} className="absolute! inset-x-1.5 bottom-1.5" />
          </Tile>
        ) : null}
        {failure ? (
          <Tile id="failure" name={t("main.render.noPicture")} text={t("main.render.noPicture")} width={121} selected={shown?.kind === "failure"} onSelect={() => desk.show({ kind: "failure" })}>
            <span aria-hidden="true" className="grid size-full place-items-center bg-surface-2 text-[24px] text-error">
              <Glyph name="warning" />
            </span>
          </Tile>
        ) : null}
        <FilmTiles model={model} state={filmState} shown={shown} onShow={(id) => desk.show({ kind: "film", id })} />
        {pictures.toReversed().map((picture) => (
          <Tile
            key={picture.checksum}
            id={picture.checksum.slice(0, 12)}
            name={`${pictureName(t, picture)}${picture.stopped ? `, ${t("main.render.stopped")}` : ""}`}
            text={picture.stopped ? t("main.render.stopped") : t(`main.render.mood.${picture.mood}`)}
            width={tileWidth(picture)}
            selected={shown?.kind === "picture" && shown.checksum === picture.checksum}
            onSelect={() => desk.show({ kind: "picture", checksum: picture.checksum })}
            transparent={picture.transparent}
          >
            <Thumb picture={picture} className="block size-full" />
          </Tile>
        ))}
        {none ? (
          <p className="flex h-[68px] items-center px-2 text-[12.5px] text-muted" data-testid="render-empty">
            {t("main.render.empty")}
          </p>
        ) : null}
      </div>
      {/* The room of the note is always there, so the pictures never move for it. */}
      <div className="flex w-[232px] flex-none items-center pr-3 pl-2 max-[900px]:w-9">
        {pictures.some((p) => unsaved.has(p.checksum)) ? (
          <p role="note" data-testid="render-unsaved" className="flex items-start gap-1.5 text-[11.5px] leading-[1.35] text-muted">
            <Tip label={t("main.render.unsaved")} side="top" align="end" fixed>
              <span aria-hidden="true" className="flex text-[15px] text-primary">
                <Glyph name="info" />
              </span>
            </Tip>
            <span className="max-[900px]:sr-only">{t("main.render.unsaved")}</span>
          </p>
        ) : null}
      </div>
    </section>
  );
}
