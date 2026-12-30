// What the book and F1 open: the manual section for what the reader is doing (help/help-context.ts), and the section of a tool's card.
import { describe, expect, it } from "vitest";
import { helpAnchorFor, helpTopicFor, topicOfTool, type HelpContext } from "../../../app/src/help/help-context.ts";
import { manualAnchor } from "../../../app/src/help/manual-anchors.ts";
import { TOOL_HELP_IDS, toolHelpTopic } from "../../../app/src/help/tool-help.ts";

const idle: HelpContext = { settings: false, parameters: false, importing: false, exporting: false, command: null, sketch: false, sketchTool: null, exploded: false };
const at = (over: Partial<HelpContext>): HelpContext => ({ ...idle, ...over });

describe("the section for the moment", () => {
  it("the main window without anything going on", () => {
    expect(helpTopicFor(idle)).toBe("mainWindow");
    expect(helpTopicFor(at({ exploded: true }))).toBe("explode");
    expect(helpTopicFor(at({ animating: true }))).toBe("animation");
    expect(helpAnchorFor(at({ animating: true, video: true }))).toBe(manualAnchor("animationVideo"));
    expect(helpAnchorFor(idle)).toBe(manualAnchor("mainWindow"));
  });

  it("a part from a file that is chosen or has its window open, after the workspaces and their own views", () => {
    expect(helpTopicFor(at({ linkedPart: true }))).toBe("linkedParts");
    expect(helpTopicFor(at({ linkedPart: true, command: "extrude" }))).toBe("extrude");
    expect(helpTopicFor(at({ linkedPart: true, animating: true }))).toBe("animation");
    expect(helpTopicFor(at({ linkedPart: true, exploded: true }))).toBe("explode");
  });

  it("a sketch: its tool's section, the general drawing section for a tool without one, the tool overview without a tool", () => {
    expect(helpTopicFor(at({ sketch: true, sketchTool: "line" }))).toBe("line");
    expect(helpTopicFor(at({ sketch: true, sketchTool: "trim" }))).toBe("sketchTrim");
    expect(helpTopicFor(at({ sketch: true, sketchTool: "fillet" }))).toBe("sketchFillet");
    expect(helpTopicFor(at({ sketch: true, sketchTool: "slot" }))).toBe("drawing");
    expect(helpTopicFor(at({ sketch: true }))).toBe("sketchTools");
  });

  it("a running command: its own section, the overview of the functions for one without", () => {
    expect(helpTopicFor(at({ command: "extrude" }))).toBe("extrude");
    expect(helpTopicFor(at({ command: "fillet" }))).toBe("fillet");
    expect(helpTopicFor(at({ command: "somethingNew" }))).toBe("bodyFunctions");
    // Names of the object prototype are no commands.
    expect(helpTopicFor(at({ command: "constructor" }))).toBe("bodyFunctions");
    expect(helpTopicFor(at({ command: "toString", sketch: true, sketchTool: "toString" }))).toBe("bodyFunctions");
  });

  it("a window that is open comes before everything else, in a fixed order", () => {
    const all = at({ settings: true, parameters: true, importing: true, exporting: true, command: "extrude", sketch: true, sketchTool: "line" });
    expect(helpTopicFor(all)).toBe("settings");
    expect(helpTopicFor({ ...all, settings: false })).toBe("parameters");
    expect(helpTopicFor({ ...all, settings: false, parameters: false })).toBe("import");
    expect(helpTopicFor({ ...all, settings: false, parameters: false, importing: false })).toBe("export");
    expect(helpTopicFor({ ...all, settings: false, parameters: false, importing: false, exporting: false })).toBe("extrude");
    expect(helpTopicFor({ ...all, settings: false, parameters: false, importing: false, exporting: false, command: null })).toBe("line");
  });

  it("opens the drawing chapter in the drawing workspace", () => {
    expect(helpTopicFor(at({ technicalDrawing: true }))).toBe("technicalDrawing");
    expect(helpTopicFor(at({ technicalDrawing: true, settings: true }))).toBe("settings");
  });

  it("the answer is always an id the manual has", () => {
    for (const context of [idle, at({ settings: true }), at({ sketch: true, sketchTool: "circle" }), at({ command: "hole" })]) expect(helpAnchorFor(context)).toMatch(/^s-\d+(-\d+)*$/);
  });
});

describe("the section of a tool's card", () => {
  it("every tool that has a card has a section", () => {
    for (const tab of ["body", "sketch"] as const) for (const id of TOOL_HELP_IDS[tab]) expect({ tab, id, topic: toolHelpTopic(tab, id) !== null }).toEqual({ tab, id, topic: true });
  });

  it("the same id is two tools in the two tabs", () => {
    expect(topicOfTool("body", "fillet")).toBe("fillet");
    expect(topicOfTool("sketch", "fillet")).toBe("sketchFillet");
    expect(topicOfTool("sketch", "extrude")).toBeNull();
    expect(topicOfTool("body", "constructor")).toBeNull();
  });
});
