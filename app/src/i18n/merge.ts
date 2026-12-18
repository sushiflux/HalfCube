// Putting the text catalogue of a language together from its pieces. Pure and without anything of the bundler, so the check script of the
// translations (scripts/i18n/) builds the same catalogue from the files on disk as the program does from its bundle (core.ts).
import { branding } from "../branding.ts";
import { isPluralNode, isPluralText } from "./plural.ts";
import type { CoreMessages, Messages } from "./types.ts";

/** Placeholder of the product name in the message sources; it is replaced once, when the catalogues load. */
export const PRODUCT_PLACEHOLDER = "{product}";

/** A copy of a catalogue with the product placeholder replaced by the name from branding/branding.json. */
export function bindProduct<T>(node: T, name: string = branding.name): T {
  if (typeof node === "string") return node.replaceAll(PRODUCT_PLACEHOLDER, () => name) as T;
  if (Array.isArray(node)) return node.map((item) => bindProduct(item, name)) as T;
  if (typeof node !== "object" || node === null) return node;
  return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, bindProduct(value, name)])) as T;
}

/** The texts of the step kinds by kind, from the files the glob found (the kind is the file name). */
export function stepMessages(found: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(found).map(([file, texts]) => [file.replace(/^.*\/([^/]+)\.ts$/, "$1"), texts]));
}

export type TextTree = { [key: string]: string | TextTree };
export const isTree = (value: unknown): value is TextTree => typeof value === "object" && value !== null && !Array.isArray(value);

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
export interface Pieces {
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
export function withPieces(core: CoreMessages, pieces: Pieces): Messages {
  return {
    ...core,
    sketch: mergeTexts("sketch", core.sketch, pieces.sketch),
    main: mergeTexts("main", core.main, pieces.main),
    commands: mergeTexts("commands", core.commands, pieces.commands),
    model: { ...core.model, problem: mergeTexts("model.problem", core.model.problem, pieces.problem) },
    steps: stepMessages(pieces.steps),
  } as Messages;
}

/**
 * A translated catalogue: the shape and every text of `base` (English), with the texts the translation has in their place. It goes by the keys of
 * `base`: a key the translation lacks, a group where a text belongs or the other way round leaves the English text standing, and a key that
 * `base` does not have is ignored, so an old or damaged data file can never break the window. `piece` may be several files, put together by putFiles.
 */
export function overlay<T>(base: T, piece: unknown): T {
  if (typeof base === "string") return ((typeof piece === "string" && piece !== "") || isPluralText(piece) ? piece : base) as T;
  if (!isTree(base)) return base;
  const from: TextTree = isTree(piece) && !isPluralNode(piece) ? piece : {};
  return Object.fromEntries(Object.entries(base).map(([key, value]) => [key, overlay<unknown>(value, Object.hasOwn(from, key) ? from[key] : undefined)])) as T;
}

/** The data files of one language as one tree. Every file holds its texts under their full path, so the files only have to be laid over each other. */
export function putFiles(files: readonly unknown[]): TextTree {
  const out: TextTree = {};
  const put = (target: TextTree, piece: TextTree): void => {
    for (const [key, value] of Object.entries(piece)) {
      const old = Object.hasOwn(target, key) ? target[key] : undefined;
      if (isTree(value) && !isPluralNode(value) && isTree(old) && !isPluralNode(old)) put(old, value);
      else target[key] = isTree(value) ? structuredClone(value) : value;
    }
  };
  for (const file of files) if (isTree(file)) put(out, file);
  return out;
}
