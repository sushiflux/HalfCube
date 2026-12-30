// The films in the strip under the view, before the pictures: a small picture of what is finished, what it is, and how far it got.
import { useEffect, useRef } from "react";
import type { Film, FilmState } from "../../../film/types.ts";
import { useI18n } from "../../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { Glyph, type GlyphName } from "../../../ui/Glyph.tsx";
import { ProgressTrack } from "../render/PictureBar.tsx";
import { percentText } from "../render/render-model.ts";
import { Tile } from "../render/StripTile.tsx";
import type { Shown } from "../render/render-desk.ts";
import { TILE_HEIGHT, tileWidth } from "../render/tile-size.ts";
import { filmKindKey, filmPercent } from "./film-model.ts";
import { MAKING_GLYPH } from "./FilmMenu.tsx";

const WIDTH = tileWidth({ width: 16, height: 9 });

function FilmThumb({ model, film }: { model: HalfCubeModelImpl; film: Pick<Film, "id" | "done"> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const has = film.done > 0;
  useEffect(() => {
    if (!has) return;
    let gone = false;
    const playback = model.films.play(film.id, 2 * WIDTH);
    playback
      .load(0)
      .then((bitmap) => {
        const canvas = ref.current;
        if (gone || !canvas) return;
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
      })
      .catch((error: unknown) => {
        if (!gone) console.warn("The picture of a film could not be drawn small:", error);
      })
      .finally(() => playback.close());
    return () => {
      gone = true;
      playback.close();
    };
  }, [model, film.id, has]);
  return <canvas ref={ref} aria-hidden="true" width={2 * WIDTH} height={2 * TILE_HEIGHT} className="block size-full bg-surface-2" />;
}

const Badge = ({ name }: { name: GlyphName }) => (
  <span aria-hidden="true" className="absolute top-[5px] left-[5px] grid size-[22px] place-items-center rounded-[3px] bg-surface text-[15px] text-fg">
    <Glyph name={name} />
  </span>
);

export function FilmTiles({ model, state, shown, onShow }: { model: HalfCubeModelImpl; state: FilmState; shown: Shown; onShow: (id: string | null) => void }) {
  const { t, language } = useI18n();
  const selected = (id: string | null): boolean => shown?.kind === "film" && shown.id === id;
  return (
    <>
      {state.preparing ? (
        <Tile id="film-preparing" name={t("main.film.bar.preparing")} text={t("main.film.tile.preparing")} width={WIDTH} selected={selected(null)} onSelect={() => onShow(null)}>
          <span aria-hidden="true" className="grid size-full place-items-center bg-surface-2 text-[28px] text-muted">
            <Glyph name={MAKING_GLYPH[state.preparing.kind]} />
          </span>
          <ProgressTrack percent={Math.floor(state.preparing.part * 100)} className="absolute! inset-x-1.5 bottom-1.5" />
        </Tile>
      ) : null}
      {state.films.map((film) => {
        const kind = t(filmKindKey(film.kind));
        const finished = film.phase === "finished";
        const text = finished ? kind : `${kind} ${percentText(filmPercent(film), language)}`;
        const name = [text, film.name, film.project, film.phase === "paused" ? t("main.film.tile.paused") : ""].filter((part) => part !== "").join(", ");
        return (
          <Tile key={film.id} id={`film-${film.id.slice(-12)}`} name={name} text={text} width={WIDTH} selected={selected(film.id)} onSelect={() => onShow(film.id)} film={film.id}>
            <FilmThumb model={model} film={film} />
            <Badge name={film.phase === "paused" ? "playerPause" : MAKING_GLYPH[film.kind]} />
            {finished ? null : <ProgressTrack percent={filmPercent(film)} className="absolute! inset-x-0 bottom-0" />}
          </Tile>
        );
      })}
      {state.broken.map((broken) => (
        <Tile key={broken.id} id={`film-${broken.id.slice(-12)}`} name={t("steps.film.error.e005.headline")} text={t("main.film.tile.broken")} width={WIDTH} selected={selected(broken.id)} onSelect={() => onShow(broken.id)} film={broken.id}>
          <span aria-hidden="true" className="grid size-full place-items-center bg-surface-2 text-[24px] text-error">
            <Glyph name="warning" />
          </span>
        </Tile>
      ))}
    </>
  );
}
