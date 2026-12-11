// English texts of the bill of materials ("Stückliste", steps.bom.*), typed against de/bom.ts.
import type { StepTexts } from "../types.ts";

const bom: StepTexts<"bom"> = {
  title: "Bill of materials",
  toolTip: "Lists every body with its material, volume and mass and adds up the mass",
  close: "Close",
  export: "Export…",
  exportTip: "Opens the export with the bill of materials as a CSV file",
  exportNoWindow: "The export is not available here.",
  tableLabel: "Bill of materials of the document",
  colNr: "No.",
  colComponent: "Component",
  colBody: "Body",
  colQuantity: "Quantity",
  colQuantityShort: "Qty.",
  colMaterial: "Material",
  colDensity: "Density",
  colVolume: "Volume",
  colMass: "Mass",
  colHidden: "Hidden",
  sortBy: "Sort by “{column}”",
  sum: "Total",
  hiddenTag: "hidden",
  hiddenYes: "yes",
  noMaterial: "no material",
  rowActionTip: "Double-click picks the body in the view and in the tree",
  noteFullBody: "Mass = volume × density of a solid body. Voids and the infill of a print are not taken into account.",
  missingOne: "{count} body has no material. Without a material there is no mass, so the sum stays empty.",
  missingMany: "{count} bodies have no material. Without a material there is no mass, so the sum stays empty.",
  missingVolumeOne: "{count} body has no volume (an open mesh, for example). So the sum stays empty.",
  missingVolumeMany: "{count} bodies have no volume (an open mesh, for example). So the sum stays empty.",
  // The note in the sum row (the dialog and the CSV file) where the sum is left empty.
  sumWithoutMaterialOne: "{count} body without material",
  sumWithoutMaterialMany: "{count} bodies without material",
  sumWithoutVolumeOne: "{count} body without volume",
  sumWithoutVolumeMany: "{count} bodies without volume",
  noVolume: "no volume",
  empty: "No bodies in the document",
  emptyHint: "The list fills as soon as a body exists.",
  commandRunning: "A function is open. Confirm or cancel it first.",
};

export default bom;
