// The report as text: what the window shows on the right is character for character what is sent, copied or saved. Pure, with every word handed in, so the
// crash page builds it with English words while the app's translation may be what broke.
import { cleanLine, cleanText, REPORT_LIMITS, type ReportKind, type ReportPayload } from "./wire.ts";

/** The details that can be sent along, in the order of the window and of the report. */
export const FACT_IDS = ["version", "windows", "gpu", "graphics", "memory", "displays", "language", "sandbox", "codes"] as const;
export type FactId = (typeof FACT_IDS)[number];
export type Facts = Readonly<Partial<Record<FactId, string>>>;

export interface ReportDraft {
  subject: string;
  what: string;
  steps: string;
  reply: string;
  /** What the user unticked: a detail, or "error" for the error text. */
  off: ReadonlySet<FactId | "error">;
}

export const emptyDraft = (): ReportDraft => ({ subject: "", what: "", steps: "", reply: "", off: new Set() });

export interface ReportLabels {
  title: string;
  subject: string;
  what: string;
  steps: string;
  error: string;
  system: string;
  reply: string;
  /** "(no details given)". */
  none: string;
  /** Ends an error text that was longer than the report takes. */
  shortened: string;
  /** Stand in the preview where a required field is still empty. */
  subjectGap: string;
  whatGap: string;
  facts: Readonly<Record<FactId, string>>;
}

export interface ReportInput {
  draft: ReportDraft;
  facts: Facts;
  /** The error text, already without names and paths; undefined: the report does not come from an error. */
  error: string | undefined;
}

/** A line of the preview: a heading stands out, a gap is the pale stand-in of an empty required field. */
export interface ReportLine {
  text: string;
  style?: "heading" | "gap";
  /** What stands before a gap on the same line ("Subject: "). */
  lead?: string;
}

/** The most of an error text a report carries. */
export const ERROR_MAX = 5_000;

function clipError(text: string, shortened: string): string {
  const clean = cleanText(text).trim();
  if (clean.length <= ERROR_MAX) return clean;
  const cut = clean.lastIndexOf("\n", ERROR_MAX);
  return `${cleanText(clean.slice(0, cut > ERROR_MAX / 2 ? cut : ERROR_MAX))}\n${shortened}`;
}

export function reportLines({ draft, facts, error }: ReportInput, labels: ReportLabels): ReportLine[] {
  const heading = (text: string): ReportLine => ({ text, style: "heading" });
  const body = (text: string): ReportLine[] => text.split("\n").map((line) => ({ text: line }));
  const blank: ReportLine = { text: "" };
  const subject = cleanLine(draft.subject);
  const what = cleanText(draft.what).trim();
  const steps = cleanText(draft.steps).trim();
  const reply = cleanLine(draft.reply);

  const lines: ReportLine[] = [heading(labels.title)];
  lines.push(subject === "" ? { lead: `${labels.subject}: `, text: labels.subjectGap, style: "gap" } : { text: `${labels.subject}: ${subject}` });
  lines.push(blank, heading(labels.what), ...(what === "" ? [{ text: labels.whatGap, style: "gap" } as const] : body(what)));
  lines.push(blank, heading(labels.steps), ...body(steps === "" ? labels.none : steps));
  if (error !== undefined && !draft.off.has("error")) lines.push(blank, heading(labels.error), ...body(clipError(error, labels.shortened)));
  const chosen = FACT_IDS.filter((id) => !draft.off.has(id) && facts[id] !== undefined);
  if (chosen.length > 0) lines.push(blank, heading(labels.system), ...chosen.map((id) => ({ text: `${labels.facts[id]}: ${cleanText(cleanLine(facts[id] ?? "").slice(0, 200))}` })));
  if (reply !== "") lines.push(blank, { text: `${labels.reply}: ${reply}` });
  return lines;
}

export const linesToText = (lines: readonly ReportLine[]): string => lines.map((l) => `${l.lead ?? ""}${l.text}`).join("\n");

/** What goes to the relay. The kind "error" or "crash" is named only while the error text is part of the report. */
export function reportPayload(kind: ReportKind, input: ReportInput, labels: ReportLabels): ReportPayload {
  const carriesError = input.error !== undefined && !input.draft.off.has("error");
  return { v: 1, kind: carriesError ? kind : "general", subject: cleanLine(input.draft.subject), text: cleanText(linesToText(reportLines(input, labels)).slice(0, REPORT_LIMITS.textMax)) };
}

export type FieldId = "subject" | "what" | "steps" | "reply";

export type FieldProblem = { kind: "required" } | { kind: "short"; length: number; limit: number } | { kind: "long"; length: number; limit: number };

const FIELD_LIMITS: Record<FieldId, { min: number; max: number }> = {
  subject: { min: REPORT_LIMITS.subjectMin, max: REPORT_LIMITS.subjectMax },
  what: { min: REPORT_LIMITS.whatMin, max: REPORT_LIMITS.whatMax },
  steps: { min: 0, max: REPORT_LIMITS.stepsMax },
  reply: { min: 0, max: REPORT_LIMITS.replyMax },
};

/** What is wrong with a field, counted on the text as it will be sent. */
export function fieldProblem(id: FieldId, draft: ReportDraft): FieldProblem | undefined {
  const { min, max } = FIELD_LIMITS[id];
  const value = id === "subject" || id === "reply" ? cleanLine(draft[id]) : cleanText(draft[id]).trim();
  if (value.length > max) return { kind: "long", length: value.length, limit: max };
  if (min > 0 && value === "") return { kind: "required" };
  if (value.length < min) return { kind: "short", length: value.length, limit: min };
  return undefined;
}

export const FIELD_IDS: readonly FieldId[] = ["subject", "what", "steps", "reply"];

export const isDraftComplete = (draft: ReportDraft): boolean => FIELD_IDS.every((id) => fieldProblem(id, draft) === undefined);

/** True when the user has typed something worth keeping. */
export const hasTyped = (draft: ReportDraft): boolean => FIELD_IDS.some((id) => draft[id].trim() !== "");
