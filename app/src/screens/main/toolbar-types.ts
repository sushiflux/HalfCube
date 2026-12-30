// The shapes of the toolbar register: the tabs and their groups, where a tool sits (tab, group, rank), what a tool looks like once the
// window has told it its state, and the one helper that defines a tool. No module collection and no logic besides that, so the step
// descriptors (steps/registry.ts), the tool modules and the sketch tools can name a place without loading the register.
import type { AnimationToolWiring } from "./animation/tool-wiring.ts";
import type { DrawingToolWiring } from "./drawing/tool-wiring.ts";
import type { RenderToolWiring } from "./render/tool-wiring.ts";
import type { Translate } from "../../i18n/core.ts";
import type { MessageKey } from "../../i18n/types.ts";
import type { StepCommands } from "../../steps/use-step-commands.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";
import type { Workspace } from "./workspace-lock.ts";

/** "body" and "sketch" are the tabs of the design workspace, "animation", "render" and "drawing" the ones of the workspaces of that name. */
export type ToolbarTab = "body" | "sketch" | "animation" | "render" | "drawing";

/** The groups of the toolbar rows; a group belongs to one tab (see TAB_GROUPS) and is not shown while it holds no tool. */
export type ToolbarGroupId = "assembly" | "create" | "modify" | "construct" | "inspect" | "insert" | "dimension" | "constraints" | "templates" | "add" | "camera" | "look" | "sheet" | "measures" | "list" | "marks";

export interface ToolbarGroupDef {
  id: ToolbarGroupId;
  /** The text under the group's tools. */
  labelKey: MessageKey;
  /** Buttons of its own when they are not MAX_GROUP_BUTTONS. */
  most?: number;
}

/** The groups of each tab, in the order they stand in the row. */
export const TAB_GROUPS: Record<ToolbarTab, readonly ToolbarGroupDef[]> = {
  body: [
    { id: "assembly", labelKey: "steps.component.toolGroup" },
    { id: "create", labelKey: "main.toolbar.groupCreate" },
    { id: "modify", labelKey: "main.toolbar.groupModify" },
    { id: "construct", labelKey: "main.toolbar.groupConstruct" },
    { id: "inspect", labelKey: "main.toolbar.groupInspect" },
    { id: "insert", labelKey: "main.toolbar.groupInsert" },
  ],
  sketch: [
    { id: "create", labelKey: "sketch.toolbar.groupCreate" },
    { id: "modify", labelKey: "main.toolbar.groupModify" },
    { id: "dimension", labelKey: "sketch.toolbar.groupDimension" },
    { id: "constraints", labelKey: "sketch.toolbar.groupConstraints" },
  ],
  // A tool of the animation workspace names one of these (tab: "animation"); a group without a tool is not shown.
  animation: [
    { id: "templates", labelKey: "main.workspace.groupTemplates" },
    { id: "add", labelKey: "main.workspace.groupAdd" },
  ],
  render: [
    { id: "camera", labelKey: "main.render.groupCamera" },
    { id: "look", labelKey: "main.render.groupLook" },
  ],
  drawing: [
    { id: "sheet", labelKey: "main.drawingWorkspace.groupSheet", most: 5 },
    { id: "measures", labelKey: "main.drawingWorkspace.groupMeasures" },
    { id: "list", labelKey: "main.drawingWorkspace.groupList" },
    { id: "marks", labelKey: "main.drawingEdit.groupMarks" },
  ],
};

/** How many tools of a group stand as buttons of their own before the rest goes into the group's menu (the 64 px row holds this many). */
export const MAX_GROUP_BUTTONS = 4;
/** The same for a group of small icon buttons (the constraints): two rows of four. */
export const MAX_COMPACT_BUTTONS = 8;

/** Where a tool sits: the tab (the body tab when absent), the group, the rank in it, and whether it is one of the group's most used. */
export interface ToolbarSlot {
  readonly tab?: ToolbarTab;
  readonly group: ToolbarGroupId;
  /** The lower number stands first; ties by id. */
  readonly rank: number;
  /**
   * One of the most used tools of its group: a button of its own in the row. Without it the tool is an entry of the group's menu. A group
   * never shows more buttons than fit (MAX_GROUP_BUTTONS); the ones beyond that, by rank, go to the menu too.
   */
  readonly button?: boolean;
  /**
   * Whether the repeat key (Space) starts the tool again once it was the last one the user started in the part: true for a tool that starts a
   * command of its own (a feature, a new sketch), false for one that only opens a menu or a choice. Every tool says it, so none is
   * repeatable by accident.
   */
  readonly repeatable: boolean;
}

/** What the window tells a tool about the moment: the part of the tool's look that changes. */
export interface ToolState {
  /** Why the tool cannot be used now; absent: it can. The tool is then shown disabled with this as its tooltip. */
  unavailable?: string | undefined;
  /** The tool's command is running (the highlighted tool). Absent: the tool has no on/off state. */
  active?: boolean | undefined;
  /** A menu tool: its menu is open. */
  open?: boolean | undefined;
  /** A word under the symbol that says the present choice (the paper, the scale) in place of the tool's name; absent: the name. */
  label?: string | undefined;
  /** A symbol that says the present choice (the paper upright), in place of the tool's own. */
  glyph?: GlyphName | undefined;
  /**
   * The click (the rectangle of the button, for a tool that opens a menu under it). Absent: the click does nothing. A tool that asks for a window
   * of the program (a dialog) answers false when it was refused: it has said why in the status line itself (onToolRefused), and the repeat key
   * then has nothing to report.
   */
  run?: ((anchor: DOMRect) => boolean | void) | undefined;
}

/** A tool as the toolbar draws it: its place, its words and its state. */
export interface ToolView {
  id: string;
  testId: string;
  glyph: GlyphName;
  label: string;
  /** The tooltip while the tool can be used; the label when absent. */
  tip?: string | undefined;
  /** "menu": a button with a chevron that opens a menu under it; otherwise an ordinary tool. */
  variant: "tool" | "menu";
  /** A small icon button of a grid (the constraints) instead of the large button with a label. */
  compact: boolean;
  group: ToolbarGroupId;
  rank: number;
  button: boolean;
  /**
   * The family of the tool in its group's menu ("rectangle", "circle", "arc" ...): the menu draws a separator where the family changes
   * (menuSections). Absent: no family.
   */
  family?: string | undefined;
  /** The repeat key may start the tool again (see ToolbarSlot). */
  repeatable: boolean;
  /** The key that starts the tool now, from the key map (keys/), as the interface shows it ("E"); absent: the tool has no key. */
  key?: string | undefined;
  /** The tooltip without the key part (the key is drawn as a key cap in a menu); absent: the tool says nothing beyond its name. */
  plainTip?: string | undefined;
  state: ToolState;
}

/** One group of the row, ready to draw: its buttons, and the tools that did not fit or are not among the most used (the group's menu). */
export interface GroupLayout {
  id: ToolbarGroupId;
  labelKey: MessageKey;
  /** The tools shown as buttons, in order. */
  buttons: readonly ToolView[];
  /** The tools of the group's menu, in order; empty: the group has no menu. The menu shows them in sections (menuSections in toolbar-registry.ts). */
  menu: readonly ToolView[];
  /** All buttons are small icon buttons: they are drawn as a grid. */
  compact: boolean;
}

/** What a static tool definition gives for its words. */
export type ToolText = (t: Translate) => string;

/** What a step kind's descriptor says to have a tool in the toolbar: the place and the words; the tool starts the kind's function command. */
export interface StepToolbar extends ToolbarSlot {
  readonly label: ToolText;
  /** The tooltip while the tool can be used; the label when absent. The key of the tool (key map) is added to it by toolViews. */
  readonly tip?: ToolText;
}

/** What the main window tells the toolbar: the facts and actions tools need. Plain values and functions, built once per render. */
export interface ToolbarWiring {
  engineReady: boolean;
  /** The function commands of the step kinds. */
  commands: Pick<StepCommands, "list" | "active">;
  /** The user is choosing the plane for a new sketch. */
  pickingPlane: boolean;
  onNewSketch: () => void;
  /** While parts are chosen in an assembly the Move tool moves them with their own handles instead of opening its dialog: this gives what starts that, or null while none are chosen. */
  moveChosenParts?: (() => (() => void) | null) | undefined;
  /** The "Analyse" menu: whether it is open, and the call that opens it under the button. */
  analysisMenuOpen: boolean;
  onAnalysisMenu: (anchor: DOMRect) => void;
  /**
   * The user started a repeatable tool with the toolbar (a click on its button or its entry in a group's menu): the window remembers it as the
   * last command for the repeat key. Absent: nothing is remembered.
   */
  onToolStarted?: ((id: string) => void) | undefined;
  /**
   * The interactive dialog that holds the model preview (the kind of the dialog), or null. While one is open the tools of the toolbar that are not
   * its own are locked (toolViews): they would start and find the window taken. Absent: none.
   */
  dialog?: string | null | undefined;
  /** The workspace of the window; absent: the design workspace. The tools it does not allow are locked (toolViews). */
  workspace?: Workspace | undefined;
  /** A tool asked for something and was refused: the window says so in the status line (a warning). Absent: nothing is said. */
  onToolRefused?: ((text: string) => void) | undefined;
  /** What the tools of the animation tab do; absent outside the animation workspace. */
  animationTools?: AnimationToolWiring | undefined;
  /** What the tools of the render tab do; absent outside the render workspace. */
  renderTools?: RenderToolWiring | undefined;
  /** What the tools of the drawing tab do; absent outside the drawing workspace. */
  drawingTools?: DrawingToolWiring | undefined;
}

export interface ToolbarContext extends ToolbarWiring {
  t: Translate;
}

/** A tool of the body tab that is no step kind: its place, its words and the state it has at a moment. */
export interface ToolbarTool extends ToolbarSlot {
  /** Unique among all tools and step kinds; the test id is `tool-<id>`. */
  readonly id: string;
  readonly glyph: GlyphName;
  readonly label: ToolText;
  readonly tip?: ToolText;
  /** "menu": a button with a chevron that opens a menu under it (the window shows that menu). */
  readonly variant?: "tool" | "menu";
  /** The state now. Absent: the tool is planned, shown disabled with "comes in a later version". */
  state?(context: ToolbarContext): ToolState;
}

/** Makes the definition (or the list of definitions) a module in toolbar/ default-exports. */
export function defineToolbarTools<T extends ToolbarTool | readonly ToolbarTool[]>(tools: T): T {
  return tools;
}
