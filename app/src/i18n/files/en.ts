// The English texts: every data file of translations/en/. They are part of the window's own bundle (core.ts imports this file at once), because English
// stands in for whatever another language lacks. The texts of the setup are not part of the window.
export default import.meta.glob<unknown>(["../../../../translations/en/**/*.json", "!**/setup.json"], { eager: true, import: "default" });
