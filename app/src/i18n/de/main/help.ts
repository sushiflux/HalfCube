// German texts of the help in the program: the book in the title bar, the manual panel beside the view, the cards at the tools of the toolbar and the page "Hilfe" of the
// settings; put into main.* of the catalogue (core.ts). English has to match this shape exactly (en/main/help.ts is typed against it).
const texts = {
  help: {
    // The book in the title bar and the command of the search.
    button: "Handbuch",
    buttonTip: "Handbuch (F1)",
    buttonJump: "Handbuch, springt zu: {section}",
    // The panel.
    panelName: "Handbuch",
    title: "Handbuch",
    toc: "Inhalt zeigen",
    tocHide: "Inhalt ausblenden",
    browser: "Im Browser öffnen",
    browserFailed: "Das Handbuch konnte nicht im Browser geöffnet werden: {message}",
    frameTitle: "Handbuch",
    resize: "Breite der Handbuch-Leiste ändern",
    loading: "Das Handbuch wird geladen.",
    missingTitle: "Das Handbuch ist nicht da",
    missingText: "Die Seiten des Handbuchs fehlen: {address} antwortet nicht. Sie gehören zum Programm. Installiere {product} neu, dann ist das Handbuch wieder da. Deine Projekte bleiben erhalten.",
    // The search of the command search ("Handbuch öffnen").
    searchName: "Handbuch öffnen",
    searchAlias: "Hilfe Anleitung Dokumentation Buch F1 Handbuch Manual",
    // The card at a tool.
    more: "Mehr im Handbuch",
    playClip: "Clip abspielen",
    pauseClip: "Clip anhalten",
    clipLabel: "Kurzer Clip: {name}",
    cardLabel: "Hilfe zu {name}",
    // The page "Hilfe" of the settings.
    settings: {
      tab: "Hilfe",
      cards: "Hilfe-Karten an Werkzeugen",
      cardsHelp: "Ein (Vorgabe): Zeigst du auf ein Werkzeug und wartest einen Moment, erscheint eine Karte mit Name, Taste und kurzer Erklärung. Aus: Es gibt nur den kleinen Hinweis mit dem Namen des Werkzeugs. Das Handbuch neben der Ansicht (Taste F1) bleibt immer erreichbar.",
      clips: "Clips in den Hilfe-Karten",
      clipsHelp: "Ein (Vorgabe): Bleibst du etwas länger auf dem Werkzeug, klappt unter dem Text ein kurzer Clip auf. Aus: Die Karte zeigt nur Text. Gilt nur, solange die Hilfe-Karten eingeschaltet sind.",
    },
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    help: typeof texts;
  }
}

export default texts;
