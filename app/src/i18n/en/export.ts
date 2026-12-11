// English texts of the command "Export" (steps.export.*), typed against de/export.ts.
import type { StepTexts } from "../types.ts";

const exportTexts: StepTexts<"export"> = {
  title: "Export",
  menu: "Export…",
  saveDialogTitle: "Export: choose where to save",
  formatHeading: "Format",
  formats: {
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
  optionsHeading: "Options for {format}",
  csv: {
    separator: "Separator",
    separatorAria: "Column separator",
    semicolon: "Semicolon ;",
    comma: "Comma ,",
    tab: "Tab",
    bom: "UTF-8 with byte order mark, so Excel recognises umlauts",
  },
  suggestedName: "Suggested file name:",
  run: "Export…",
  waiting: "The system’s save dialog is open. Choose where to put the file there.",
  saved: "Saved: {name}",
  error: {
    fileLabel: "File",
    systemLabel: "System message",
    messageLabel: "Message",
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
  },
};

export default exportTexts;
