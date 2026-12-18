// The Spanish texts: every data file of translations/es/ in one chunk of the bundle (core.ts loads it when the language is used). The texts of the
// setup are not part of the window.
export default import.meta.glob<unknown>(["../../../../translations/es/**/*.json", "!**/language.json", "!**/setup.json"], { eager: true, import: "default" });
