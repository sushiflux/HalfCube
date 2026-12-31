// The ways to the report window: the button of every error notice, the entry in "About HalfCube", the crash page; and that a page that cannot send (the browser
// demo) shows them locked with its reason.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import english from "../../../translations/en/main/report.json" with { type: "json" };
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { demoLimits } from "../../../app/src/demo/limits.ts";
import { setPlatformLimits } from "../../../app/src/platform-limits.ts";
import { preferences } from "../../../app/src/prefs/preferences.ts";
import { DRAWING_NAME_KEY, DRAWING_TEMPLATE_KEY, DRAWING_TOLERANCE_KEY } from "../../../app/src/prefs/setting-keys.ts";
import { documentNames, namesIn, setDocumentSource } from "../../../app/src/report/known-names.ts";
import { openReport, reportSession } from "../../../app/src/report/open.ts";
import type { ReportTexts } from "../../../app/src/report/texts.ts";

// The program's own question dialog needs a page to open in; the views here only need to be able to ask.
vi.mock("../../../app/src/ui/Confirm.tsx", () => ({ useConfirm: () => () => Promise.resolve(true) }));

// Loaded through a variable path: the node project of the tests has no JSX setting, Vitest compiles the files itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { ErrorNotice } = await load<{ ErrorNotice: ComponentType<Record<string, unknown>> }>("../../../app/src/ui/ErrorNotice.tsx");
const { AboutInfo } = await load<{ AboutInfo: ComponentType<Record<string, unknown>> }>("../../../app/src/about/AboutInfo.tsx");
const { CrashPage } = await load<{ CrashPage: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/crash/CrashPage.tsx");
const { crashErrorText, crashTexts } = await load<{ crashErrorText: (e: object) => string; crashTexts: ReportTexts }>("../../../app/src/screens/crash/CrashReport.tsx");

const notice = (extra: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(ErrorNotice, { headline: "Kaputt", code: "HC-FILE-003", ...extra }));
const about = () => renderToStaticMarkup(createElement(AboutInfo, { items: [] }));
const crash = () => renderToStaticMarkup(createElement(CrashPage, { error: new TypeError("x") }));
const button = (html: string, id: string) => new RegExp(`<button[^>]*data-testid="${id}"[^>]*>`).exec(html)?.[0] ?? "";

afterEach(() => {
  vi.unstubAllGlobals();
  setPlatformLimits(undefined);
  setDocumentSource(undefined);
  i18n.setLanguage("de");
});

describe("in the program", () => {
  it("every error notice has the button, a remark or a notice has none", () => {
    expect(notice()).toContain("Fehler melden");
    expect(button(notice(), "report-button")).not.toContain("disabled=");
    for (const extra of [{ tone: "notice" }, { tone: "warning" }, { reportable: false }]) expect(notice(extra)).not.toContain("report-button");
  });

  it("the small button of a narrow card is named for screen readers and in its tooltip", () => {
    const html = notice({ reportable: "small" });
    expect(button(html, "report-button")).toContain('aria-label="Fehler melden"');
    expect(html).toContain('data-tip="Fehler melden"');
  });

  it("stands in the info view and, always in English, on the crash page", () => {
    expect(about()).toContain('data-testid="about-report"');
    expect(crash()).toContain("Report this error");
    expect(crash()).not.toContain("GitHub");
  });
});

describe("in the browser demo", () => {
  it("every way is locked with the demo's reason, in its place", () => {
    vi.stubGlobal("document", { documentElement: { lang: "de" } });
    setPlatformLimits(demoLimits({ get: () => null, subscribe: () => () => undefined }));
    expect(button(notice(), "report-button")).toContain("disabled=");
    expect(notice()).toContain('data-tip="Nur im Programm möglich"');
    expect(button(about(), "about-report")).toContain("disabled=");
    expect(about()).toContain('data-tip="Nur im Programm möglich"');
    expect(button(crash(), "crash-report")).toContain("disabled=");
    expect(crash()).toContain("only in the program");
  });
});

describe("what an error brings along", () => {
  it("takes out every text the user writes on a drawing, and his own name and tolerance from the settings", () => {
    const written = ["Zeichner Berg", "Deckblatt Berg", "Eiche Sonderholz", "Kanten gerundet", "nach Muster Berg", "Notiz für Berg", "vorne Berg", "hinten Berg"] as const;
    const [name, title, material, edges, tolerance, note, before, after] = written;
    const sheet = { title: { name, title, material, edges, tolerance }, notes: [note], dimensions: [{ before, after }] };
    setDocumentSource(() => ({ drawings: [{ name: "Halter", sheets: [sheet] }], components: [{ bodies: [{ material: "x1" }] }] }));
    preferences.set(DRAWING_NAME_KEY, "Erika Beispiel");
    preferences.set(DRAWING_TOLERANCE_KEY, "Werkstatt Berg");
    try {
      expect(documentNames()).toEqual(expect.arrayContaining([...written, "Erika Beispiel", "Werkstatt Berg"]));
      expect(documentNames()).not.toContain("x1");
      setDocumentSource(() => {
        throw new Error("broken");
      });
      expect(documentNames()).toEqual(["Erika Beispiel", "Werkstatt Berg"]);
    } finally {
      preferences.remove(DRAWING_NAME_KEY);
      preferences.remove(DRAWING_TOLERANCE_KEY);
    }
  });

  it("comes without the names of the open document, but with the program's own words", () => {
    setDocumentSource(() => ({ title: "Halter", timeline: [{ name: "Bohrung 7" }], geometry: new Float64Array(3) }));
    openReport({ headline: "„Halter“: Bohrung 7 nicht möglich, „Abbrechen“", code: "HC-HOLE-X", details: [{ text: String.raw`C:\Users\Name\Halter.hcube` }, { text: "" }] });
    // Without a bridge the main process cannot take its names out, so only the code would be shown; the cleaned text is what is handed to it.
    expect(reportSession.get()).toMatchObject({ open: true, kind: "error", cleaning: true });
    expect(documentNames()).toEqual(expect.arrayContaining(["Halter", "Bohrung 7"]));
  });

  it("takes out the words of the stored template, also of one that cannot be read any more", () => {
    const stored = JSON.stringify({ v: 1, paper: "A4", title: { edges: "Kanten Berg" }, notes: ["Nur für Erika"] });
    try {
      for (const text of [stored, stored.slice(0, -1)]) {
        preferences.set(DRAWING_TEMPLATE_KEY, text);
        expect(documentNames()).toEqual(expect.arrayContaining(["Kanten Berg", "Nur für Erika"]));
        expect(documentNames()).not.toContain("notes");
      }
    } finally {
      preferences.remove(DRAWING_TEMPLATE_KEY);
    }
  });

  it("finds names wherever they are, and nothing when the document is what broke", () => {
    const loop: Record<string, unknown> = { name: "A1", inner: [{ label: "B2", id: "no" }, { text: " C3 " }] };
    loop.self = loop;
    expect(namesIn(loop).toSorted()).toEqual(["A1", "B2", "C3"]);
    setDocumentSource(() => {
      throw new Error("broken");
    });
    expect(documentNames()).toEqual([]);
  });
});

describe("the crash page's report", () => {
  it("has every text, filled in, without the app's translation", () => {
    i18n.setLanguage("de");
    const keys: string[] = [];
    const walk = (value: object, at: string): void => {
      for (const [key, inner] of Object.entries(value)) {
        if (typeof inner === "string") keys.push(`${at}${key}`);
        else walk(inner as object, `${at}${key}.`);
      }
    };
    walk(english.main.report, "");
    expect(keys.length).toBeGreaterThan(60);
    for (const key of keys) {
      const text = crashTexts(key as never, { length: 1, limit: 2, min: 3, name: "n", build: "b", driver: "d", amount: 4, width: 5, height: 6, scale: 7, number: "R", title: "T" });
      expect(`${key}: ${text}`).not.toMatch(/\{\w+\}|undefined|ä|ö|ü/);
    }
  });

  it("carries the error, where it happened and the components, without folders", () => {
    const text = crashErrorText({ name: "TypeError", message: "x of 'Halter'", stack: "TypeError: x of 'Halter'\n    at draw (app://halfcube/assets/index-1.js:3:9)", componentStack: "\n    at Tree (app://halfcube/assets/index-1.js:5:1)" });
    expect(text).toBe("TypeError: x of '<name>'\n    at draw (index-1.js:3:9)\n\nComponent stack:\nat Tree (index-1.js:5:1)");
    expect(crashErrorText({ name: "Error", message: "boom", stack: undefined, componentStack: undefined })).toBe("Error: boom");
  });
});
