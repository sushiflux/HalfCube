// What the program sends when someone reports a bug, and what the relay (services/report-relay/) answers. Both sides import this one file, so the limits
// cannot differ: the window checks them while typing, the main process before sending, the relay again on arrival. It imports nothing.

/** What a report starts from: the info view, an error notice, the crash page. */
export const REPORT_KINDS = ["general", "error", "crash"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export const REPORT_LIMITS = {
  subjectMin: 5,
  subjectMax: 100,
  whatMin: 10,
  whatMax: 2000,
  stepsMax: 2000,
  replyMax: 100,
  /** The whole text of a report, headings included. */
  textMax: 12_000,
  /** The request as bytes: 12 000 characters of any script as JSON stay below it. */
  bodyMaxBytes: 64 * 1024,
} as const;

export interface ReportPayload {
  v: 1;
  kind: ReportKind;
  /** The title of the post; it stands in `text` too. */
  subject: string;
  /** The whole report, character for character what the window showed. */
  text: string;
}

/** Why the relay did not take a report. */
export const RELAY_REFUSALS = ["invalid", "too-large", "too-many", "closed", "forum-failed"] as const;
export type RelayRefusal = (typeof RELAY_REFUSALS)[number];

export type RelayAnswer = { ok: true; number: string } | { ok: false; error: RelayRefusal };

/** A report number: the day (UTC) and five characters without the ones that are easily confused, "R-20261218-7K3QF". */
export const REPORT_NUMBER = /^R-\d{8}-[0-9A-HJKMNP-TV-Z]{5}$/;
export const REPORT_NUMBER_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

// Control characters but tab and line feed, the marks that turn the reading direction around, and characters without a shape of their own (soft hyphen,
// fillers, blank braille, the tag block, the variation selectors of the last plane): they make a text read differently from what it is, or hide a second one in
// it. The joiners and the selectors U+FE00 to U+FE0F stay, because words of some scripts and emoji need them.
// oxlint-disable-next-line no-control-regex, no-misleading-character-class -- finding each of these characters is the point
const HIDDEN = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u2800\u3164\uFEFF\uFFA0\uFFF0-\uFFFB\u{E0000}-\u{E0FFF}]/gu;

/** Half of a character pair without the other half, which cannot be written as UTF-8. */
const BROKEN = /\p{Surrogate}/gu;

/** A text as it may stand in a report: line feeds only, none of the hidden characters, no broken characters. */
export const cleanText = (text: string): string => text.replace(/\r\n?|[\u2028\u2029]/g, "\n").replace(BROKEN, "").replace(HIDDEN, "");

/** The same for a single line. */
export const cleanLine = (text: string): string => cleanText(text).replace(/\s+/g, " ").trim();

/** The payload of a request, or undefined when it is anything else than exactly that: unknown fields, other types, over a limit, hidden characters. */
export function parsePayload(raw: unknown): ReportPayload | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
  const { v, kind, subject, text, ...rest } = raw as Record<string, unknown>;
  if (Object.keys(rest).length > 0 || v !== 1) return undefined;
  const known = REPORT_KINDS.find((k) => k === kind);
  if (known === undefined || typeof subject !== "string" || typeof text !== "string") return undefined;
  if (subject !== cleanLine(subject) || subject.length < REPORT_LIMITS.subjectMin || subject.length > REPORT_LIMITS.subjectMax) return undefined;
  if (text !== cleanText(text) || text.trim().length < REPORT_LIMITS.whatMin || text.length > REPORT_LIMITS.textMax) return undefined;
  return { v: 1, kind: known, subject, text };
}

/** The answer of the relay, or undefined when it is none (a web page of a network login, another service). */
export function parseAnswer(raw: unknown): RelayAnswer | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { ok, number, error } = raw as Record<string, unknown>;
  if (ok === true) return typeof number === "string" && REPORT_NUMBER.test(number) ? { ok: true, number } : undefined;
  const known = RELAY_REFUSALS.find((r) => r === error);
  return ok === false && known !== undefined ? { ok: false, error: known } : undefined;
}
