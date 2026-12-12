// German texts of the ring menu (hold the right mouse button in the 3D view); put into main.* of the catalogue (core.ts).
// English has to match this shape exactly (en/main/ring.ts is typed against it).
const texts = {
  ring: {
    label: "Ringmenü",
    // The centre of the ring and its reasons (what the Space bar would do, see use-repeat-last.ts).
    centre: "Letzte Aktion wiederholen",
    centreKey: "Leertaste",
    repeatNothing: "Es gibt noch keine Aktion zum Wiederholen.",
    repeatBusy: "Gerade läuft ein Befehl: bestätige oder beende ihn zuerst.",
    repeatAlready: "„{name}“ ist schon aktiv.",
    repeatUnavailable: "„{name}“ ist jetzt nicht möglich.",
    // The list under the ring.
    listLabel: "Menü für {name}",
    listLabelSketch: "Menü der Skizze",
    headBody: "Körper",
    headBodies: "Körper",
    headComponent: "Komponente",
    listBusy: "Das geht nicht, solange eine Funktion die Ansicht benutzt: bestätige oder beende sie zuerst.",
    construction: "Hilfslinie",
    constructionOff: "Hilfslinie aufheben",
    constructionNone: "Wähle zuerst Linien oder Kurven der Skizze.",
    align: "Auf Skizze ausrichten",
    undoKeys: "Strg + Z",
    // The accessible name of an entry that cannot be used: its name and the reason.
    unavailableName: "{name}, nicht verfügbar: {reason}",
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    ring: typeof texts;
  }
}

export default texts;
