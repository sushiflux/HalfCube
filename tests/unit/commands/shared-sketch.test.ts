// One sketch editor for the UI and the commands, one undo count per sketch, and the extrude dialog as the owner of the model
// preview: the command workspace is the single owner of the open sketch, so whatever opens a sketch (a command, the
// window's own actions through the same commands, attachSketch) the other side sees the same editor, and while the
// extrude dialog is open the commands answer busy instead of replacing its preview.
import { describe, expect, it } from "vitest";
import type { FileService } from "../../../app/src/commands/index.ts";
import { CommandRegistry } from "../../../app/src/commands/registry.ts";
import { CommandWorkspace } from "../../../app/src/commands/workspace.ts";
import { object } from "../../../app/src/commands/params.ts";
import type { ExtrudeFeature, SketchFeature } from "../../../app/src/document/types.ts";
import { ExtrudeCommand } from "../../../app/src/steps/extrude/extrude-command.ts";
import { okResult, regionsOf, setup, undoDepth } from "./helpers.ts";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** What useOpenSketch does: the workspace's editor as a store snapshot, with the number of times the UI was told. */
function watchOpenSketch(workspace: CommandWorkspace) {
  const seen: (string | null)[] = [];
  const off = workspace.subscribe(() => seen.push(workspace.sketch?.sketchId ?? null));
  return { seen, off, get current() { return workspace.sketch; } };
}

async function finishedRectangle(s: ReturnType<typeof setup>) {
  const { sketch } = okResult<{ sketch: string }>(await s.commands.run("sketch.create", { plane: "xy" }));
  okResult(await s.commands.run("sketch.rectangle.add", { corner1: { x: 0, y: 0 }, corner2: { x: 40, y: 20 } }));
  okResult(await s.commands.run("sketch.finish"));
  const feature = s.store.getSnapshot().timeline.find((f) => f.id === sketch) as SketchFeature;
  return { sketch, region: regionsOf(feature.sketch)[0]!.key };
}

describe("one sketch editor for the UI and the commands", () => {
  it("a sketch opened by a command is the one the UI shows, and the UI hears of it once", async () => {
    const s = setup();
    const ui = watchOpenSketch(s.commands.workspace);
    const { sketch } = okResult<{ sketch: string }>(await s.commands.run("sketch.create", { plane: "xy" }, { source: "test" }));
    expect(ui.current?.sketchId).toBe(sketch);
    expect(ui.seen.filter((id) => id === sketch)).toHaveLength(1);
    okResult(await s.commands.run("sketch.finish", {}, { source: "test" }));
    expect(ui.current).toBeNull();
    expect(ui.seen.at(-1)).toBeNull();
  });

  it("a sketch the UI opened (through the same command) is the one the commands edit", async () => {
    const s = setup();
    okResult(await s.commands.run("sketch.create", { plane: "xz" }, { source: "ui" }));
    const editor = s.commands.workspace.sketch!;
    const added = okResult<{ added: { lines: string[] } }>(await s.commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }, { source: "test" }));
    // The UI's tools draw from this editor's view: the command's line is in it.
    expect(editor.getView().lines.map((l) => l.id)).toEqual(added.added.lines);
    // A tool of the UI edits the same editor, and the commands see that too.
    expect((await editor.addLine({ x: 0, y: 5 }, { x: 10, y: 5 })).ok).toBe(true);
    const lines = (s.store.getSnapshot().timeline[0] as SketchFeature).sketch.lines;
    expect(lines).toHaveLength(2);
    expect(await s.commands.run("sketch.create", { plane: "xy" })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "sketch_open" } } });
  });

  it("an editor attached to the workspace is the commands' editor", async () => {
    const s = setup();
    const editor = await s.model.startSketch("yz");
    s.commands.workspace.attachSketch(editor);
    expect(s.commands.availability("sketch.line.add")).toEqual({ available: true });
    okResult(await s.commands.run("sketch.circle.add", { center: { x: 0, y: 0 }, diameter: "8" }));
    expect(editor.getView().circles).toHaveLength(1);
    okResult(await s.commands.run("sketch.finish"));
    expect(s.commands.workspace.sketch).toBeNull();
  });

  it("finishSketch (what the file flow calls before another document replaces this one) finishes and forgets the sketch", async () => {
    const s = setup();
    okResult(await s.commands.run("sketch.create", { plane: "xy" }));
    const editor = s.commands.workspace.sketch!;
    expect(await s.commands.workspace.finishSketch()).toBe(editor);
    expect(s.commands.workspace.sketch).toBeNull();
    // A finished editor refuses edits: nothing could still edit the old sketch behind the workspace's back.
    expect(await editor.addLine({ x: 0, y: 0 }, { x: 1, y: 1 })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await s.commands.workspace.finishSketch()).toBeNull();
  });

  it("sketch.finish runs while a gesture of the sketch keeps its undo group open, and ends that group", async () => {
    const s = setup();
    okResult(await s.commands.run("sketch.create", { plane: "xy" }));
    const group = s.commands.workspace.sketch!.beginGroup(); // a new dimension's value box keeps its group open
    expect(s.store.grouping).toBe(true);
    okResult(await s.commands.run("sketch.finish"));
    expect(group.open).toBe(false);
    expect(s.commands.workspace.sketch).toBeNull();
    // Other commands still answer busy while a gesture's group is open.
    const other = s.store.beginGroup();
    expect(await s.commands.run("parameter.add", { name: "a", value: "1" })).toMatchObject({ ok: false, error: { code: "busy", details: { reason: "undo_group_open" } } });
    other.close();
  });
});

describe("undo inside a sketch is counted once", () => {
  it("the window's undo and edit.undo share one count that stops where the sketch was opened", async () => {
    const s = setup();
    okResult(await s.commands.run("parameter.add", { name: "w", value: "5" })); // before the sketch
    okResult(await s.commands.run("sketch.create", { plane: "xy" })); // the sketch's creation, not a step inside it
    const ws = s.commands.workspace;
    expect(ws.getState()).toMatchObject({ canUndo: false, canRedo: false });
    okResult(await s.commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }));
    expect((await ws.sketch!.addLine({ x: 0, y: 5 }, { x: 10, y: 5 })).ok).toBe(true); // a tool of the UI
    expect(ws.getState().canUndo).toBe(true);

    expect(ws.undo()).toBe(true); // the window's Ctrl+Z
    okResult(await s.commands.run("edit.undo")); // a command
    expect(ws.getState()).toEqual({ mode: "design", sketch: ws.sketch!.sketchId, dialog: null, canUndo: false, canRedo: true });
    expect(await s.commands.run("edit.undo")).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "sketch_start" } } });
    expect(ws.undo()).toBe(false);
    // The sketch and the step before it are still there.
    expect(s.store.getSnapshot().timeline).toHaveLength(1);
    expect(s.store.getSnapshot().parameters).toHaveLength(1);

    expect(ws.redo()).toBe(true);
    okResult(await s.commands.run("edit.redo"));
    expect(ws.getState()).toMatchObject({ canUndo: true, canRedo: false });
    expect((s.store.getSnapshot().timeline[0] as SketchFeature).sketch.lines).toHaveLength(2);
  });

  it("after the sketch is finished undo is the document's again", async () => {
    const s = setup();
    okResult(await s.commands.run("sketch.create", { plane: "xy" }));
    okResult(await s.commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }));
    okResult(await s.commands.run("sketch.finish"));
    expect(s.commands.workspace.getState()).toMatchObject({ sketch: null, canUndo: true });
    expect(undoDepth(s.store)).toBe(2); // the creation and the line
  });
});

describe("the extrude dialog owns the model preview", () => {
  const extrudeDialog = (s: ReturnType<typeof setup>) =>
    new ExtrudeCommand(s.model, { decimalComma: false, settings: () => s.store.getSnapshot().settings }, s.commands.workspace);

  it("while the dialog is open the commands answer busy; file commands still run; after Cancel the commands run again", async () => {
    const s = setup();
    const { sketch, region } = await finishedRectangle(s);
    const calls: string[] = [];
    const files: FileService = {
      newDocument: () => Promise.resolve(calls.push("new")),
      open: () => Promise.resolve(calls.push("open")),
      importFile: () => Promise.resolve(calls.push("import")),
      pickProject: () => Promise.resolve(null),
      save: () => Promise.resolve(calls.push("save")),
      saveAs: () => Promise.resolve(calls.push("saveAs")),
    };
    s.commands.workspace.provideFiles(files);
    const dialog = extrudeDialog(s);
    dialog.begin({ sketchId: sketch, regionId: region });
    expect(dialog.getState().phase).toBe("dialog");
    expect(s.commands.workspace.getState().dialog).toBe("extrude");

    const before = s.store.getSnapshot();
    for (const [id, params] of [
      ["extrude.create", { sketch, distance: "5" }],
      ["sketch.edit", { sketch }],
      ["edit.undo", {}],
      ["document.setUnits", { lengthUnit: "in" }],
    ] as const) {
      expect(await s.commands.run(id, params)).toMatchObject({ ok: false, error: { code: "busy", details: { reason: "dialog_open", dialog: "extrude" } } });
    }
    expect(s.store.getSnapshot()).toBe(before);
    okResult(await s.commands.run("document.save"));
    expect(calls).toEqual(["save"]);

    dialog.cancel();
    expect(s.commands.workspace.dialog).toBeNull();
    okResult(await s.commands.run("extrude.create", { sketch, distance: "5" }));
  });

  it("OK commits one undo step and gives the preview back", async () => {
    const s = setup();
    const { sketch, region } = await finishedRectangle(s);
    const depth = undoDepth(s.store);
    const dialog = extrudeDialog(s);
    dialog.begin({ sketchId: sketch, regionId: region });
    // A typed 0 is no length: OK does nothing until a length is typed (the start is 10 mm).
    dialog.setText("0");
    expect(await dialog.confirm()).toBeNull();
    expect(undoDepth(s.store)).toBe(depth);
    dialog.setText("10");
    await flush();
    const outcome = await dialog.confirm();
    expect(outcome).toEqual({ ok: true });
    expect(s.commands.workspace.dialog).toBeNull();
    expect(undoDepth(s.store)).toBe(depth + 1);
    expect(s.store.getSnapshot().timeline.filter((f): f is ExtrudeFeature => f.type === "extrude")).toHaveLength(1);
    okResult(await s.commands.run("edit.undo"));
  });

  it("the picking phase holds the preview too; editing an existing step and dispose release it", async () => {
    const s = setup();
    const { sketch } = await finishedRectangle(s);
    const dialog = extrudeDialog(s);
    dialog.begin(null);
    expect(dialog.getState().phase).toBe("pick");
    expect(s.commands.workspace.dialog).toBe("extrude");
    dialog.dispose();
    expect(s.commands.workspace.dialog).toBeNull();

    const { feature } = okResult<{ feature: string }>(await s.commands.run("extrude.create", { sketch, distance: "5" }));
    dialog.edit(feature);
    expect(s.commands.workspace.dialog).toBe("extrude");
    expect(await s.commands.run("extrude.edit", { feature, distance: "7" })).toMatchObject({ ok: false, error: { code: "busy" } });
    dialog.cancel();
    expect(s.commands.workspace.dialog).toBeNull();
    // An unknown step throws (the window reports it) and leaves the preview free.
    expect(() => dialog.edit("f999")).toThrow(/no extrusion "f999"/);
    expect(s.commands.workspace.dialog).toBeNull();
  });

  it("the dialog does not open while a sketch is open or a command waits with its undo group open", async () => {
    const s = setup();
    const { sketch, region } = await finishedRectangle(s);
    const dialog = extrudeDialog(s);
    okResult(await s.commands.run("sketch.edit", { sketch }));
    dialog.begin({ sketchId: sketch, regionId: region });
    expect(dialog.getState().phase).toBe("idle");
    okResult(await s.commands.run("sketch.finish"));

    const group = s.store.beginGroup(); // what a command holds while it waits for the engine
    dialog.begin({ sketchId: sketch, regionId: region });
    expect(dialog.getState().phase).toBe("idle");
    expect(s.commands.workspace.dialog).toBeNull();
    group.close();
    dialog.begin({ sketchId: sketch, regionId: region });
    expect(dialog.getState().phase).toBe("dialog");
    dialog.cancel();
  });

  it("a second dialog cannot claim the preview while one holds it", () => {
    const s = setup();
    const release = s.commands.workspace.claimDialog("extrude");
    expect(release).not.toBeNull();
    expect(s.commands.workspace.claimDialog("extrude")).toBeNull();
    release!();
    release!(); // releasing twice is harmless
    expect(s.commands.workspace.claimDialog("extrude")).not.toBeNull();
  });
});

describe("registry options for dialogs and gestures", () => {
  it("a command with an undo group cannot be declared to run during a gesture", () => {
    const s = setup();
    const registry = new CommandRegistry({ model: s.model, store: s.store, workspace: new CommandWorkspace(s.store) });
    expect(() => registry.define({ id: "test.bad", title: "t", params: object({}), duringGesture: "run", run: () => ({}) })).toThrow(/undo group/);
    registry.define({ id: "test.ok", title: "t", params: object({}), undo: "none", duringGesture: "run", run: () => ({}) });
    expect(registry.has("test.ok")).toBe(true);
  });
});
