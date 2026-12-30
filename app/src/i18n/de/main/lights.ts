// German texts of the lights in the render workspace: the list beside the model, the lamps in the browser tree, and what stands over the model while a lamp is put
// down or aimed; put into main.* of the catalogue (core.ts). English has to match this shape exactly.
const texts = {
  lights: {
    title: "Leuchten",
    add: "Leuchte",
    addTip: "Setzt eine Leuchte auf dein Modell. Ihre Schatten siehst du erst im fertigen Bild.",
    kind: { spot: "Strahler", bulb: "Glühbirne", panel: "Leuchtfläche", strip: "LED-Streifen" },
    kindHint: {
      spot: "Ein Lichtkegel, den du ausrichtest",
      bulb: "Leuchtet in alle Richtungen",
      panel: "Weiches Licht aus einem Rechteck",
      strip: "Leuchtet an einer Kante entlang",
    },
    empty: "Noch keine Leuchte. Setz eine auf dein Modell, oder lass ein Teil im Erscheinungsbild leuchten.",
    partGlows: "leuchtet selbst",
    faceGlows: "eine Fläche leuchtet",
    sitsOn: "sitzt auf: {body}",
    missing: { body: "Ihr Teil fehlt", face: "Ihre Fläche fehlt", edge: "Ihre Kante fehlt" },
    missingText: {
      body: "Das Teil, auf dem diese Leuchte saß, gibt es nicht mehr. Setz sie auf ein anderes Teil, oder entferne sie.",
      face: "Die Fläche, auf der diese Leuchte saß, gibt es nicht mehr. Setz sie auf eine andere Fläche, oder entferne sie.",
      edge: "Die Kante, an der dieser LED-Streifen saß, gibt es nicht mehr. Setz ihn an eine andere Kante, oder entferne ihn.",
    },
    linkedInGroup: "In einer Gruppe kannst du sie trotzdem mit den anderen schalten.",
    onOff: "{name} einschalten",
    more: "Mehr zu {name}",
    showRest: "{count} weitere zeigen",
    onlyBrightest: "Am Modell leuchten nur die hellsten. Im fertigen Bild leuchten alle.",
    chosen: "{count} ausgewählt",
    // What can be done with a light.
    cone: "Lichtkegel",
    narrow: "schmal",
    wide: "breit",
    size: "Durchmesser",
    width: "Breite",
    height: "Höhe",
    turn: "Drehung",
    lift: "Abstand",
    range: "{name}: {min} bis {max} {unit}",
    moveTo: "Neu setzen",
    straight: "Wieder geradeaus leuchten",
    rename: "Umbenennen",
    remove: "Entfernen",
    removeMany: "{count} Leuchten entfernen",
    renameLabel: "Neuer Name für {name}",
    menu: "Leuchte",
    // Groups.
    group: "Gruppe",
    makeGroup: "Gruppe bilden",
    intoGroup: "In eine Gruppe legen",
    leaveGroup: "Aus der Gruppe nehmen",
    dissolve: "Gruppe auflösen",
    groupCount: "{count} Leuchten",
    groupOne: "1 Leuchte",
    groupEmpty: "leer",
    groupBrightness: "Helligkeit der Gruppe",
    groupColour: "Allen diese Farbe geben",
    groupLook: "Farbe der Gruppe",
    noGradient: "Ohne",
    gradient: "Farbverlauf",
    gradientColours: "Farben im Verlauf",
    gradientReverse: "Umkehren",
    gradientNote: "Der Verlauf bestimmt die Farben. Mit „Ohne“ leuchtet jede Leuchte wieder in ihrer eigenen Farbe.",
    gradientFew: "Ein Verlauf braucht mindestens 2 Farben.",
    gradientSets: "Die Farbe kommt vom Farbverlauf der Gruppe.",
    unfold: "{name} aufklappen",
    fold: "{name} zuklappen",
    // Over the model.
    place: {
      spot: "Klick, wo der Strahler sitzen soll",
      bulb: "Klick, wo die Glühbirne sitzen soll",
      panel: "Klick, wo die Leuchtfläche sitzen soll",
      strip: "Klick auf die Kante für den LED-Streifen",
    },
    onlyHere: "Nur an dieser Stelle",
    onlyHereTip: "Das Teil gibt es mehrmals. Mit Häkchen kommt die Leuchte nur an die Stelle, die du anklickst.",
    aim: "Zieh den Ring dorthin, wohin das Licht zeigen soll",
    escape: "Esc",
    // The status bar.
    fixed: "Diese Leuchte gibt es mehrmals. Ihr Ziel folgt deshalb dem angeklickten Teil nicht, wenn du es verschiebst.",
    skipped: "{count} Leuchten kommen aus einer anderen Datei und behalten ihre Farbe.",
    skippedOne: "1 Leuchte kommt aus einer anderen Datei und behält ihre Farbe.",
    removed: "„{name}“ ist entfernt.",
    failed: "Das hat bei den Leuchten nicht geklappt",
    failedText: "Es wurde nichts geändert. Du kannst es noch einmal versuchen.",
    // The browser tree.
    nodeLabel: "Leuchten, {count}",
    turnOn: "{name} einschalten",
    turnOff: "{name} ausschalten",
    renameAction: "{name} umbenennen",
    deleteAction: "{name} entfernen",
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    lights: typeof texts;
  }
}

export default texts;
