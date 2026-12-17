// German texts of the bill of materials ("Stückliste", steps.bom.*): the toolbar entry, the dialog and the column heads of the CSV file.
// English has to match this shape exactly (en/bom.ts is typed against it).

const bom = {
  title: "Stückliste",
  toolTip: "Listet alle Körper mit Material, Volumen und Masse und summiert die Masse",
  close: "Schließen",
  export: "Exportieren…",
  exportTip: "Öffnet den Export mit der Stückliste als CSV-Datei",
  exportNoWindow: "Der Export ist hier nicht verfügbar.",
  tableLabel: "Stückliste des Dokuments",
  // The heads of the columns (also the first line of the CSV file); the unit of a column is added by the program.
  colNr: "Nr.",
  colComponent: "Komponente",
  colBody: "Körper",
  colQuantity: "Anzahl",
  colQuantityShort: "Anz.",
  colMaterial: "Material",
  colDensity: "Dichte",
  colVolume: "Volumen",
  colMass: "Masse",
  colHidden: "Ausgeblendet",
  colPath: "Pfad",
  sortBy: "Nach „{column}“ sortieren",
  sum: "Summe",
  // In the head row of a component that holds others: the sum over its own bodies and those of the components in it.
  sumNested: "Summe gesamt",
  hiddenTag: "ausgeblendet",
  hiddenYes: "ja",
  noMaterial: "kein Material",
  rowActionTip: "Doppelklick wählt den Körper in der Ansicht und im Baum",
  // The note under the table.
  noteFullBody: "Masse = Volumen × Dichte eines vollen Körpers. Hohlräume und der Füllgrad beim Druck sind nicht berücksichtigt.",
  missingOne: "{count} Körper hat kein Material. Ohne Material gibt es keine Masse, deshalb bleibt die Summe leer.",
  missingMany: "{count} Körper haben kein Material. Ohne Material gibt es keine Masse, deshalb bleibt die Summe leer.",
  missingVolumeOne: "{count} Körper hat kein Volumen (zum Beispiel ein offenes Netz). Deshalb bleibt die Summe leer.",
  missingVolumeMany: "{count} Körper haben kein Volumen (zum Beispiel ein offenes Netz). Deshalb bleibt die Summe leer.",
  // The note in the sum row (the dialog and the CSV file) where the sum is left empty.
  sumWithoutMaterialOne: "{count} Körper ohne Material",
  sumWithoutMaterialMany: "{count} Körper ohne Material",
  sumWithoutVolumeOne: "{count} Körper ohne Volumen",
  sumWithoutVolumeMany: "{count} Körper ohne Volumen",
  noVolume: "kein Volumen",
  empty: "Keine Körper im Dokument",
  emptyHint: "Die Stückliste füllt sich, sobald ein Körper besteht.",
  commandRunning: "Eine Funktion ist offen. Bestätige oder verwirf sie zuerst.",
} as const;

export default bom;

declare module "../types.ts" {
  interface StepMessages {
    bom: typeof bom;
  }
}
