// The words of the report window behind one function, so the window (the app's translation) and the crash page (the English file, read directly) share everything
// that builds a report from them.
import type { MessageKey, MessageParams } from "../i18n/types.ts";
import type { ReportErrorCode, ReportInfo } from "./report-types.ts";
import { FACT_IDS, type FactId, type Facts, type ReportLabels } from "./report-text.ts";
import type { ScrubWords } from "./scrub.ts";

type Within<K> = K extends `main.report.${infer Rest}` ? Rest : never;
/** A text of de/main/report.ts by its key below "report". */
export type ReportKey = Within<MessageKey>;
export type ReportTexts = (key: ReportKey, params?: MessageParams) => string;

export const scrubWords = (w: ReportTexts): ScrubWords => ({ file: w("words.file"), path: w("words.path"), name: w("words.name"), address: w("words.address") });

export const reportLabels = (w: ReportTexts): ReportLabels => ({
  title: w("text.title"),
  subject: w("text.subject"),
  what: w("text.what"),
  steps: w("text.steps"),
  error: w("text.error"),
  system: w("text.system"),
  reply: w("text.reply"),
  none: w("text.none"),
  shortened: w("text.shortened"),
  subjectGap: w("text.subjectGap"),
  whatGap: w("text.whatGap"),
  facts: Object.fromEntries(FACT_IDS.map((id) => [id, w(`facts.${id}`)])) as Record<FactId, string>,
});

export interface FactSources {
  info: ReportInfo | undefined;
  version: { display: string; channel: string };
  /** "WebGPU", "WebGL2"; undefined while no 3D view was created. */
  graphics: string | undefined;
  /** The language of the interface in its own words ("Deutsch"). */
  language: string;
  sandbox: string | undefined;
  codes: readonly string[];
}

// The names of the levels are technical and the same in every language.
const SANDBOX_NAMES: Record<string, string> = { lpac: "LPAC", appcontainer: "AppContainer", "low-integrity": "Low integrity", "job-only": "Job only" };

const capital = (text: string): string => `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;

/** What the report can say about the program and the computer; what is unknown is left out, so it has no box to tick either. */
export function reportFacts(w: ReportTexts, sources: FactSources): Facts {
  const system = sources.info?.system;
  return {
    version: `${sources.version.display}, ${capital(sources.version.channel)}`,
    ...(system === undefined ? {} : { windows: w("values.system", { name: system.osName, build: system.osBuild }), memory: w("values.memory", { amount: system.memoryGib }) }),
    ...(system?.gpu === undefined ? {} : { gpu: w("values.gpu", system.gpu) }),
    ...(sources.graphics === undefined ? {} : { graphics: sources.graphics }),
    ...(system === undefined || system.displays.length === 0
      ? {}
      : { displays: system.displays.map((d) => w("values.display", { width: d.width, height: d.height, scale: Math.round(d.scale * 100) })).join(", ") }),
    language: sources.language,
    ...(sources.sandbox === undefined ? {} : { sandbox: SANDBOX_NAMES[sources.sandbox] ?? sources.sandbox }),
    ...(sources.codes.length === 0 ? {} : { codes: sources.codes.join(", ") }),
  };
}

const FAILURES = {
  "HC-REPORT-001": "offline",
  "HC-REPORT-002": "timeout",
  "HC-REPORT-003": "tooMany",
  "HC-REPORT-004": "refused",
  "HC-REPORT-005": "tooLarge",
  "HC-REPORT-006": "unavailable",
  "HC-REPORT-007": "save",
  "HC-REPORT-008": "internal",
} as const satisfies Record<ReportErrorCode, string>;

/** What a failure says: the headline, what it means and what can be done. */
export function failureWords(w: ReportTexts, code: ReportErrorCode): { title: string; text: string; kept: string } {
  const id = FAILURES[code];
  return { title: w(`failure.${id}.title`), text: w(`failure.${id}.text`), kept: w("failure.kept") };
}
