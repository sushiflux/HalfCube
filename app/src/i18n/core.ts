// Translation core: no React, no DOM, so it can be tested on its own.
// German and English are fixed in the code; every other system language gets English.
import { branding } from "../branding.ts";
import type { Preferences } from "../prefs/preferences.ts";
import { de } from "./de.ts";
import { en } from "./en.ts";
import type { CoreMessages, Language, MessageKey, MessageParams, Messages } from "./types.ts";

/** Placeholder of the product name in the message sources; it is replaced once, when the catalogues load. */
export const PRODUCT_PLACEHOLDER = "{product}";

/** A copy of a catalogue with the product placeholder replaced by the name from branding/branding.json. */
export function bindProduct<T>(node: T, name: string = branding.name): T {
  if (typeof node === "string") return node.replaceAll(PRODUCT_PLACEHOLDER, () => name) as T;
  if (Array.isArray(node)) return node.map((item) => bindProduct(item, name)) as T;
  if (typeof node !== "object" || node === null) return node;
  return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, bindProduct(value, name)])) as T;
}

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

/** The texts of the step kinds by kind, from the files the glob found (the kind is the file name). */
export function stepMessages(found: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(found).map(([file, texts]) => [file.replace(/^.*\/([^/]+)\.ts$/, "$1"), texts]));
}

type TextTree = { [key: string]: string | TextTree };
const isTree = (value: unknown): value is TextTree => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A namespace of the core texts (`root`: "sketch", "main", "commands") with the pieces the files of its folder bring put into it, in the order
 * of the file names. A key set twice, or a piece that is not an object of texts, throws and names the file and the key.
 */
export function mergeTexts(root: string, base: unknown, found: Readonly<Record<string, unknown>>): TextTree {
  const merged: TextTree = structuredClone(base as TextTree);
  const put = (target: TextTree, piece: TextTree, file: string, path: string): void => {
    for (const [key, value] of Object.entries(piece)) {
      const at = path === "" ? key : `${path}.${key}`;
      const old = target[key];
      if (isTree(value)) {
        if (old === undefined) target[key] = structuredClone(value);
        else if (isTree(old)) put(old, value, file, at);
        else throw new Error(`${file} sets ${root}.${at} as a group of texts, but it is a text already.`);
      } else if (typeof value === "string") {
        if (old !== undefined) throw new Error(`${file} sets the text ${root}.${at}, which is set already (by another file or the core texts).`);
        target[key] = value;
      } else {
        throw new Error(`${file} sets ${root}.${at} to something that is no text and no group of texts.`);
      }
    }
  };
  for (const [file, piece] of Object.entries(found).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (!isTree(piece)) throw new Error(`${file} does not default-export an object of texts.`);
    put(merged, piece, file, "");
  }
  return merged;
}

/** The sketch namespace of the core texts with the pieces of de/sketch (or en/sketch) put into it (mergeTexts). */
export function mergeSketchTexts(base: unknown, found: Readonly<Record<string, unknown>>): TextTree {
  return mergeTexts("sketch", base, found);
}

/** The pieces a language's files bring, by namespace. */
interface Pieces {
  steps: Readonly<Record<string, unknown>>;
  sketch: Readonly<Record<string, unknown>>;
  main: Readonly<Record<string, unknown>>;
  commands: Readonly<Record<string, unknown>>;
  problem: Readonly<Record<string, unknown>>;
}

/**
 * The whole catalogue of a language: the core texts, the pieces of the sketch under sketch, those of the main window under main, those of the
 * commands under commands, the problem texts of the step kinds under model.problem and the texts of the step kinds under steps.
 */
function withPieces(core: CoreMessages, pieces: Pieces): Messages {
  return {
    ...core,
    sketch: mergeTexts("sketch", core.sketch, pieces.sketch),
    main: mergeTexts("main", core.main, pieces.main),
    commands: mergeTexts("commands", core.commands, pieces.commands),
    model: { ...core.model, problem: mergeTexts("model.problem", core.model.problem, pieces.problem) },
    steps: stepMessages(pieces.steps),
  } as Messages;
}

export const catalogues: Record<Language, Messages> = {
  de: bindProduct(withPieces(de, { steps: deSteps, sketch: deSketch, main: deMain, commands: deCommands, problem: deProblem })),
  en: bindProduct(withPieces(en, { steps: enSteps, sketch: enSketch, main: enMain, commands: enCommands, problem: enProblem })),
};

export const languagePreferenceKey = "language";

/** "de", "de-AT", "de_CH" -> de; everything else -> en. */
export function normalizeLanguage(tag: string | undefined): Language | undefined {
  if (!tag) return undefined;
  const base = tag.trim().toLowerCase().split(/[-_]/)[0];
  if (!base) return undefined;
  return base === "de" ? "de" : "en";
}

export interface InitialLanguageSources {
  /** A language handed over by the desktop setup (the language the user chose while installing), if any. */
  handedOver?: string | undefined;
  /** navigator.languages, most preferred first. */
  browserLanguages?: readonly string[] | undefined;
}

/** The first-start language: the setup's choice, otherwise the system language (de* -> de, else en). */
export function resolveInitialLanguage(sources: InitialLanguageSources): Language {
  const handed = normalizeLanguage(sources.handedOver);
  if (handed) return handed;
  const first = sources.browserLanguages?.find((tag) => tag.trim() !== "");
  return normalizeLanguage(first) ?? "en";
}

/** Fills {name} placeholders. A placeholder without a value stays visible, so a missing parameter is easy to spot. */
export function formatMessage(template: string, params?: MessageParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = params[name];
    return value === undefined ? whole : String(value);
  });
}

export function lookup(messages: Messages, key: MessageKey): string {
  let node: unknown = messages;
  for (const part of key.split(".")) {
    if (typeof node !== "object" || node === null) throw new Error(`Missing message "${key}".`);
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node !== "string") throw new Error(`Missing message "${key}".`);
  return node;
}

export type Translate = (key: MessageKey, params?: MessageParams) => string;

export interface I18nState {
  language: Language;
  t: Translate;
}

export interface I18nStore {
  getState: () => I18nState;
  subscribe: (listener: () => void) => () => void;
  setLanguage: (language: Language) => void;
}

export interface I18nDeps {
  preferences: Pick<Preferences, "get" | "set">;
  /** Injectable first-start language, so the desktop setup can hand its choice over later. */
  initialLanguage: () => Language;
  /** Called with the language at start and after every change (the app writes <html lang>). */
  apply?: (language: Language) => void;
  /** Dev builds only: forces a language for this page load without storing it. */
  override?: Language | undefined;
}

export function makeState(language: Language): I18nState {
  const messages = catalogues[language];
  return { language, t: (key, params) => formatMessage(lookup(messages, key), params) };
}

export function createI18nStore(deps: I18nDeps): I18nStore {
  const stored = deps.preferences.get(languagePreferenceKey);
  let language: Language;
  if (stored === "de" || stored === "en") {
    language = stored;
  } else {
    // First start: the system (or the setup) decides once, then the choice is stored.
    language = deps.initialLanguage();
    deps.preferences.set(languagePreferenceKey, language);
  }
  let state = makeState(deps.override ?? language);
  deps.apply?.(state.language);

  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setLanguage(next) {
      if (next === state.language) return;
      state = makeState(next);
      deps.preferences.set(languagePreferenceKey, next);
      deps.apply?.(next);
      for (const listener of [...listeners]) listener();
    },
  };
}

/** "de-DE" style date and time for messages that carry a time, e.g. 25.11.2026 14:32:07 / 2026-11-25 14:32:07. */
export function formatTimestamp(date: Date, language: Language): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const time = `${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
  return language === "de"
    ? `${p(date.getDate())}.${p(date.getMonth() + 1)}.${date.getFullYear()} ${time}`
    : `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${time}`;
}
