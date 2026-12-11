// German texts of the dialog "Darstellung" (steps.appearance.*): colour, metalness and roughness of bodies, components or single faces, the picture of an
// appearance (also used by the management dialog) and the dot in the browser tree. English has to match this shape exactly (en/appearance.ts is typed against it).

const appearance = {
  title: "Darstellung",
  ariaLabel: "Dialog Darstellung",
  close: "Darstellung schließen",
  toolTip: "Farbe, Metallanteil und Rauheit von Körpern, Komponenten oder einzelnen Flächen festlegen",
  field: { target: "Körper", targetFaces: "Flächen", search: "Suche" },
  pick: { empty: "Nichts gewählt" },
  facesOne: "1 Fläche · {name}",
  facesMany: "{count} Flächen · {name}",
  list: { rows: "Darstellungen" },
  previewHead: "Vorschau",
  previewFrom: { nothing: "Wähle eine Darstellung aus der Liste", document: "Im Dokument", own: "Im Dokument · eigene", library: "Bibliothek · wird beim Zuweisen kopiert", none: "Keine eigene Darstellung" },
  searchPlaceholder: "Darstellung suchen",
  searchAria: "Darstellung suchen",
  none: "Keine eigene Darstellung",
  noneNoteBody: "Der Körper wird mit der Darstellung seines Materials gezeichnet, sonst in der Farbe des Themas.",
  noneNoteFaces: "Die Fläche folgt wieder dem Körper.",
  emptyDocument: "Das Dokument hat noch keine Darstellung.",
  emptyMatches: "Keine Treffer.",
  emptyAll: "Nichts gefunden für „{query}“. Prüfe die Schreibweise oder suche nach dem Werkstoff.",
  preview: {
    empty: "Nichts gewählt",
    none: "Vorschau ohne Darstellung",
    of: "Vorschau von {name}",
    onLight: "{name} auf hellem Grund",
    onDark: "{name} auf dunklem Grund",
    light: "Hell",
    dark: "Dunkel",
  },
  value: { color: "Grundfarbe", metalness: "Metallisch", roughness: "Rauheit" },
  hintNothing: "Erst einen Körper oder Flächen wählen.",
  hintMixed: "Die Körper haben verschiedene Darstellungen.",
  hintFaces: "Nur die gewählten Flächen bekommen sie.",
  failedTarget: "Das gibt es nicht mehr: {name}. Wähle neu.",
  failedAppearance: "Diese Darstellung gibt es nicht mehr. Wähle neu.",
  menu: { material: "Physisches Material…", appearance: "Darstellung…" },
  dot: {
    label: "Darstellung: {name}",
    unnamed: "Darstellung",
    fromMaterial: "von der Darstellung des Materials",
    theme: "Farbe des Themas",
    facesOne: "1 Fläche mit eigener Darstellung",
    facesMany: "{count} Flächen mit eigener Darstellung",
    material: "Material: {name}",
    density: "Dichte {value}",
    transparency: "Durchsichtigkeit {value} %",
  },
};

declare module "../types.ts" {
  interface StepMessages {
    appearance: typeof appearance;
  }
}

export default appearance;
