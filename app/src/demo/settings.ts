// The settings of the demo: kept in the tab's session storage, so a reload keeps the language and the theme and closing the tab forgets them. Nothing is stored
// beyond that. When the browser refuses the storage they live in memory.
import { branding } from "../branding.ts";
import { languagePreferenceKey } from "../i18n/core.ts";
import { isLanguage, offeredLanguages } from "../i18n/registry.ts";
import type { SettingsBridge } from "../prefs/settings-bridge.ts";
import { themePreferenceKeys } from "../theme/store.ts";
import { isMode } from "../theme/themes.ts";

const PREFIX = `${branding.slug}.demo.`;

/**
 * What the page that links to the demo hands over in the address (?lang=en&mode=dark): the language of that page and its light or dark view. They are the first
 * choice of this visit, used only while the tab has made none of its own; a value that is not an offered language or not light or dark is ignored.
 */
export function handedOverChoices(search: string): Readonly<Record<string, string>> {
  const query = new URLSearchParams(search);
  const lang = query.get("lang");
  const mode = query.get("mode");
  return {
    ...(isLanguage(lang) && offeredLanguages.includes(lang) ? { [languagePreferenceKey]: lang } : {}),
    ...(isMode(mode) ? { [themePreferenceKeys.mode]: mode } : {}),
  };
}

export function createDemoSettings(storage: () => Pick<Storage, "getItem" | "setItem" | "removeItem"> = () => sessionStorage, handedOver: Readonly<Record<string, string>> = {}): SettingsBridge {
  const memory = new Map<string, string>();
  const quietly = <T>(job: () => T): T | undefined => {
    try {
      return job();
    } catch {
      return undefined;
    }
  };
  return {
    get: (key) => memory.get(key) ?? quietly(() => storage().getItem(PREFIX + key)) ?? handedOver[key] ?? undefined,
    set(key, value) {
      memory.set(key, value);
      quietly(() => storage().setItem(PREFIX + key, value));
    },
    remove(key) {
      memory.delete(key);
      quietly(() => storage().removeItem(PREFIX + key));
    },
    legacyImported: true,
    importLegacy: () => Promise.resolve({ ok: true, persisted: false }),
    startupProblem: null,
    startupProblemShown: () => undefined,
    onWriteFailure: () => () => undefined,
  };
}
