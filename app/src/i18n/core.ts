// Translation core: no React, no DOM, so it can be tested on its own.
// German and English are typed code of this folder. The other languages (registry.ts) are data files under translations/, loaded when one is used.
import { de } from "./de.ts";
import { en } from "./en.ts";
import { bindProduct, isTree, overlay, putFiles, withPieces, type TextTree } from "./merge.ts";
import { isPluralText, pluralForm } from "./plural.ts";
import { contentLanguage, isContentLanguage, isLanguage, localeOf, offeredLanguages, usesDecimalComma, type ContentLanguage, type Language } from "./registry.ts";
import type { Preferences } from "../prefs/preferences.ts";
import type { MessageKey, MessageParams, Messages } from "./types.ts";

export { bindProduct, mergeSketchTexts, mergeTexts, PRODUCT_PLACEHOLDER, stepMessages } from "./merge.ts";

// The texts of the step kinds: one file per kind and language (de/<kind>.ts, en/<kind>.ts), default-exporting the texts. The file name is the
// kind, so a new kind's texts are found by being put there. They stand at steps.<kind>.* of the catalogue.
const deSteps = import.meta.glob<unknown>("./de/*.ts", { eager: true, import: "default" });
const enSteps = import.meta.glob<unknown>("./en/*.ts", { eager: true, import: "default" });
// The texts of the sketch tools and shapes: one file per package and language (de/sketch/<name>.ts, en/sketch/<name>.ts), default-exporting
// a piece of the sketch namespace ({ tools: {...}, prompt: {...}, ... }); every piece is put into sketch.* of the catalogue next to the core
// texts of de.ts and en.ts. A key that two pieces (or a piece and the core texts) both set is a mistake in the code: it throws at load.
const deSketch = import.meta.glob<unknown>("./de/sketch/*.ts", { eager: true, import: "default" });
const enSketch = import.meta.glob<unknown>("./en/sketch/*.ts", { eager: true, import: "default" });
// The same for the texts of the main window (de/main/<name>.ts, en/main/<name>.ts, put into main.*) and the titles of the commands that tool
// packages bring (de/commands/<name>.ts, en/commands/<name>.ts, put into commands.*): a package adds its own files and never edits de.ts or en.ts.
const deMain = import.meta.glob<unknown>("./de/main/*.ts", { eager: true, import: "default" });
const enMain = import.meta.glob<unknown>("./en/main/*.ts", { eager: true, import: "default" });
const deCommands = import.meta.glob<unknown>("./de/commands/*.ts", { eager: true, import: "default" });
const enCommands = import.meta.glob<unknown>("./en/commands/*.ts", { eager: true, import: "default" });
// The words of the engine's problem codes that a step kind brings: one file per kind and language (de/problem/<kind>.ts, en/problem/<kind>.ts),
// default-exporting `{ <problem_code>: "text", ... }`; every piece is put into model.problem.* next to the core texts of de.ts and en.ts, so a
// kind adds its own file and never edits de.ts or en.ts. A code that two files (or a file and the core texts) both set throws at load.
const deProblem = import.meta.glob<unknown>("./de/problem/*.ts", { eager: true, import: "default" });
const enProblem = import.meta.glob<unknown>("./en/problem/*.ts", { eager: true, import: "default" });

export const catalogues: Record<ContentLanguage, Messages> = {
  de: bindProduct(withPieces(de, { steps: deSteps, sketch: deSketch, main: deMain, commands: deCommands, problem: deProblem })),
  en: bindProduct(withPieces(en, { steps: enSteps, sketch: enSketch, main: enMain, commands: enCommands, problem: enProblem })),
};

// ---------------------------------------------------------------------------------------------------------------------------------------
// The translated languages: one chunk of the bundle each (files/<id>.ts gathers the data files of translations/<id>/), read from the program's own
// files when the language is used for the first time.

type TranslatedLanguage = Exclude<Language, ContentLanguage>;

const loaders: Readonly<Record<TranslatedLanguage, () => Promise<{ default: Readonly<Record<string, unknown>> }>>> = {
  es: () => import("./files/es.ts"),
  fr: () => import("./files/fr.ts"),
  it: () => import("./files/it.ts"),
  ru: () => import("./files/ru.ts"),
};

interface Translated {
  messages: Messages;
  /** What the files hold beside the catalogue: the names of the material library. */
  library: TextTree;
}

const translated = new Map<Language, Translated>();

/** Takes the data files of a language into the program; what they lack stays English. */
export function addCatalogue(language: Language, files: readonly unknown[]): void {
  const tree = bindProduct(putFiles(files));
  const library = tree["library"];
  translated.set(language, { messages: overlay(catalogues.en, tree), library: isTree(library) ? library : {} });
}

/** Whether the texts of the language are there. German and English always are. */
export const isLoaded = (language: Language): boolean => isContentLanguage(language) || translated.has(language);

export async function loadCatalogue(language: Language): Promise<void> {
  if (isContentLanguage(language) || translated.has(language)) return;
  addCatalogue(language, Object.values((await loaders[language]()).default));
}

/** The catalogue of a language: its own texts, with English where it has none (or while it is not loaded). */
export const catalogueOf = (language: Language): Messages => (isContentLanguage(language) ? catalogues[language] : (translated.get(language)?.messages ?? catalogues.en));

/** The name of a library entry in the language; the English one where the language has none. */
export function libraryName(kind: "materials" | "appearances", entry: { key: string; name: Readonly<Record<ContentLanguage, string>> }, language: Language): string {
  const names = translated.get(language)?.library[kind];
  const name = isTree(names) && Object.hasOwn(names, entry.key) ? names[entry.key] : undefined;
  return typeof name === "string" && name !== "" ? name : entry.name[contentLanguage(language)];
}

export const languagePreferenceKey = "language";

/** The offered language of a tag ("de", "de-AT", "de_CH" -> de); English for every other one. */
export function normalizeLanguage(tag: string | undefined, offered: readonly Language[] = offeredLanguages): Language | undefined {
  if (!tag) return undefined;
  const base = tag.trim().toLowerCase().split(/[-_]/)[0];
  if (!base) return undefined;
  return offered.find((id) => id === base) ?? "en";
}

export interface InitialLanguageSources {
  /** A language handed over by the desktop setup (the language the user chose while installing), if any. */
  handedOver?: string | undefined;
  /** navigator.languages, most preferred first. */
  browserLanguages?: readonly string[] | undefined;
}

/** The first-start language: the setup's choice, otherwise the system language when the program offers it, else English. */
export function resolveInitialLanguage(sources: InitialLanguageSources, offered: readonly Language[] = offeredLanguages): Language {
  const handed = normalizeLanguage(sources.handedOver, offered);
  if (handed) return handed;
  const first = sources.browserLanguages?.find((tag) => tag.trim() !== "");
  return normalizeLanguage(first, offered) ?? "en";
}

/** Fills {name} placeholders. A placeholder without a value stays visible, so a missing parameter is easy to spot. */
export function formatMessage(template: string, params?: MessageParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = params[name];
    return value === undefined ? whole : String(value);
  });
}

function find(messages: Messages, key: MessageKey): unknown {
  let node: unknown = messages;
  for (const part of key.split(".")) {
    if (typeof node !== "object" || node === null) throw new Error(`Missing message "${key}".`);
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}

export function lookup(messages: Messages, key: MessageKey): string {
  const node = find(messages, key);
  if (typeof node !== "string") throw new Error(`Missing message "${key}".`);
  return node;
}

/** The text of a key for these parameters: a text with plural forms (a data file of a language, plural.ts) gives the form of its number. */
function textFor(messages: Messages, key: MessageKey, params: MessageParams | undefined, language: Language): string {
  const node = find(messages, key);
  if (typeof node === "string") return node;
  if (isPluralText(node)) return pluralForm(node, params, localeOf(language));
  throw new Error(`Missing message "${key}".`);
}

export interface Translate {
  (key: MessageKey, params?: MessageParams): string;
  /** The language of the texts, for what is made with a translate function only and has to write numbers its way. */
  readonly language?: Language;
}

export interface I18nState {
  language: Language;
  /** Whether the language writes 1,5 and not 1.5 (registry.ts, usesDecimalComma). */
  decimalComma: boolean;
  t: Translate;
}

export interface I18nStore {
  getState: () => I18nState;
  subscribe: (listener: () => void) => () => void;
  /** Switches once the texts are there: at once for German, English and a language used before, else after its file is read. */
  setLanguage: (language: Language) => void;
  /** Settled when the texts of the start language are there. Nothing is drawn before, so no text shows up in another language first. */
  ready: Promise<void>;
}

export interface I18nDeps {
  preferences: Pick<Preferences, "get" | "set">;
  /** Injectable first-start language, so the desktop setup can hand its choice over later. */
  initialLanguage: () => Language;
  /** Called with the language at start and after every change (the app writes <html lang>). */
  apply?: (language: Language) => void;
  /** Dev builds only: forces a language for this page load without storing it. */
  override?: Language | undefined;
  /** Dev builds only: changes every text before its placeholders are filled (the lengthened texts of dev/pseudo-texts.ts). */
  disguise?: (() => Promise<(text: string) => string>) | undefined;
  /** Reads the texts of a language; tests hand in their own. */
  load?: (language: Language) => Promise<void>;
  /** The languages that can be chosen; tests hand in their own. */
  offered?: readonly Language[];
  /** Called when the texts of a language could not be read; the window then stays in its language (English at the start). */
  onLoadError?: (language: Language, error: unknown) => void;
}

export function makeState(language: Language, disguise: (text: string) => string = (text) => text): I18nState {
  const messages = catalogueOf(language);
  const t = (key: MessageKey, params?: MessageParams): string => formatMessage(disguise(textFor(messages, key, params, language)), params);
  return { language, decimalComma: usesDecimalComma(language), t: Object.assign(t, { language }) };
}

export function createI18nStore(deps: I18nDeps): I18nStore {
  const stored = deps.preferences.get(languagePreferenceKey);
  const load = deps.load ?? loadCatalogue;
  let language: Language;
  if (isLanguage(stored)) {
    // A language that is not offered any more (an older version of the program opens the settings of a newer one): English, and the choice stays stored.
    language = (deps.offered ?? offeredLanguages).includes(stored) ? stored : "en";
  } else {
    // First start: the system (or the setup) decides once, then the choice is stored.
    language = deps.initialLanguage();
    deps.preferences.set(languagePreferenceKey, language);
  }
  let disguise: ((text: string) => string) | undefined;
  // The language asked for last; `state` follows when its texts are there.
  let wanted = deps.override ?? language;
  let state = makeState(wanted);
  deps.apply?.(state.language);

  const listeners = new Set<() => void>();
  const show = (next: Language): void => {
    wanted = next;
    state = makeState(next, disguise);
    deps.apply?.(next);
    for (const listener of [...listeners]) listener();
  };

  const start = async (): Promise<void> => {
    const first = wanted;
    if (isLoaded(first) && !deps.disguise) return;
    try {
      await load(first);
      disguise = await deps.disguise?.();
      if (wanted === first) show(first);
    } catch (error) {
      deps.onLoadError?.(first, error);
      if (wanted === first) show("en");
    }
  };

  return {
    ready: start(),
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setLanguage(next) {
      if (next === wanted) return;
      const choose = (): void => {
        deps.preferences.set(languagePreferenceKey, next);
        show(next);
      };
      wanted = next;
      if (isLoaded(next)) return choose();
      load(next).then(
        () => {
          // Another language was chosen while this one was read: the last choice counts.
          if (wanted === next) choose();
        },
        (error: unknown) => {
          deps.onLoadError?.(next, error);
          if (wanted === next) wanted = state.language;
        },
      );
    },
  };
}

/** Date and time to the second for messages that carry a time, e.g. 25.11.2026 14:32:07 / 2026-11-25 14:32:07; any other language writes its own date. */
export function formatTimestamp(date: Date, language: Language): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const time = `${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
  if (language === "de") return `${p(date.getDate())}.${p(date.getMonth() + 1)}.${date.getFullYear()} ${time}`;
  if (language === "en") return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${time}`;
  return `${new Intl.DateTimeFormat(localeOf(language), { day: "2-digit", month: "2-digit", year: "numeric" }).format(date)} ${time}`;
}
