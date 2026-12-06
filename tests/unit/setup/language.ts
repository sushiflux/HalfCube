// Unit tests run with German as the start language, whatever the language of the machine they run on. The app picks its
// start language from navigator.languages (resolveInitialLanguage), and Node has a global navigator, so without this
// the default names ("Fase1", "Körper3" ...) the tests expect would only appear on a German PC.
const language = "de-DE";

if (typeof globalThis.navigator !== "undefined") {
  Object.defineProperty(globalThis.navigator, "languages", { value: [language], configurable: true });
  Object.defineProperty(globalThis.navigator, "language", { value: language, configurable: true });
}
