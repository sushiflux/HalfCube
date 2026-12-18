// Times in the file dialogs: "heute, 14:32", "gestern, 09:05", "24.11.2026, 17:40", and how long ago ("vor 52 Minuten").
import type { Language } from "../i18n/types.ts";
import type { Translate } from "../i18n/core.ts";
import { localeOf } from "../i18n/registry.ts";

const startOfDay = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "heute, 14:32" / "gestern, 14:32" / "24.11.2026, 14:32" in the local time zone. `now` is injected for tests. */
export function formatWhen(date: Date, now: Date, language: Language, t: Translate): string {
  const time = new Intl.DateTimeFormat(localeOf(language), { hour: "2-digit", minute: "2-digit" }).format(date);
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days === 0) return t("files.when.today", { time });
  if (days === 1) return t("files.when.yesterday", { time });
  return t("files.when.other", { date: new Intl.DateTimeFormat(localeOf(language), { day: "2-digit", month: "2-digit", year: "numeric" }).format(date), time });
}

/** "vor 52 Minuten" / "52 minutes ago": the largest unit that is at least one. A time in the future reads as "jetzt" (the language's word for now). */
export function formatAgo(date: Date, now: Date, language: Language): string {
  const rtf = new Intl.RelativeTimeFormat(localeOf(language), { numeric: "auto" });
  const seconds = Math.round((now.getTime() - date.getTime()) / 1000);
  if (seconds < 60) return rtf.format(0, "second");
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return rtf.format(-minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours < 24) return rtf.format(-hours, "hour");
  return rtf.format(-Math.round(hours / 24), "day");
}

/** "heute, 13:42 (vor 52 Minuten)"; an unreadable or missing time gives null. */
export function formatSince(iso: string | null, now: Date, language: Language, t: Translate): string | null {
  if (iso === null) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return t("files.when.sinceWithAgo", { when: formatWhen(date, now, language, t), ago: formatAgo(date, now, language) });
}

/** "256 MiB", "1.5 KiB": binary units, the way the limits are written in the documentation. */
export function formatBytes(bytes: number, language: Language): string {
  const units = ["B", "KiB", "MiB", "GiB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const text = new Intl.NumberFormat(localeOf(language), { maximumFractionDigits: value >= 100 || unit === 0 ? 0 : 1 }).format(value);
  return `${text} ${units[unit]}`;
}
