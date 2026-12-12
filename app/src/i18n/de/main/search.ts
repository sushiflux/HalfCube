// German texts of the command search (the key S, the search field of the title bar, "Alle Befehle suchen" in the ring menu); put into main.* of the
// catalogue (core.ts). English has to match this shape exactly (en/main/search.ts is typed against it).
const texts = {
  search: {
    label: "Befehlssuche",
    // The field in the title bar.
    field: "Befehl suchen",
    // The input of the list that opens at the pointer.
    placeholder: "Befehl, Menü oder Einstellung suchen",
    list: "Treffer der Befehlssuche",
    // The groups of the list.
    groupRecent: "Zuletzt benutzt",
    groupTool: "Befehle",
    groupMenu: "Menü",
    groupSetting: "Einstellungen",
    recentMark: "Zuletzt benutzt",
    // The list without a text and without recently used commands, and without a hit.
    emptyTitle: "Noch nichts benutzt",
    emptyHint: "Tippe den Anfang eines Befehls, einer Menüfunktion oder einer Einstellung.",
    noneTitle: "Nichts gefunden",
    noneHint: "Probiere den Anfang eines Wortes, zum Beispiel „ver“ für Verrunden.",
    resultsOne: "1 Treffer",
    resultsMany: "{count} Treffer",
    // The line under the list.
    hintMove: "wählen",
    hintRun: "ausführen",
    hintClose: "schließen",
    // The words of the keys.
    keyEnter: "Enter",
    keyEsc: "Esc",
    // Why an entry cannot be used.
    needsSketch: "Braucht eine offene Skizze.",
    noFiles: "Dateifunktionen gibt es nur im Desktop-Programm.",
    nothingToSave: "Es gibt nichts zu speichern.",
    nothingToUndo: "Es gibt nichts zum Rückgängigmachen.",
    nothingToRedo: "Es gibt nichts zum Wiederholen.",
    // Where an entry is.
    locSettings: "Einstellungen",
    locTitleBar: "Titelleiste",
    undoKeys: "Strg+Z",
    redoKeys: "Strg+Y",
    // The accessible name of an entry that cannot be used: its name and the reason.
    unavailableName: "{name}, nicht verfügbar: {reason}",
    // The entry of the ring menu's list.
    ringEntry: "Alle Befehle suchen",
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    search: typeof texts;
  }
}

export default texts;
