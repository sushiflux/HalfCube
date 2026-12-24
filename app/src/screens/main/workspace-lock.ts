// What may be done in each workspace of the window. The design workspace allows everything. The animation and the render workspace never
// change the model, so they work the other way round: only what is listed here is allowed, and everything else (also a command or a tool added
// later) is locked with the reason "available in the design workspace". This file is the one place that decides it: the command registry,
// the toolbar, the file menu, the keys, the context menus and the browser tree all ask here. Pure: no React, no texts.

export type Workspace = "design" | "animation" | "render";

/**
 * What can be asked for:
 *   command  a command of the registry, by its id
 *   tool     a tool of the toolbar, by "<tab>:<id>"
 *   file     an entry of the file menu, by its key, "drop" for a file dropped onto the window
 *   key      a command of the key map, by its id
 */
export type WorkspaceArea = "command" | "tool" | "file" | "key";

/** Commands every workspace has: undo, the files, export, and what only changes the view. */
const SHARED_COMMANDS: readonly string[] = [
  "edit.undo",
  "edit.redo",
  "document.new",
  "document.open",
  "linkedPart.openFile",
  "document.save",
  "document.saveAs",
  "export.open",
  "export.run",
  "view.save",
  "view.add",
  "view.rename",
  "view.update",
  "view.assignKey",
  "view.delete",
  "view.setStart",
  "view.clearStart",
  "view.recall",
  "view.recallById",
  "view.isolate",
  "view.endIsolation",
  "selectionSet.select",
];

/** Commands that stay open in the animation workspace: the animations themselves and the shared ones. */
const COMMANDS: ReadonlySet<string> = new Set([
  "animation.create",
  "animation.rename",
  "animation.duplicate",
  "animation.delete",
  "animation.setStartView",
  "animation.addMoves",
  "animation.editMoves",
  "animation.changeMove",
  "animation.deleteMove",
  "animation.retargetMove",
  ...SHARED_COMMANDS,
]);

/** The render workspace: the pictures, and how a body looks (the light, the ground and the camera of a picture are no part of the model). */
const RENDER_COMMANDS: ReadonlySet<string> = new Set([
  "render.start",
  "render.cancel",
  "render.setLight",
  "render.setGround",
  "render.setCamera",
  "render.image.list",
  "render.image.delete",
  "appearance.open",
  "body.setAppearance",
  ...SHARED_COMMANDS,
]);

const FILE_ENTRIES: ReadonlySet<string> = new Set(["new", "open", "save", "saveAs", "export"]);

const KEY_COMMANDS: ReadonlySet<string> = new Set(["search:open", "select:nextTool", "select:filters", "select:through", "select:brushSmaller", "select:brushBigger", "animation:play"]);

const RENDER_KEYS: ReadonlySet<string> = new Set(["search:open"]);

const ANIMATION: Readonly<Record<WorkspaceArea, (id: string) => boolean>> = {
  command: (id) => COMMANDS.has(id),
  // The tools of the animation tab are made for this workspace; no tool of another tab works in it.
  tool: (id) => id.startsWith("animation:"),
  file: (id) => FILE_ENTRIES.has(id),
  key: (id) => KEY_COMMANDS.has(id),
};

const RENDER: Readonly<Record<WorkspaceArea, (id: string) => boolean>> = {
  command: (id) => RENDER_COMMANDS.has(id),
  tool: (id) => id.startsWith("render:"),
  file: (id) => FILE_ENTRIES.has(id),
  key: (id) => RENDER_KEYS.has(id),
};

const ALLOWED = { animation: ANIMATION, render: RENDER } as const;

/** Whether the workspace allows it. */
export const workspaceAllows = (workspace: Workspace, area: WorkspaceArea, id: string): boolean => workspace === "design" || ALLOWED[workspace][area](id);

/** Dialogs that take the model preview and change only how things look, which the render workspace is for. */
const LOOK_DIALOGS: ReadonlySet<string> = new Set(["appearance"]);

/** Whether a dialog that takes the model preview may open in the workspace. */
export const workspaceOpensDialog = (workspace: Workspace, kind: string): boolean => workspace === "design" || (workspace === "render" && LOOK_DIALOGS.has(kind));
