// German texts of the command "Importieren" (steps.import.*): the dialog with the file, the target, the unit and size on the left and the content, the layout and
// the list of what the reading found on the right. English has to match this shape exactly (en/import.ts is typed against it).

const importTexts = {
  title: "Importieren",
  menu: "Importieren…",
  openTitle: "Importieren: Datei wählen",
  filterName: "STEP, IGES, 3MF, STL, OBJ",
  // The file.
  fileHeading: "Datei",
  otherFile: "Andere Datei…",
  format: "Format",
  detected: "erkannt am Inhalt",
  notRecognised: "nicht erkannt",
  fileSizeDetail: "{size} · {format}",
  triangles: "{count} Dreiecke",
  kindNames: { step: "eine STEP-Datei", iges: "eine IGES-Datei", "3mf": "ein 3MF-Paket", stl: "eine STL-Datei", obj: "eine OBJ-Datei" },
  extensionMismatch: "Die Endung „.{extension}“ passt nicht: Die Datei ist {kind}. Gelesen wird, was in ihr steht.",
  reading: "Die Datei wird gelesen…",
  // The target.
  targetHeading: "Ziel",
  targetInsert: "In das aktuelle Dokument einfügen",
  targetInsertHint: "Als weiterer Schritt der Zeitleiste, hinter dem letzten",
  targetNew: "Als neues Dokument",
  targetNewHint: "Ersetzt das offene Dokument; ungespeicherte Änderungen werden vorher gefragt",
  // The unit and the size.
  unitHeading: "Einheit und Größe",
  unitInFile: "In der Datei",
  unitInApp: "In {product}",
  unitFromFile: "aus der Datei gelesen",
  unitUnknownToUs: "unbekannte Einheit, die Maße sind schon umgerechnet",
  unitMillimetres: "Millimeter",
  factorOne: "Faktor 1",
  factorTimes: "mal {factor}",
  unitLabel: "Einheit",
  unitChoice: "Einheit der Datei",
  unitButtons: { mm: "mm", cm: "cm", m: "m", in: "Zoll" },
  units: { mm: "Millimeter", cm: "Zentimeter", m: "Meter", in: "Zoll" },
  unitShort: { micron: "Mikrometer", mm: "Millimeter", cm: "Zentimeter", m: "Meter", in: "Zoll", ft: "Fuß" },
  size: "Größe",
  sizeInFile: "in der Datei: {size} {unit}",
  unitGuessNote: "Die Datei nennt keine Einheit. Angenommen: {unit}, weil die Größe dann üblich ist.",
  unitChosenNote: "Die Datei nennt keine Einheit. Gewählt: {unit}.",
  unitAssumedNote: "Die Datei nennt keine Einheit. Die Zahlen gelten als Millimeter.",
  sizeBigNote: "Das ist ungewöhnlich groß für ein Bauteil. Prüfe die Einheit.",
  sizeSmallNote: "Das ist ungewöhnlich klein für ein Bauteil. Prüfe die Einheit.",
  noUnit: "Ohne lesbare Datei gibt es keine Einheit.",
  // The content.
  contentHeading: "Inhalt der Datei",
  countBodiesOne: "1 Körper",
  countBodies: "{count} Körper",
  countMeshBodiesOne: "1 Netzkörper",
  countMeshBodies: "{count} Netzkörper",
  meshTag: "Netzkörper",
  noColour: "ohne Farbe",
  faultyTip: "Die Prüfung findet Fehler in diesem Körper, so wie er in der Datei steht",
  openTip: "Das Netz ist nicht geschlossen",
  layoutLabel: "Aufbau",
  layout: { keep: "Komponenten behalten", one: "Eine Komponente", flat: "Einzelne Körper" },
  layoutNothingToKeep: "Die Datei enthält keine Baugruppen.",
  layoutTooDeep: "Hier ist kein Platz für eine weitere Ebene: Komponenten lassen sich höchstens {max} Ebenen tief schachteln.",
  layoutFlatNote: "Alle Körper kommen einzeln in „{target}“, an ihrem Platz.",
  layoutOneNote: "Alle Körper kommen in eine neue Komponente mit dem Namen der Datei, in „{target}“.",
  layoutKeepNote: "Neue Komponenten: {count}, mit den Namen und der Gliederung der Datei, in „{target}“.",
  layoutWholeNote: "Die oberste Baugruppe der Datei wird das neue Dokument selbst. Komponenten darin: {count}.",
  repeatedTag: "weitere Stelle",
  contentMore: "Und {count} weitere Zeilen. Importiert wird alles.",
  noteMesh: "Netzkörper. Die Datei enthält Dreiecke, keine exakten Flächen. Du kannst sie ansehen, messen, schneiden und drucken, aber nicht bearbeiten.",
  noteCad: "Ein Schritt ohne Vorgeschichte. {product} merkt sich die Form, nicht ihre Entstehung; darauf baust du weiter.",
  // What the reading found.
  reportHeading: "Beim Lesen gefunden",
  reportCountOne: "1 Hinweis",
  reportCount: "{count} Hinweise",
  reportCountNone: "keine Hinweise",
  reportNothingChanged: "Nichts wurde repariert oder verändert. Die Hinweise sagen nur, was in der Datei so steht.",
  reportJoined: "Verändert wurde nur, was oben als zusammengefügt steht. Sonst wurde nichts repariert.",
  report: {
    unitMissing: "Die Datei nennt keine Einheit. Verwendet wird {unit}; der Körper misst dann {size} mm.",
    unitChosen: "Die Datei nennt keine Einheit. Gewählt wurde {unit}; der Körper misst dann {size} mm.",
    unitAssumed: "Die Datei nennt keine Einheit. Ihre Zahlen werden als Millimeter gelesen.",
    sizeBig: "Der Körper ist länger als ein Meter.",
    sizeSmall: "Der Körper ist in jeder Richtung kürzer als 2 mm.",
    fromShell: "Aus einer geschlossenen Schale ohne Körper gebildet: {names}. Die Flächen sind dieselben.",
    closed: "Das Netz ist geschlossen: Jede Kante gehört zu genau zwei Dreiecken.",
    colours: "{count} von {total} Körpern tragen in der Datei eine Farbe; sie wurde übernommen.",
  },
  // The foot of the dialog and the buttons.
  footCad: "Die Körper kommen als ein Schritt in die Zeitleiste.",
  footMesh: "Das Netz kommt als ein Schritt in die Zeitleiste.",
  foot3mf: "Jedes Objekt kommt als eigener Schritt, zusammen in einer Gruppe.",
  run: "Importieren",
  // A project file (.hcube) that is inserted into the open document.
  project: {
    kind: "{product}-Projekt",
    targetHint: "Als neue Komponente, mit allen Skizzen, Schritten und Parametern",
    openInstead: "Soll das Projekt selbst geöffnet werden, nimm „Öffnen“ im Menü Datei.",
    placeHeading: "Neue Komponente",
    countParameters: "Parameter: {count}",
    countSteps: "Schritte: {count}",
    note: "Eine eigenständige Kopie, die parametrisch bleibt. Mit der Datei ist sie nicht verbunden: Spätere Änderungen dort kommen hier nicht an. Sie steht an derselben Stelle zum Ursprung wie in der Datei.",
    noBodies: "Die Datei enthält keine Körper.",
    renamed: "Parameternamen, die es hier schon gibt, bekommen einen neuen Namen: {names}. Die Formeln folgen.",
    renamedPair: "{from} wird {to}",
    renamedMore: "{names} und {count} weitere",
    rolledBack: "Die Datei ist zurückgerollt. Die Schritte hinter ihrer Marke kommen unterdrückt mit: {count}.",
    analyses: "Analysen gehören zu ihrem Dokument und kommen nicht mit: {count}.",
    setsLeftOut: "Die Auswahlsätze der Datei kommen nicht mit, weil das Dokument sonst zu viele hätte.",
    clean: "Alles aus der Datei kommt unverändert mit.",
    foot: "Alles kommt als eine Änderung in das Dokument: Einmal „Rückgängig“ nimmt es wieder heraus.",
  },
  // A failure.
  errorHeading: "Fehler",
  tooMuch: "Zusammen mit den Netzdateien des Dokuments wäre die Projektdatei zu groß ({bytes} bei höchstens {allowed}). Es wurde nichts übernommen.",
  // The drop target.
  dropHint: "Datei loslassen, um sie zu importieren",
} as const;

export default importTexts;

declare module "../types.ts" {
  interface StepMessages {
    import: typeof importTexts;
  }
}
