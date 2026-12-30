// The lock of the animation workspace (screens/main/workspace-lock.ts): every registered command, every tool of the toolbar, every
// command of the key map and every file entry is checked against it, with the allowed ones spelled out here. Whatever is not spelled out
// is locked, so a command or a tool added later is locked until somebody decides otherwise.
import { describe, expect, it, vi } from "vitest";
import { object } from "../../../app/src/commands/params.ts";
import { entryEnabled, FILE_MENU } from "../../../app/src/files/menu-model.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { keyCommands } from "../../../app/src/keys/key-commands.ts";
import { commandAt, type KeymapState } from "../../../app/src/keys/keymap.ts";
import { isKeyCommandId } from "../../../app/src/keys/keymap-schema.ts";
import { buildToolbarTools, toolbarTools, toolViews, layoutGroups } from "../../../app/src/screens/main/toolbar-registry.ts";
import type { ToolbarContext } from "../../../app/src/screens/main/toolbar-types.ts";
import { workspaceAllows } from "../../../app/src/screens/main/workspace-lock.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const LOCKED = "Geht in der Konstruktion";

const COMMANDS_IN_ANIMATION = [
  "animation.addMoves",
  "animation.changeMove",
  "animation.create",
  "animation.delete",
  "animation.deleteMove",
  "animation.duplicate",
  "animation.editMoves",
  "animation.rename",
  "animation.retargetMove",
  "animation.setStartView",
  "document.new",
  "document.open",
  "linkedPart.openFile",
  "document.save",
  "document.saveAs",
  "edit.redo",
  "edit.undo",
  "export.open",
  "export.run",
  "selectionSet.select",
  "view.add",
  "view.assignKey",
  "view.clearStart",
  "view.delete",
  "view.endIsolation",
  "view.isolate",
  "view.recall",
  "view.recallById",
  "view.rename",
  "view.save",
  "view.setStart",
  "view.update",
];

const KEYS_IN_ANIMATION = ["animation:play", "search:open", "select:brushBigger", "select:brushSmaller", "select:filters", "select:nextTool", "select:through"];

/** A document with a body in it, so that the commands that change one have something to change. */
function withBody() {
  const s = setup();
  s.store.commit((d) => ({ ...d, components: d.components.map((c) => ({ ...c, bodies: [{ id: "b1", name: "Body1", createdBy: "f2", visible: true }] })) }));
  return s;
}

describe("the commands of the registry", () => {
  it("in the animation workspace only the listed ones can run; every other one says the workspace is the reason", () => {
    const { commands } = withBody();
    expect(commands.workspace.setMode("animation")).toBe(true);
    const list = commands.list();
    expect(list.length).toBeGreaterThan(100);
    const ids = list.map((c) => c.id);
    // Nothing on the list is a command that does not exist.
    expect(COMMANDS_IN_ANIMATION.filter((id) => !ids.includes(id))).toEqual([]);
    // Every animation command is on it (a new one has to be added).
    expect(ids.filter((id) => id.startsWith("animation.") && !COMMANDS_IN_ANIMATION.includes(id))).toEqual([]);
    const open = list.filter((c) => c.availability.available || c.availability.reason !== "workspace").map((c) => c.id);
    expect(open.filter((id) => !COMMANDS_IN_ANIMATION.includes(id))).toEqual([]);
    for (const c of list) expect({ id: c.id, allowed: workspaceAllows("animation", "command", c.id) }).toEqual({ id: c.id, allowed: COMMANDS_IN_ANIMATION.includes(c.id) });
    // In the design workspace the lock is not there at all.
    commands.workspace.setMode("design");
    expect(commands.list().filter((c) => !c.availability.available && c.availability.reason === "workspace")).toEqual([]);
  });

  it("running any locked command changes nothing: no document, no undo step, no selection of another part", async () => {
    const { commands, store } = withBody();
    commands.workspace.setMode("animation");
    const before = store.getSnapshot();
    const depth = undoDepth(store);
    for (const { id } of commands.list()) {
      if (COMMANDS_IN_ANIMATION.includes(id)) continue;
      const answer = await commands.run(id, {});
      expect({ id, ok: answer.ok }).toEqual({ id, ok: false });
    }
    expect(store.getSnapshot()).toBe(before);
    expect(undoDepth(store)).toBe(depth);
  });

  it("commands with good parameters are refused by the workspace and work again in the design workspace", async () => {
    const { commands, store } = withBody();
    commands.workspace.setMode("animation");
    const before = store.getSnapshot();
    const calls: [string, Record<string, unknown>][] = [
      ["body.setVisible", { bodies: ["b1"], visible: false }],
      ["body.rename", { body: "b1", name: "Other" }],
      ["body.setTransparency", { bodies: ["b1"], value: 50 }],
      ["body.delete", { bodies: ["b1"] }],
      ["component.create", { name: "Part", parent: "root" }],
      ["parameter.add", { name: "width", value: "10 mm" }],
      ["origin.setHidden", { part: "origin", hidden: true }],
      ["sketch.create", { plane: "xy" }],
      ["document.setUnits", { lengthUnit: "cm" }],
    ];
    for (const [id, params] of calls) {
      const answer = await commands.run(id, params);
      // Refused for the workspace, not for a mistake in the parameters.
      expect({ id, code: answer.ok ? "ok" : answer.error.code, reason: answer.ok ? "" : answer.error.details?.["reason"] }).toEqual({ id, code: "unavailable", reason: "workspace" });
    }
    expect(store.getSnapshot()).toBe(before);
    commands.workspace.setMode("design");
    okResult(await commands.run("body.setVisible", { bodies: ["b1"], visible: false }));
    expect(store.getSnapshot()).not.toBe(before);
  });

  it("undo stays open in the animation workspace", async () => {
    const { commands, store } = withBody();
    okResult(await commands.run("body.setVisible", { bodies: ["b1"], visible: false }));
    commands.workspace.setMode("animation");
    okResult(await commands.run("edit.undo", {}));
    expect(store.getSnapshot().components[0]!.bodies[0]!.visible).toBe(true);
  });

  it("a command added later is locked until it is listed", async () => {
    const { commands } = withBody();
    const run = vi.fn<() => void>();
    commands.define({ id: "brand.newThing", title: "commands.edit.undo", params: object({}), run });
    commands.workspace.setMode("animation");
    const answer = await commands.run("brand.newThing", {});
    expect(answer.ok).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it("no dialog that changes the model gets the preview, and an open dialog or sketch keeps the design workspace", async () => {
    const { commands } = withBody();
    const release = commands.workspace.claimDialog("extrude")!;
    expect(commands.workspace.setMode("animation")).toBe(false);
    release();
    okResult(await commands.run("sketch.create", { plane: "xy" }));
    expect(commands.workspace.setMode("animation")).toBe(false);
    expect(commands.workspace.mode).toBe("design");
    okResult(await commands.run("sketch.finish", {}));
    expect(commands.workspace.setMode("animation")).toBe(true);
    expect(commands.workspace.getState().mode).toBe("animation");
    expect(commands.workspace.claimDialog("material")).toBeNull();
    expect(commands.workspace.setMode("design")).toBe(true);
  });
});

const context = (over: Partial<ToolbarContext> = {}): ToolbarContext => ({
  t: german,
  engineReady: true,
  commands: { list: [], active: null },
  pickingPlane: false,
  onNewSketch: vi.fn<() => void>(),
  analysisMenuOpen: false,
  onAnalysisMenu: vi.fn<(anchor: DOMRect) => void>(),
  ...over,
});

describe("the tools of the toolbar", () => {
  it("no tool of the body or sketch tab works in the animation workspace, also not Move with chosen parts", () => {
    const wiring = context({ workspace: "animation", moveChosenParts: () => vi.fn<() => void>() });
    const views = [...toolViews("body", wiring), ...toolViews("sketch", wiring)];
    expect(views.length).toBe(toolbarTools().filter((tool) => tool.tab !== "animation" && tool.tab !== "render" && tool.tab !== "drawing").length);
    for (const view of views) expect({ id: view.id, why: view.state.unavailable, runs: view.state.run !== undefined }).toEqual({ id: view.id, why: LOCKED, runs: false });
  });

  it("in the design workspace none of them is locked by the workspace", () => {
    for (const view of toolViews("body", context({ workspace: "design" }))) expect(view.state.unavailable).not.toBe(LOCKED);
  });

  it("the templates and extras are all usable there, in their groups", () => {
    const run = vi.fn<() => void>();
    const animationTools = { openClose: run, explode: run, assemble: run, turntable: run, openViews: run, viewsOpen: false, text: run, fade: run };
    const views = toolViews("animation", context({ workspace: "animation", animationTools }));
    expect(layoutGroups("animation", views).flatMap((g) => [...g.buttons, ...g.menu]).map((v) => `${v.group}:${v.id}`)).toEqual(["templates:animOpenClose", "templates:animExplode", "templates:animAssemble", "templates:animTurntable", "add:animView", "add:animText", "add:animFade"]);
    for (const view of views) expect([view.id, view.state.unavailable, view.repeatable]).toEqual([view.id, undefined, false]);
  });

  it("a tool of the animation tab works there, in one of its two groups", () => {
    const tools = buildToolbarTools([], [{ file: "x.ts", tools: { id: "templateOpen", tab: "animation", group: "templates", rank: 10, repeatable: false, glyph: "playerPlay", label: () => "x", state: () => ({ run: () => undefined }) } }]);
    const [view] = toolViews("animation", context({ workspace: "animation" }), tools);
    expect(view!.state.unavailable).toBeUndefined();
    expect(view!.state.run).toBeDefined();
  });
});

const COMMANDS_IN_RENDER = [
  "appearance.delete", "appearance.open", "body.setAppearance", "body.setGlow", "body.setSurface", "film.pause", "film.resume", "film.start", "lamp.create", "lamp.delete", "lamp.rename", "lamp.set", "lamp.setSeat", "lamp.setTarget", "light.set", "lightGroup.add", "lightGroup.create", "lightGroup.delete", "lightGroup.remove", "lightGroup.rename", "lightGroup.set", "lightGroup.setColor", "lightGroup.setGradient", "render.cancel", "render.image.delete", "render.image.list", "render.loadLight", "render.removeLight", "render.setCamera", "render.setGround", "render.setLight", "render.start",
];

describe("the render workspace", () => {
  it("lets run what makes pictures, the views, the file commands and undo, and nothing that changes the shape of the model", () => {
    const { commands } = withBody();
    expect(commands.workspace.setMode("render")).toBe(true);
    const ids = commands.list().map((c) => c.id);
    const open = ids.filter((id) => workspaceAllows("render", "command", id));
    expect(ids.filter((id) => id.startsWith("render.") && !open.includes(id))).toEqual([]);
    const shared = COMMANDS_IN_ANIMATION.filter((id) => !id.startsWith("animation."));
    expect(open.filter((id) => !shared.includes(id) && !COMMANDS_IN_RENDER.includes(id))).toEqual([]);
    for (const id of ["body.delete", "extrude.create", "component.create", "parameter.add", "animation.create", "sketch.create"]) expect([id, open.includes(id)]).toEqual([id, false]);
  });

  it("only its own tools work there, and of the keys only the search", () => {
    const wiring = context({ workspace: "render" });
    for (const view of [...toolViews("body", wiring), ...toolViews("sketch", wiring), ...toolViews("animation", wiring)]) expect([view.id, view.state.unavailable]).toEqual([view.id, LOCKED]);
    expect(keyCommands().filter((c) => workspaceAllows("render", "key", c.id)).map((c) => c.id)).toEqual(["search:open"]);
  });

  it("opens the dialog of the appearance and no other", () => {
    const { commands } = withBody();
    commands.workspace.setMode("render");
    expect(commands.workspace.claimDialog("material")).toBeNull();
    expect(commands.workspace.claimDialog("appearance")).not.toBeNull();
  });
});

describe("the keys", () => {
  it("only the selection keys, the search and Play work in the animation workspace", () => {
    const open = keyCommands()
      .filter((c) => workspaceAllows("animation", "key", c.id))
      .map((c) => c.id)
      .sort();
    expect(open).toEqual(KEYS_IN_ANIMATION);
    // The key of a tool starts it through its button, which is locked: E too, which also works in sketches.
    expect(keyCommands().filter((c) => c.scope === "body" && c.id.startsWith("body:")).every((c) => !workspaceAllows("animation", "tool", c.id))).toBe(true);
    expect(workspaceAllows("animation", "tool", "body:extrude")).toBe(false);
  });

  it("P plays in the animation workspace and nowhere else; a tool letter of the 3D view means nothing there", () => {
    const state: KeymapState = { preset: "fusion", overrides: {} };
    const commands = keyCommands();
    expect(commandAt(state, commands, "P", "animation")).toBe("animation:play");
    expect(commandAt(state, commands, "P", "body")).toBeNull();
    expect(commandAt(state, commands, "P", "sketch")).toBe("sketch:polygonInner");
    expect(commandAt(state, commands, "H", "animation")).toBeNull();
    expect(isKeyCommandId("animation:play")).toBe(true);
  });
});

describe("the file menu", () => {
  it("new, open, save and export work; import and 3D printing do not", () => {
    const availability = { available: true, canSave: true, locked: (key: string) => (workspaceAllows("animation", "file", key) ? undefined : LOCKED) };
    expect(FILE_MENU.filter((e) => entryEnabled(e.key, availability)).map((e) => e.key)).toEqual(["new", "open", "save", "saveAs", "export"]);
    expect(workspaceAllows("animation", "file", "drop")).toBe(false);
    expect(workspaceAllows("animation", "file", "table")).toBe(false);
  });
});
