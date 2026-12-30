// What the toolbar calls when a tool of the drawing tab is used.
import type { EditTool } from "./edit/use-drawing-edit.ts";
import type { DrawingMenu } from "./use-drawing-workspace.ts";

export interface DrawingToolWiring {
  /** There is a sheet: the tools act on it. */
  ready: boolean;
  /** The menu that is open. */
  menu: DrawingMenu | null;
  /** Opens the menu under its button, or closes it. */
  toggle: (menu: DrawingMenu) => void;
  /** The paper and the scale of the sheet as the buttons say them; absent while there is no sheet. */
  paper?: string | undefined;
  scale?: string | undefined;
  /** The paper stands upright. */
  upright?: boolean | undefined;
  /** The tool that is on, and whether the grain is shown. */
  active: EditTool | null;
  grain: boolean;
  toggleTool: (tool: "dim" | "sight" | "section" | "detail") => void;
  toggleGrain: () => void;
  addNote: () => void;
  /** The drawing has a parts list; the button shows it, and makes it first when there is none. */
  hasList: boolean;
  partsList: () => void;
  /** Drawing by hand: there is a sheet for it, its menu is open, a tool of it is on. */
  handReady: boolean;
  handMenu: boolean;
  hand: boolean;
  toggleHand: () => void;
}
