// German texts of the dialog "Physisches Material" and of the mass shown in the checking tools (steps.material.*). English has to match this shape exactly
// (en/material.ts is typed against it). The tool changes no geometry: it names the stuff a body is made of, and the mass follows from volume times density.

const material = {
  title: "Physisches Material",
  toolTip: "Legt fest, aus welchem Werkstoff ein Körper besteht, und rechnet daraus seine Masse",
  ariaLabel: "Physisches Material zuweisen",
  close: "Schließen",
  field: {
    bodies: "Körper",
    list: "Liste",
    search: "Suche",
    material: "Material",
    density: "Dichte",
    mass: "Masse",
  },
  list: {
    ariaLabel: "Liste der Materialien",
    document: "Im Dokument",
    library: "Bibliothek",
  },
  searchAria: "Material suchen",
  searchPlaceholder: "Name eingeben",
  pick: {
    empty: "Nichts gewählt",
    clear: "Leeren",
  },
  none: "Kein Material",
  chosen: "Material wählen",
  noDocumentMaterials: "Das Dokument hat noch kein Material. Wähle „Bibliothek“.",
  noMatches: "Kein Material gefunden.",
  densityNone: "–",
  massTip: "Masse eines vollen Körpers: Volumen mal Dichte",
  // The sentences under the fields.
  hint: "Masse eines vollen Körpers. Ein gedrucktes Teil mit Füllung wiegt weniger.",
  hintNothing: "Wähle Körper oder Komponenten in der Ansicht oder im Baum.",
  hintMixed: "Die gewählten Körper haben verschiedene Materialien. Ein neues Material gilt für alle.",
  hintNoVolume: "Für diese Auswahl gibt es keine Masse: Mindestens ein Körper hat noch kein berechnetes Volumen.",
  failedTarget: "Das gibt es nicht mehr: {name}. Wähle neu.",
  failedMaterial: "Dieses Material gibt es nicht mehr. Wähle neu.",
  // The mass lines of the checking tools.
  mass: {
    row: "Masse",
    noMaterial: "Kein Material zugewiesen",
    someWithout: "{count} Körper ohne Material",
  },
  // The unit of masses in the document (the chip beside the unit of lengths).
  unit: {
    label: "Masseneinheit",
    select: "Masseneinheit: {unit}",
    list: "Masseneinheiten",
    chip: "Masseneinheit des Dokuments: {unit}",
    g: "Gramm",
    kg: "Kilogramm",
    lb: "Pfund",
    shortG: "g",
    shortKg: "kg",
    shortLb: "lb",
  },
} as const;

export default material;

declare module "../types.ts" {
  interface StepMessages {
    material: typeof material;
  }
}
