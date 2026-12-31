// More languages than the two that always have every text: the list, what stands in for a missing text, plural forms, loading, and what the files of a
// language have to look like so the program offers it.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addCatalogue, catalogueOf, createI18nStore, formatTimestamp, libraryName, makeState, normalizeLanguage, resolveInitialLanguage, type I18nDeps } from "../../../app/src/i18n/core.ts";
import { overlay, putFiles } from "../../../app/src/i18n/merge.ts";
import { integerCategories, isPluralText, pluralForm, pluralNumber } from "../../../app/src/i18n/plural.ts";
import { contentLanguage, languageInfo, languages, localeOf, offeredLanguages, usesDecimalComma, type Language } from "../../../app/src/i18n/registry.ts";
import { pseudoText } from "../../../app/src/dev/pseudo-texts.ts";
import { LanguageChoice } from "../../../app/src/screens/main/LanguageChoice.tsx";

const texts = (files: unknown[]): ReturnType<typeof catalogueOf> => {
  addCatalogue("it", files);
  return catalogueOf("it");
};

describe("the list of languages", () => {
  it("knows six languages and what numbers look like in each", () => {
    expect(languages).toEqual(["de", "en", "es", "fr", "it", "ru"]);
    expect(languages.map((id) => [id, usesDecimalComma(id)])).toEqual([["de", true], ["en", false], ["es", true], ["fr", true], ["it", true], ["ru", true]]);
    for (const id of languages) {
      expect(languageInfo[id].name.trim()).not.toBe("");
      expect(Intl.NumberFormat.supportedLocalesOf(localeOf(id))).toHaveLength(1);
    }
  });

  it("always offers German and English", () => {
    expect(offeredLanguages).toContain("de");
    expect(offeredLanguages).toContain("en");
  });

  it("gives every other language the English manual and changelog", () => {
    expect(languages.map(contentLanguage)).toEqual(["de", "en", "en", "en", "en", "en"]);
  });
});

describe("the language of the first start", () => {
  const all = languages;
  it("is the one of the system when it is offered, else English", () => {
    expect(resolveInitialLanguage({ browserLanguages: ["it-CH", "de"] }, all)).toBe("it");
    expect(resolveInitialLanguage({ browserLanguages: ["pt-BR", "de"] }, all)).toBe("en");
    expect(resolveInitialLanguage({ browserLanguages: ["it-IT"] }, ["de", "en"])).toBe("en");
    expect(resolveInitialLanguage({}, all)).toBe("en");
  });
  it("is the one chosen in the setup before all", () => {
    expect(resolveInitialLanguage({ handedOver: "ru", browserLanguages: ["it"] }, all)).toBe("ru");
  });
  it("takes a tag with a region", () => {
    expect(normalizeLanguage("fr_CA", all)).toBe("fr");
    expect(normalizeLanguage("", all)).toBeUndefined();
  });
});

describe("a text a language lacks", () => {
  it("is the English one, key by key", () => {
    const messages = texts([{ common: { cancel: "Annulla" } }]);
    expect(messages.common.cancel).toBe("Annulla");
    expect(messages.common.copy).toBe(catalogueOf("en").common.copy);
  });
  it("never takes a wrong shape or an empty text over the English one", () => {
    expect(overlay({ a: "A", b: { c: "C" } }, { a: { x: "?" }, b: "?", d: "new" })).toMatchObject({ a: "A", b: { c: "C" } });
    expect(overlay({ a: "A" }, { a: "" })).toMatchObject({ a: "A" });
  });
  it("lays several files over each other", () => {
    expect(putFiles([{ steps: { box: { title: "Parallelepipedo" } } }, { steps: { hole: { title: "Foro" } } }])).toMatchObject({ steps: { box: { title: "Parallelepipedo" }, hole: { title: "Foro" } } });
  });
  it("is the English name in the material library", () => {
    const entry = { key: "pla", name: { de: "PLA-Kunststoff", en: "PLA plastic" } };
    texts([{ library: { materials: { pla: "Plastica PLA" } } }]);
    expect(libraryName("materials", entry, "it")).toBe("Plastica PLA");
    expect(libraryName("materials", { ...entry, key: "toString" }, "it")).toBe("PLA plastic");
    expect(libraryName("materials", entry, "de")).toBe("PLA-Kunststoff");
  });
});

describe("plural forms", () => {
  const steps = { $plural: "count", one: "{count} шаг", few: "{count} шага", many: "{count} шагов", other: "{count} шага" };
  it("follow the language, not one and many", () => {
    const form = (n: number): string => pluralForm(steps, { count: n }, "ru-RU");
    expect([1, 2, 5, 11, 21, 22, 25, 0, 1.5].map(form)).toEqual([steps.one, steps.few, steps.many, steps.many, steps.one, steps.few, steps.many, steps.many, steps.other]);
  });
  it("read a number that is written the way of the language", () => {
    expect(pluralNumber("1.234", "it-IT")).toBe(1234);
    expect(pluralNumber("1\u00A0234,5", "ru-RU")).toBe(1234.5);
    expect(pluralNumber("–", "ru-RU")).toBeNaN();
  });
  it("fall back to the form other", () => {
    expect(pluralForm({ $plural: "count", other: "x" }, { count: 2 }, "ru-RU")).toBe("x");
    expect(pluralForm(steps, undefined, "ru-RU")).toBe(steps.other);
    expect(isPluralText({ $plural: "count", one: "x" })).toBe(false);
  });
  it("are known for every language", () => {
    expect(integerCategories("ru-RU")).toEqual(["one", "few", "many"]);
    expect(integerCategories("it-IT")).toEqual(["one", "other"]);
  });
});

describe("the store with a language from data files", () => {
  afterEach(() => vi.restoreAllMocks());
  const store = (stored: string | undefined, more: Partial<I18nDeps> = {}): { store: ReturnType<typeof createI18nStore>; saved: Map<string, unknown> } => {
    const saved = new Map<string, unknown>(stored === undefined ? [] : [["language", stored]]);
    const preferences = { get: (k: string) => saved.get(k), set: (k: string, v: unknown) => void saved.set(k, v) } as unknown as I18nDeps["preferences"];
    return { store: createI18nStore({ preferences, initialLanguage: () => "en", offered: languages, ...more }), saved };
  };
  const loadsSoon = (language: Language): Promise<void> =>
    Promise.resolve().then(() => addCatalogue(language, [{ common: { cancel: `cancel-${language}` } }]));

  it("is ready when the texts of the start language are there", async () => {
    const { store: s } = store("es", { load: loadsSoon });
    expect(s.getState().language).toBe("es");
    await s.ready;
    expect(s.getState().t("common.cancel")).toBe("cancel-es");
    expect(s.getState().decimalComma).toBe(true);
  });

  it("stays in its language until the other one is read, and the last choice counts", async () => {
    const waiting = new Map<Language, () => void>();
    const { store: s, saved } = store("en", { load: (language) => new Promise((done) => waiting.set(language, () => void loadsSoon(language).then(done))) });
    s.setLanguage("fr");
    expect(s.getState().language).toBe("en");
    s.setLanguage("de");
    expect(s.getState().language).toBe("de");
    waiting.get("fr")!();
    await new Promise((r) => setTimeout(r, 5));
    expect(s.getState().language).toBe("de");
    expect(saved.get("language")).toBe("de");
  });

  it("keeps the window as it is when the texts cannot be read", async () => {
    const onLoadError = vi.fn<NonNullable<I18nDeps["onLoadError"]>>();
    const { store: s, saved } = store("de", { load: () => Promise.reject(new Error("gone")), onLoadError });
    s.setLanguage("ru");
    await new Promise((r) => setTimeout(r, 5));
    expect(s.getState().language).toBe("de");
    expect(saved.get("language")).toBe("de");
    expect(onLoadError).toHaveBeenCalledOnce();
  });

  it("starts in English when the texts of the start language cannot be read", async () => {
    const { store: s } = store("ru", { load: () => Promise.reject(new Error("gone")), onLoadError: () => undefined });
    await s.ready;
    expect(s.getState().language).toBe("en");
  });

  it("shows English for a stored language that is not offered, and keeps the choice", () => {
    const { store: s, saved } = store("ru", { offered: ["de", "en"] });
    expect(s.getState().language).toBe("en");
    expect(saved.get("language")).toBe("ru");
  });
});

describe("the choice in the settings", () => {
  const draw = (offered: readonly Language[]): string =>
    renderToStaticMarkup(createElement(LanguageChoice, { label: "Sprache", value: "de", onChange: () => undefined, offered }));
  it("names every offered language in its own words", () => {
    const html = draw(languages);
    for (const id of languages) {
      expect(html).toContain(`data-testid="language-${id}"`);
      expect(html).toContain(languageInfo[id].name);
    }
  });
  it("is a list when the names do not fit in a row", () => {
    expect(draw(languages)).toContain("min-w-[220px]");
    expect(draw(["de", "en"])).not.toContain("min-w-[220px]");
  });
});

describe("dates", () => {
  it("are written the way of the language", () => {
    const date = new Date(2026, 10, 25, 14, 32, 7);
    expect(formatTimestamp(date, "de")).toBe("25.11.2026 14:32:07");
    expect(formatTimestamp(date, "en")).toBe("2026-11-25 14:32:07");
    expect(formatTimestamp(date, "it")).toBe("25/11/2026 14:32:07");
    expect(formatTimestamp(date, "ru")).toBe("25.11.2026 14:32:07");
  });
});

describe("the lengthened texts for tests", () => {
  it("keep the placeholders and grow by a quarter and more", () => {
    const text = "Die Datei {name} hat {count} Schritte und wurde geöffnet.";
    const long = pseudoText(text);
    expect(long).toContain("{name}");
    expect(long).toContain("{count}");
    expect(long.length).toBeGreaterThan(text.length * 1.25);
  });
  it("are made from the German text of every key", () => {
    expect(makeState("de", pseudoText).t("common.cancel")).toContain(makeState("de").t("common.cancel"));
  });
});
