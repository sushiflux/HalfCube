// German texts of the support button in the title bar and its card (support/SupportButton.tsx). Put into main.* of the catalogue (core.ts).
const texts = {
  support: {
    title: "{product} unterstützen",
    tip: "{product} freiwillig unterstützen",
    text: "Freiwillig, keine Gegenleistung. {product} bleibt kostenlos und voll nutzbar, auch ohne Unterstützung.",
    open: "Spendenseite im Browser öffnen",
    browser: "Die Spendenseite öffnet in deinem Browser. Im Programm wird nichts bezahlt.",
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    support: typeof texts;
  }
}

export default texts;
