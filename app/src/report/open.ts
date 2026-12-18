// The one report window of the program: every "report a bug" button calls openReport(), the dialog in the app shell shows it. The texts that could name something
// of the user are cleaned here, before they reach the window.
import { useSyncExternalStore } from "react";
import { catalogueOf } from "../i18n/core.ts";
import type { Language } from "../i18n/registry.ts";
import { i18n } from "../i18n/runtime.ts";
import { getDesktopBridge } from "../platform.ts";
import { documentNames } from "./known-names.ts";
import { scrubText } from "./scrub.ts";
import { createReportSession, type ReportState } from "./session.ts";
import { scrubWords, type ReportTexts } from "./texts.ts";

export const reportSession = createReportSession(() => getDesktopBridge()?.report);

export function useReport(): ReportState {
  return useSyncExternalStore(reportSession.subscribe, reportSession.get, reportSession.get);
}

/** The words of the report window in the language of the interface. */
export const reportTexts: ReportTexts = (key, params) => i18n.getState().t(`main.report.${key}`, params);

let ownTexts: { language: Language; texts: ReadonlySet<string> } | undefined;

/** Every text of the interface, so a button or a tool named in quotation marks stays readable in an error text. */
function textsOf(language: Language): ReadonlySet<string> {
  if (ownTexts?.language === language) return ownTexts.texts;
  const texts = new Set<string>();
  const collect = (value: unknown): void => {
    if (typeof value === "string") texts.add(value);
    else if (typeof value === "object" && value !== null) for (const inner of Object.values(value)) collect(inner);
  };
  collect(catalogueOf(language));
  ownTexts = { language, texts };
  return texts;
}

export interface ReportedError {
  headline: string;
  code: string;
  details: readonly { text: string }[];
}

/** Opens the report window, from an error notice with that error. */
export function openReport(error?: ReportedError): void {
  const words = scrubWords(reportTexts);
  if (error === undefined) {
    reportSession.open({ kind: "general" }, words.name);
    return;
  }
  const own = textsOf(i18n.getState().language);
  const text = [`${error.headline} (${error.code})`, ...error.details.map((d) => d.text.trim()).filter((d) => d !== "")].join("\n");
  reportSession.open({ kind: "error", error: { text: scrubText(text, { words, names: documentNames(), isOwnText: (t) => own.has(t) }), code: error.code } }, words.name);
}
