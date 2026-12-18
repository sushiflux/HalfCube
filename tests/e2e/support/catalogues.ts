// The texts of the program in every language, flat (key -> text), for the specs that look for words in the wrong language, for raw keys and for the
// expected label of a button. They are read through Vite's module loader, because the catalogue code uses import.meta.glob (the same way the
// program's bundle builds it), so what is read here is exactly what the program shows.
import { createServer, type ViteDevServer } from "vite";
import { repoRoot } from "./paths.ts";

export const LANGUAGE_IDS = ["de", "en", "es", "fr", "it", "ru"] as const;
export type LanguageId = (typeof LANGUAGE_IDS)[number];

interface CoreModule {
  catalogueOf(language: LanguageId): Record<string, unknown>;
  loadCatalogue(language: LanguageId): Promise<void>;
}

/** Every text of a catalogue under its full key; a text with plural forms gives one entry per form ("steps#few"). */
function flatten(node: unknown, prefix: string, out: Map<string, string>): void {
  if (typeof node === "string") {
    out.set(prefix, node);
    return;
  }
  if (typeof node !== "object" || node === null) return;
  const record = node as Record<string, unknown>;
  if ("$plural" in record) {
    for (const [form, text] of Object.entries(record)) if (form !== "$plural" && typeof text === "string") out.set(`${prefix}#${form}`, text);
    return;
  }
  for (const [key, child] of Object.entries(record)) flatten(child, prefix === "" ? key : `${prefix}.${key}`, out);
}

const cache = new Map<LanguageId, ReadonlyMap<string, string>>();
let loading: Promise<void> | undefined;

/** Reads every language once: the translated ones are loaded with dynamic imports, which need the loader to be alive, so it is closed afterwards. */
function loadAll(): Promise<void> {
  loading ??= (async () => {
    // The channel decides nothing about the texts; the build constant only has to exist.
    const server: ViteDevServer = await createServer({
      root: repoRoot,
      configFile: false,
      logLevel: "silent",
      appType: "custom",
      server: { middlewareMode: true, hmr: false, watch: null },
      define: { __BUILD_INFO__: JSON.stringify({ id: "v2026.1.2.3.4", channel: "dev" }) },
      optimizeDeps: { noDiscovery: true },
    });
    try {
      const module = (await server.ssrLoadModule("/app/src/i18n/core.ts")) as unknown as CoreModule;
      for (const language of LANGUAGE_IDS) {
        await module.loadCatalogue(language);
        const out = new Map<string, string>();
        flatten(module.catalogueOf(language), "", out);
        cache.set(language, out);
      }
    } finally {
      await server.close();
    }
  })();
  return loading;
}

/** The flat texts of one language as the program has them (English where a language has none). */
export async function textsOf(language: LanguageId): Promise<ReadonlyMap<string, string>> {
  await loadAll();
  return cache.get(language)!;
}

/** The text of one key in one language; throws when there is none (a spec that names a key that does not exist is wrong). */
export async function textOf(language: LanguageId, key: string): Promise<string> {
  const text = (await textsOf(language)).get(key);
  if (text === undefined) throw new Error(`The language ${language} has no text "${key}".`);
  return text;
}
