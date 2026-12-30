// What can go wrong with a film, each with its own code and words (steps.film.error.*). What belongs to a picture (nothing visible, no picture program) and to the
// MP4 keeps the code and the words it has there already. The project is never touched by any of it, and no finished picture is ever lost.
import type { Translate } from "../i18n/core.ts";
import type { Language, MessageKey } from "../i18n/types.ts";
import { branding } from "../branding.ts";
import { renderFailureText, type RenderFailure } from "../render/failure.ts";
import { videoExportFailureText } from "../screens/main/animation/video-failure.ts";
import { FILM_CODES, FILM_FAILURE_REASONS, type FilmFailureReason } from "./codes.ts";
import { formatBytes } from "../files/when.ts";
import type { VideoExportFailure } from "../screens/main/animation/video-export.ts";
import type { ErrorBlock } from "../ui/errorText.ts";

export { FILM_CODES, FILM_FAILURE_REASONS, type FilmFailureReason };

export interface OwnFilmFailure {
  readonly kind: "film";
  readonly reason: FilmFailureReason;
  /** The cause as it was reported, for the technical lines. */
  readonly detail: string;
  /** Of the picture it was about: the first is 1. */
  readonly picture?: number;
  /** picture_failed: what the picture program said. */
  readonly render?: Pick<RenderFailure, "reason" | "detail">;
  /** disk_full: what the film needs and what is there. */
  readonly bytes?: { readonly needed: number; readonly free: number };
}

export type FilmFailure =
  | OwnFilmFailure
  /** The film did not begin for the same reason a picture would not. */
  | { readonly kind: "render"; readonly failure: RenderFailure }
  /** The MP4 was not written. */
  | { readonly kind: "video"; readonly name: string; readonly error: VideoExportFailure };

export interface FilmFailureText {
  code: string;
  headline: string;
  details: ErrorBlock[];
}

export function filmFailureText(t: Translate, language: Language, failure: FilmFailure): FilmFailureText {
  if (failure.kind === "render") return renderFailureText(t, language, failure.failure);
  if (failure.kind === "video") return videoExportFailureText(t, language, failure.name, failure.error);
  const { reason, detail, picture, render, bytes } = failure;
  const code = FILM_CODES[reason];
  const key = `steps.film.error.e${code.slice(-3)}`;
  const params = { product: branding.name, picture: picture ?? "", needed: bytes ? formatBytes(bytes.needed, language) : "", free: bytes ? formatBytes(bytes.free, language) : "" };
  const details: ErrorBlock[] = [{ kind: "text", text: t(`${key}.${bytes && reason === "disk_full" ? "textBefore" : "text"}` as MessageKey, params) }];
  const line = (label: "pictureLabel" | "causeLabel" | "systemLabel", value: string): void => void details.push({ kind: "code", text: `${t(`steps.film.error.${label}` as MessageKey)}: ${value}` });
  if (picture !== undefined) line("pictureLabel", String(picture));
  if (render) {
    const cause = renderFailureText(t, language, render);
    line("causeLabel", `${cause.headline} (${cause.code})`);
  }
  const system = [detail, render?.detail].filter((s) => s !== undefined && s !== "").join(" ");
  if (system !== "") line("systemLabel", system);
  return { code, headline: t(`${key}.headline` as MessageKey, params), details };
}
