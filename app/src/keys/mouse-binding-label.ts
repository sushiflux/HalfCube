// A mouse binding in words: "Umschalt + mittlere Maustaste" for a sentence, and its parts for the key caps of the settings page. Every help text that names a
// combination builds it from the bindings that apply, so none can go stale.
import type { Translate } from "../i18n/core.ts";
import type { Language } from "../i18n/types.ts";
import { chordLabel } from "./chord-label.ts";
import { isHoldModifier, type MouseBinding, type MouseButton } from "./mouse-binding.ts";

/** The held key as it is printed: "Umschalt", "AltGr", "D". */
export const holdLabel = (hold: string, language: Language): string => (hold === "Shift" ? (language === "de" ? "Umschalt" : "Shift") : hold === "Ctrl" ? (language === "de" ? "Strg" : "Ctrl") : isHoldModifier(hold) ? hold : chordLabel(hold, language));

export const buttonLabel = (t: Translate, button: MouseButton): string => t(`main.mouse.buttons.${button}`);

export const bindingParts = (t: Translate, language: Language, b: MouseBinding): string[] => [...(b.hold === null ? [] : [holdLabel(b.hold, language)]), buttonLabel(t, b.button)];

export const bindingLabel = (t: Translate, language: Language, b: MouseBinding): string => bindingParts(t, language, b).join(" + ");
