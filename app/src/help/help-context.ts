// Which manual section belongs to what the user is doing right now. Pure: the main window hands over plain facts (which window is open, which command
// runs, which sketch tool is on) and gets a help topic back; manual-anchors.ts turns the topic into a section id. The panel asks once, when it opens
// or when the user asks again (the book, F1), and never follows the context by itself: someone reading must not be thrown to another page.
import { manualAnchor, type HelpTopic } from "./manual-anchors.ts";

/** What the main window knows of the moment. */
export interface HelpContext {
  /** The settings dialog is open. */
  settings: boolean;
  /** The parameter window is open. */
  parameters: boolean;
  /** The import dialog is open. */
  importing: boolean;
  /** The export dialog is open. */
  exporting: boolean;
  /** The window "Video ausgeben" is open. */
  video?: boolean;
  /** The kind of the function command that is running ("extrude", "fillet" ...), or null. */
  command: string | null;
  /** A sketch is open. */
  sketch: boolean;
  /** The id of the sketch tool that is on ("line", "rectangle" ...), or null. */
  sketchTool: string | null;
  /** The exploded view is open. */
  exploded: boolean;
  /** The animation workspace is open. */
  animating?: boolean;
  /** The render workspace is open. */
  rendering?: boolean;
  /** The drawing workspace is open. */
  technicalDrawing?: boolean;
  /** A window about a part from a file is open, or such a part (or something of it) is chosen. */
  linkedPart?: boolean;
}

/** The function commands that have a section of their own. Every other command is explained at the overview of the group. */
const COMMAND_TOPIC: Readonly<Record<string, HelpTopic>> = {
  extrude: "extrude",
  revolve: "revolve",
  hole: "hole",
  pressPull: "pressPull",
  fillet: "fillet",
  chamfer: "chamfer",
  shell: "shell",
  measure: "measure",
  meshImport: "meshImport",
  newComponent: "components",
  joint: "joints",
  pattern: "pattern",
  mirror: "mirror",
};

/** The sketch tools that have a section of their own. Every other sketch tool is explained with the general drawing steps; a sketch without a tool on shows the overview of its tools. */
const SKETCH_TOOL_TOPIC: Readonly<Record<string, HelpTopic>> = {
  line: "line",
  rectangle: "rectangle",
  circle: "circle",
  dimension: "dimension",
  trim: "sketchTrim",
  fillet: "sketchFillet",
  offset: "sketchOffset",
  arc3p: "sketchArcs",
  arcCenter: "sketchArcs",
  arcTangent: "sketchArcs",
  mirror: "sketchMirror",
  patternRect: "sketchPattern",
};

/** The topic of a tool of the toolbar: the body tab's tool or the sketch tab's tool (the same id can mean two tools: the fillet). */
export function topicOfTool(tab: "body" | "sketch", id: string): HelpTopic | null {
  const table = tab === "sketch" ? SKETCH_TOOL_TOPIC : COMMAND_TOPIC;
  const topic = Object.hasOwn(table, id) ? table[id] : undefined;
  if (topic !== undefined) return topic;
  if (tab === "body" && id === "sketch") return "sketch";
  if (tab === "body" && id === "analysis") return "analysis";
  return null;
}

/** The topic for the moment: a window that is open first, then a running command, then the sketch tool, then the sketch, then the main window. */
export function helpTopicFor(context: HelpContext): HelpTopic {
  if (context.settings) return "settings";
  if (context.parameters) return "parameters";
  if (context.importing) return "import";
  if (context.exporting) return "export";
  if (context.video === true) return "animationVideo";
  if (context.command !== null) return Object.hasOwn(COMMAND_TOPIC, context.command) ? COMMAND_TOPIC[context.command]! : "bodyFunctions";
  if (context.sketch) {
    if (context.sketchTool !== null && Object.hasOwn(SKETCH_TOOL_TOPIC, context.sketchTool)) return SKETCH_TOOL_TOPIC[context.sketchTool]!;
    return context.sketchTool !== null ? "drawing" : "sketchTools";
  }
  if (context.animating === true) return "animation";
  if (context.rendering === true) return "rendering";
  if (context.technicalDrawing === true) return "technicalDrawing";
  if (context.exploded) return "explode";
  return context.linkedPart === true ? "linkedParts" : "mainWindow";
}

/** The section id of the manual for the moment. */
export function helpAnchorFor(context: HelpContext): string {
  return manualAnchor(helpTopicFor(context));
}
