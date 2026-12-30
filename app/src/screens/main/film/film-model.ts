// The rules of films in the render workspace that need no window: which size a film has for the chosen picture size, the words of times, and the animations.
import type { RenderAspect } from "../../../document/render-setup.ts";
import { sanitizeFileName } from "../../../export/export-file.ts";
import type { Animation } from "../../../document/types.ts";
import type { Translate } from "../../../i18n/core.ts";
import type { Film, FilmState } from "../../../film/types.ts";
import type { FilmKind, FilmSettings, FilmSizeName } from "../../../film/settings.ts";
import { DEFAULT_FILM_SETTINGS } from "../../../film/settings.ts";
import type { RenderSizeName } from "../../../render/output.ts";

/** What the button of the render workspace makes. */
export type Making = "picture" | FilmKind;
export const MAKINGS: readonly Making[] = ["picture", "turntable", "animation"];

/** A film has three sizes; the size chosen for pictures is shared, and the one in between goes to Full HD. */
export const filmSizeOf = (size: RenderSizeName): FilmSizeName => (size === "small" ? "hd" : size === "4k" ? "4k" : "fullHd");
export const pictureSizeOf = (size: FilmSizeName): RenderSizeName => (size === "hd" ? "small" : size);

/** What a view reads where there are no films at all. */
export const NO_FILMS: FilmState = { available: false, loaded: true, settings: DEFAULT_FILM_SETTINGS, preparing: null, films: [], broken: [], freeBytes: null, saving: null, failure: null };

export const FILM_ASPECT = "wide" satisfies RenderAspect;

/** The file name the save dialog starts with: of the project the film was made of, never of the one that is open now. */
export function filmFileName(project: string, kind: string): string {
  const base = project.replace(/\.hcube$/i, "");
  return base === "" ? sanitizeFileName(kind) : `${sanitizeFileName(base)}-${sanitizeFileName(kind)}`;
}

export const animationEnd = (animation: Pick<Animation, "moves"> | undefined): number => (animation?.moves ?? []).reduce((end, m) => Math.max(end, m.start + m.duration), 0);

/** The animation a film would take: the chosen one while it still exists, else the preferred one, else the first that moves. */
export function filmAnimation(animations: readonly Animation[], chosen: string | null, preferred?: string | null): Animation | undefined {
  const moving = animations.filter((a) => a.moves.length > 0);
  return moving.find((a) => a.id === chosen) ?? moving.find((a) => a.id === preferred) ?? moving[0];
}

/** Rough on purpose: an estimate with seconds in it would promise more than it knows. */
export function filmDuration(t: Translate, seconds: number): string {
  if (seconds < 90) return t("main.render.seconds", { n: Math.max(5, Math.round(seconds / 5) * 5) });
  let minutes = seconds / 60;
  if (minutes < 90) return t("main.render.minutes", { n: minutes < 20 ? Math.max(2, Math.round(minutes)) : Math.round(minutes / 5) * 5 });
  minutes = Math.round(minutes / 10) * 10;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 === 0 || hours >= 10 ? t("main.film.hours", { h: Math.round(minutes / 60) }) : t("main.render.hours", { h: hours, n: minutes % 60 });
  const all = Math.round(seconds / 3600);
  return t("main.film.days", { d: Math.floor(all / 24), h: all % 24 });
}

/** The time of one picture, exact enough to fit the sum. */
export function eachText(t: Translate, language: string, seconds: number): string {
  if (seconds < 90) return t("main.render.seconds", { n: seconds < 10 ? Math.max(1, Math.round(seconds)).toLocaleString(language) : Math.round(seconds) });
  if (seconds < 600) return t("main.render.minutes", { n: (Math.round(seconds / 6) / 10).toLocaleString(language) });
  return filmDuration(t, seconds);
}

/** "heute gegen 17:40 Uhr": when a film of that many seconds would be finished, to the next ten minutes. */
export function finishText(t: Translate, language: string, now: Date, seconds: number): string {
  const step = 10 * 60_000;
  const end = new Date(Math.ceil((now.getTime() + seconds * 1000) / step) * step);
  const midnight = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(end) - midnight(now)) / 86_400_000);
  const time = end.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" });
  if (days === 0) return t("main.film.when.today", { time });
  if (days === 1) return t("main.film.when.tomorrow", { time });
  if (days < 7) return t("main.film.when.weekday", { day: end.toLocaleDateString(language, { weekday: "long" }), time });
  return t("main.film.when.date", { day: end.toLocaleDateString(language, { day: "numeric", month: "long" }), time });
}

/** A place in a film or its length, "1,9 s". */
export const placeText = (t: Translate, language: string, pictures: number, fps: number): string => t("main.render.seconds", { n: (Math.round((pictures / fps) * 10) / 10).toLocaleString(language) });

export const filmPercent = ({ done, count }: Pick<Film, "done" | "count">): number => (count > 0 ? Math.min(100, Math.floor((100 * done) / count)) : 0);

export const filmKindKey = (kind: FilmKind): "main.film.kind.turntable" | "main.film.kind.animation" => `main.film.kind.${kind}`;

/** The settings a film would be started with: the shared quality and size, and an animation that exists. */
export function filmChoice(settings: FilmSettings, animations: readonly Animation[], preferred?: string | null): { settings: FilmSettings; animation: Animation | undefined; endMs: number } {
  const animation = filmAnimation(animations, settings.animation, preferred);
  return { settings: { ...settings, animation: animation?.id ?? null }, animation, endMs: animationEnd(animation) };
}
