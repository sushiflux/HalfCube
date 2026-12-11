// English texts of the dialog "Physical material" and of the mass shown in the checking tools (steps.material.*), typed against de/material.ts.
import type { StepTexts } from "../types.ts";

const material: StepTexts<"material"> = {
  title: "Physical material",
  toolTip: "Sets what a body is made of and works out its mass from that",
  ariaLabel: "Assign a physical material",
  close: "Close",
  field: {
    bodies: "Bodies",
    list: "List",
    search: "Search",
    material: "Material",
    density: "Density",
    mass: "Mass",
  },
  list: {
    ariaLabel: "List of materials",
    document: "In the document",
    library: "Library",
  },
  searchAria: "Search materials",
  searchPlaceholder: "Type a name",
  pick: {
    empty: "Nothing chosen",
    clear: "Clear",
  },
  none: "No material",
  chosen: "Choose a material",
  noDocumentMaterials: "The document has no material yet. Choose \"Library\".",
  noMatches: "No material found.",
  densityNone: "–",
  massTip: "Mass of a solid body: volume times density",
  hint: "Mass of a solid body. A printed part with infill weighs less.",
  hintNothing: "Choose bodies or components in the view or in the tree.",
  hintMixed: "The chosen bodies are made of different materials. A new material applies to all of them.",
  hintNoVolume: "There is no mass for this choice: at least one body has no computed volume yet.",
  failedTarget: "This is no longer there: {name}. Choose again.",
  failedMaterial: "This material is no longer there. Choose again.",
  mass: {
    row: "Mass",
    noMaterial: "No material assigned",
    someWithout: "{count} bodies without material",
  },
  unit: {
    label: "Mass unit",
    select: "Mass unit: {unit}",
    list: "Mass units",
    chip: "Mass unit of the document: {unit}",
    g: "Gram",
    kg: "Kilogram",
    lb: "Pound",
    shortG: "g",
    shortKg: "kg",
    shortLb: "lb",
  },
};

export default material;
