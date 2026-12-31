// Putting the text catalogue of a language together from its data files. Pure and without anything of the bundler, so scripts and tests can use it on
// the files on disk as the program does on its bundle (core.ts).
import { branding } from "../branding.ts";
import { isPluralNode, isPluralText } from "./plural.ts";

/** Placeholder of the product name in the message sources; it is replaced once, when the catalogues load. */
export const PRODUCT_PLACEHOLDER = "{product}";

/** A copy of a catalogue with the product placeholder replaced by the name from branding/branding.json. */
export function bindProduct<T>(node: T, name: string = branding.name): T {
  if (typeof node === "string") return node.replaceAll(PRODUCT_PLACEHOLDER, () => name) as T;
  if (Array.isArray(node)) return node.map((item) => bindProduct(item, name)) as T;
  if (typeof node !== "object" || node === null) return node;
  return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, bindProduct(value, name)])) as T;
}

export type TextTree = { [key: string]: string | TextTree };
export const isTree = (value: unknown): value is TextTree => typeof value === "object" && value !== null && !Array.isArray(value);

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
