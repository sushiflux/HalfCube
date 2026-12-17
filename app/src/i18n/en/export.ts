// English texts of the command "Export" (steps.export.*), typed against de/export.ts.
import type { StepTexts } from "../types.ts";

const exportTexts: StepTexts<"export"> = {
  title: "Export",
  menu: "Export…",
  saveDialogTitle: "Export: choose where to save",
  formatHeading: "Format",
  formats: {
    "3mf": {
      name: "3MF",
      description: "A triangle mesh with names, colours and components, for 3D printing.",
      fileKind: "3D-print",
      filterName: "3MF files",
    },
    stl: {
      name: "STL",
      description: "A triangle mesh without colours; every slicer reads it.",
      fileKind: "mesh",
      filterName: "STL files",
    },
    obj: {
      name: "OBJ",
      description: "A triangle mesh with one object per body, for graphics programs.",
      fileKind: "mesh",
      filterName: "OBJ files",
    },
    step: {
      name: "STEP",
      description: "Exact bodies with names, colours and components, for other CAD programs.",
      fileKind: "CAD",
      filterName: "STEP files",
    },
    iges: {
      name: "IGES",
      description: "Exact faces for older CAD programs.",
      fileKind: "CAD",
      filterName: "IGES files",
    },
    dxf: {
      name: "DXF (sketch)",
      description: "The curves of one sketch, for laser and milling programs.",
      fileKind: "sketch",
      filterName: "DXF files",
    },
    "bom-csv": {
      name: "Bill of materials (CSV)",
      description: "A table with material and mass; opens in Excel and the like.",
      fileKind: "BOM",
      filterName: "CSV files",
    },
  },
  bodiesHeading: "Bodies and components",
  all: "All",
  none: "None",
  hidden: "hidden",
  componentCount: "{selected} of {total}",
  componentLabel: "Component {name}",
  bodyLabel: "Body {name}",
  selected: "{selected} of {total} bodies chosen",
  noneSelected: "Choose at least one body, otherwise there is nothing to export.",
  noBodies: "There are no bodies to export yet.",
  sketchHeading: "Sketch",
  noSketches: "There is no solved sketch to export yet.",
  optionsHeading: "Options for {format}",
  csv: {
    separator: "Separator",
    separatorAria: "Column separator",
    semicolon: "Semicolon ;",
    comma: "Comma ,",
    tab: "Tab",
    bom: "UTF-8 with byte order mark, so Excel recognises umlauts",
  },
  mesh: {
    quality: "Mesh quality",
    qualityAria: "How finely curved faces are cut into triangles",
    coarse: "Coarse",
    normal: "Normal",
    fine: "Fine",
    coarseHint: "Deviation at most 0.1 mm and 20°: small file, visible facets.",
    normalHint: "Deviation at most 0.02 mm and 10°: enough for 3D printing.",
    fineHint: "Deviation at most 0.005 mm and 5°: large file, smooth curves.",
    unit: "Unit: millimetres",
  },
  cad: {
    note: "Unit: millimetres. Names, colours and components of the bodies are written too; mesh bodies have no exact faces and are left out.",
    noteIges: "Unit: millimetres. Names and colours of the bodies are written too; mesh bodies have no exact faces and are left out.",
  },
  dxf: {
    note: "Unit: millimetres. Lines, circles and arcs exact, other curves as polylines (deviation at most 0.01 mm). Construction geometry is on the layer CONSTRUCTION.",
  },
  suggestedName: "Suggested file name:",
  run: "Export…",
  waiting: "The system’s save dialog is open. Choose where to put the file there.",
  saved: "Saved: {name}",
  savedSkipped: "Saved: {name}. {count} mesh bodies left out (no exact faces).",
  savedSkippedOne: "Saved: {name}. {count} mesh body left out (no exact faces).",
  error: {
    fileLabel: "File",
    systemLabel: "System message",
    messageLabel: "Message",
    engineLabel: "Engine",
    e001: {
      headline: "{name} could not be exported: No disk space",
      text: "The target drive has not enough free space. Nothing was written. Free some space or choose another drive when you export.",
    },
    e002: {
      headline: "{name} could not be exported: No permission to write",
      text: "You may not write at this place (the file, the folder or the drive is read-only). Nothing was written. Choose another place when you export.",
    },
    e003: {
      headline: "{name} could not be exported: File name or path not valid",
      text: "The file name or the path is not valid or too long, or the folder does not exist any more. Nothing was written. Choose another name or place when you export.",
    },
    e004: {
      headline: "{name} could not be exported: File in use",
      text: "Another program has opened or locked the file, also after several tries. Close the other program and export again.",
    },
    e005: {
      headline: "{name} could not be exported",
      text: "The system refused to write the file. Try again or choose another place.",
    },
    e006: {
      headline: "The export could not be prepared",
      text: "The file could not be created or handed over. Nothing was written. Try again; if that does not help, restart {product} and report the error.",
      tooLarge: "The file would be larger than allowed: {size}, at most {max}.",
    },
    e007: {
      headline: "The file could not be created",
      no_engine: "The engine is not running right now, so no geometry file can be made. Nothing was written. Wait until it is ready again and try again.",
      only_meshes: "The chosen bodies are all mesh bodies. STEP and IGES need exact faces, which a mesh does not have. Nothing was written. Choose 3MF, STL or OBJ, or add an exact body.",
      model_changed: "The model changed while the file was being made. Nothing was written, so the file does not show an older state. Try again.",
      sketch_failed: "The sketch is not solved in the model right now, or it is gone. Nothing was written. Fix the sketch's error in the timeline and try again.",
      other: "The engine could not write the file. Nothing was written. Try again; if that does not help, copy the details and report the error.",
    },
  },
};

export default exportTexts;
