import type { Translate } from "../../../i18n/core.ts";
import type { ProjectPicture } from "../../../render/pictures.ts";

type Facts = Pick<ProjectPicture, "mood" | "quality" | "width" | "height">;

/** "Standard · 1920 × 1080". */
export const factsText = (t: Translate, { quality, width, height }: Facts): string => `${t(`main.render.quality.${quality}`)} · ${width} × ${height}`;
/** "Studio, Standard · 1920 × 1080": names a picture for a screen reader and in a question. */
export const pictureName = (t: Translate, picture: Facts): string => `${t(`main.render.mood.${picture.mood}`)}, ${factsText(t, picture)}`;
