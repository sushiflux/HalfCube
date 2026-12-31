// The German texts: every data file of translations/de/. They are part of the window's own bundle (core.ts imports this file at once), because German is
// the source of every text. The texts of the setup are not part of the window.
export default import.meta.glob<unknown>(["../../../../translations/de/**/*.json", "!**/setup.json"], { eager: true, import: "default" });
