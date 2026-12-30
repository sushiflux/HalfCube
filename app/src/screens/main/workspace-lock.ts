// What may be done in each workspace of the window. The design workspace allows everything. The animation, the render and the drawing workspace never
// change the model, so they work the other way round: only what is listed here is allowed, and everything else (also a command or a tool added
// later) is locked with the reason "available in the design workspace". This file is the one place that decides it: the command registry,
// the toolbar, the file menu, the keys, the context menus and the browser tree all ask here. Pure: no React, no texts.

export type Workspace = "design" | "animation" | "render" | "drawing";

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
  "render.loadLight",
  "render.removeLight",
  "render.setGround",
  "render.setCamera",
  "render.image.list",
  "render.image.delete",
  "film.start",
  "film.pause",
  "film.resume",
  "appearance.open",
  "body.setAppearance",
  "body.setSurface",
  "body.setGlow",
  "lamp.create",
  "lamp.set",
  "lamp.rename",
  "lamp.delete",
  "lamp.setTarget",
  "lamp.setSeat",
  "light.set",
  "lightGroup.create",
  "lightGroup.rename",
  "lightGroup.delete",
  "lightGroup.add",
  "lightGroup.remove",
  "lightGroup.set",
  "lightGroup.setColor",
  "lightGroup.setGradient",
  "appearance.delete",
  ...SHARED_COMMANDS,
]);

/** The tools a sketch on a sheet of a drawing has. All of them need an open sketch, and in the drawing workspace that is always one on a sheet. */
const SHEET_SKETCH_TOOLS: readonly string[] = [
  "sketch.line.add",
  "sketch.centerline.add",
  "sketch.rectangle.add",
  "sketch.circle.add",
  "sketch.arc.add",
  "sketch.point.add",
  "sketch.trim.modify",
  "sketch.fillet.modify",
  "sketch.element.linetype",
  "sketch.constraint.add",
  "sketch.autoConstrain",
  "sketch.dimension.add",
  "sketch.dimension.set",
  "sketch.remove",
  "sketch.curveCuts",
  "sketch.finish",
];

/** What else can be done while a sketch on a sheet is open: undo inside it, the files, and what changes nothing in the document. */
const BESIDE_SHEET_SKETCH: ReadonlySet<string> = new Set([
  "edit.undo",
  "edit.redo",
  "document.new",
  "document.open",
  "linkedPart.openFile",
  "document.save",
  "document.saveAs",
  "export.open",
  "export.run",
  "view.recall",
  "view.recallById",
  "view.isolate",
  "view.endIsolation",
  "selectionSet.select",
]);

/**
 * What a command is while a sketch on a sheet is open, in every workspace: allowed, a tool of the sketch such a sketch does not have, or something for which the sketch has to be
 * finished first: it would change the document, and that would become part of the one undo step of the sketch.
 */
export const besideSheetSketch = (command: string): "allowed" | "notOnSheet" | "finishFirst" =>
  SHEET_SKETCH_TOOLS.includes(command) || BESIDE_SHEET_SKETCH.has(command) ? "allowed" : /^sketch\..+\.(?:add|modify)$|^sketch\.(?:project|intersect)$|^sketch\.projection\./.test(command) ? "notOnSheet" : "finishFirst";

/** The drawing workspace: the drawings themselves. */
const DRAWING_COMMANDS: ReadonlySet<string> = new Set([
  "drawing.create",
  "drawing.rename",
  "drawing.delete",
  "drawing.setWay",
  "drawing.setPaper",
  "drawing.setScale",
  "drawing.view.add",
  "drawing.view.remove",
  "drawing.view.move",
  "drawing.view.set",
  "drawing.setSight",
  "drawing.setGrain",
  "drawing.setTitle",
  "drawing.setLogo",
  "drawing.setProjection",
  "drawing.dimension.add",
  "drawing.dimension.move",
  "drawing.dimension.set",
  "drawing.dimension.delete",
  "drawing.dimension.reattach",
  "drawing.dimension.confirm",
  "drawing.dimension.renew",
  "drawing.dimension.angle",
  "drawing.dimension.thickness",
  "drawing.view.section",
  "drawing.view.editSection",
  "drawing.view.detail",
  "drawing.view.editDetail",
  "drawing.view.shorten",
  "drawing.whole",
  "drawing.sheet.add",
  "drawing.sheet.remove",
  "drawing.sheet.rename",
  "drawing.sheet.move",
  "drawing.parts.make",
  "drawing.parts.accept",
  "drawing.parts.edit",
  "drawing.balloon.add",
  "drawing.balloon.move",
  "drawing.balloon.delete",
  "drawing.callout.add",
  "drawing.callout.edit",
  "drawing.callout.delete",
  "drawing.symbol.add",
  "drawing.symbol.set",
  "drawing.symbol.confirm",
  "drawing.symbol.delete",
  "drawing.dimension.setTolerance",
  "drawing.dimension.copyTolerance",
  "drawing.dimension.addChain",
  "drawing.dimension.addBaseline",
  "drawing.dimension.addChamfer",
  "drawing.dimension.addOrdinate",
  "drawing.holeTable.add",
  "drawing.holeTable.move",
  "drawing.holeTable.confirm",
  "drawing.holeTable.removeRow",
  "drawing.holeTable.delete",
  "drawing.revisionMark.add",
  "drawing.revisionMark.set",
  "drawing.revisionMark.delete",
  "drawing.view.addAuxiliary",
  "drawing.view.setHalf",
  "drawing.view.addBrokenOut",
  "drawing.view.editBrokenOut",
  "drawing.view.removeBrokenOut",
  "drawing.view.addExploded",
  "drawing.view.setExplode",
  "drawing.view.setBreaks",
  "drawing.centre.add",
  "drawing.centre.delete",
  "drawing.shape.add",
  "drawing.shape.set",
  "drawing.shape.delete",
  "drawing.sketch.create",
  "drawing.sketch.edit",
  "drawing.sketch.set",
  "drawing.sketch.delete",
  "drawing.picture.add",
  "drawing.picture.set",
  "drawing.picture.delete",
  "drawing.revision.add",
  "drawing.revision.set",
  "drawing.revision.delete",
  "drawing.sheet.addExploded",
  ...SHEET_SKETCH_TOOLS,
  ...SHARED_COMMANDS,
]);

const FILE_ENTRIES: ReadonlySet<string> = new Set(["new", "open", "save", "saveAs", "export"]);

const KEY_COMMANDS: ReadonlySet<string> = new Set(["search:open", "select:nextTool", "select:filters", "select:through", "select:brushSmaller", "select:brushBigger", "animation:play"]);

const RENDER_KEYS: ReadonlySet<string> = new Set(["search:open"]);

const DRAWING_KEYS: ReadonlySet<string> = new Set(["search:open"]);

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

const DRAWING: Readonly<Record<WorkspaceArea, (id: string) => boolean>> = {
  command: (id) => DRAWING_COMMANDS.has(id),
  tool: (id) => id.startsWith("drawing:"),
  file: (id) => FILE_ENTRIES.has(id),
  key: (id) => DRAWING_KEYS.has(id),
};

const ALLOWED = { animation: ANIMATION, render: RENDER, drawing: DRAWING } as const;

/** Whether the workspace allows it. */
export const workspaceAllows = (workspace: Workspace, area: WorkspaceArea, id: string): boolean => workspace === "design" || ALLOWED[workspace][area](id);

/** Dialogs that take the model preview and change only how things look, which the render workspace is for. */
const LOOK_DIALOGS: ReadonlySet<string> = new Set(["appearance"]);

/** Whether a dialog that takes the model preview may open in the workspace. */
export const workspaceOpensDialog = (workspace: Workspace, kind: string): boolean => workspace === "design" || (workspace === "render" && LOOK_DIALOGS.has(kind));
