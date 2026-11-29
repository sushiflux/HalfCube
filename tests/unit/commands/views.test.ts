// view.save and view.recall: the saved camera views as commands, run against a stand-in camera.
import { describe, expect, it } from "vitest";
import type { CameraService } from "../../../app/src/commands/index.ts";
import type { NamedView, ViewPose } from "../../../app/src/document/types.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

const pose = (over: Partial<ViewPose> = {}): ViewPose => ({
  target: { x: 0, y: 0, z: 0 },
  eye: { x: 100, y: -100, z: 80 },
  up: { x: 0, y: 0, z: 1 },
  projection: "perspective",
  orthoHeight: 120,
  ...over,
});

/** A camera that remembers where it was sent. */
function fakeCamera(start: ViewPose = pose()) {
  const state = { pose: start, moves: [] as { pose: ViewPose; animate: boolean }[] };
  const service: CameraService = {
    getPose: () => state.pose,
    setPose: (p, animate) => {
      state.pose = p;
      state.moves.push({ pose: p, animate });
    },
  };
  return { state, service };
}

describe("view.save", () => {
  it("saves the camera on the key as one undo step", async () => {
    const { commands, store, model } = setup();
    const cam = fakeCamera(pose({ eye: { x: 1, y: -2, z: 3 } }));
    model.commands.workspace.provideCamera(cam.service);
    const r = okResult<{ view: NamedView; created: boolean; changed: boolean }>(await commands.run("view.save", { key: "3" }));
    expect(r).toMatchObject({ created: true, changed: true, view: { key: "3", name: "View 1", pose: { eye: { x: 1, y: -2, z: 3 } } } });
    expect(store.getSnapshot().views).toHaveLength(1);
    expect(undoDepth(store)).toBe(1);
    expect(store.isDirty).toBe(true);
  });

  it("overwrites an existing view (keeping its name) and the name only counts for a new one", async () => {
    const { commands, store, model } = setup();
    const cam = fakeCamera();
    model.commands.workspace.provideCamera(cam.service);
    okResult(await commands.run("view.save", { key: "3", name: "Ansicht 3" }));
    cam.state.pose = pose({ eye: { x: 9, y: 9, z: 9 } });
    const r = okResult<{ view: NamedView; created: boolean }>(await commands.run("view.save", { key: "3", name: "Anderer Name" }));
    expect(r.created).toBe(false);
    expect(store.getSnapshot().views).toEqual([{ id: r.view.id, name: "Ansicht 3", key: "3", pose: cam.state.pose }]);
    expect(undoDepth(store)).toBe(2);
  });

  it("gives a view created without a name a name no other view carries (not one made from the key)", async () => {
    const { commands, store } = setup();
    okResult(await commands.run("view.save", { key: "1", pose: pose() }));
    okResult(await commands.run("view.save", { key: "2", pose: pose({ projection: "orthographic" }) }));
    const names = (store.getSnapshot().views ?? []).map((v) => v.name);
    expect(new Set(names).size).toBe(2);
  });

  it("takes a pose from the parameters, also without a camera", async () => {
    const { commands, store } = setup();
    const r = okResult<{ view: NamedView }>(await commands.run("view.save", { key: "0", pose: pose({ projection: "orthographic" }) }));
    expect(r.view).toMatchObject({ key: "0", name: "View 1", pose: { projection: "orthographic" } });
    expect(store.getSnapshot().views).toHaveLength(1);
  });

  it("answers unavailable (needs_camera) when it has neither a pose nor a camera, and changes nothing", async () => {
    const { commands, store } = setup();
    expect(await commands.run("view.save", { key: "3" })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "needs_camera" } } });
    expect(store.canUndo).toBe(false);
  });

  it("refuses a key that is not a digit and a pose with the wrong shape", async () => {
    const { commands, store, model } = setup();
    model.commands.workspace.provideCamera(fakeCamera().service);
    expect(await commands.run("view.save", { key: "10" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("view.save", { key: 3 })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("view.save", { key: "3", pose: { eye: [1, 2, 3] } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.canUndo).toBe(false);
  });

  it("refuses a pose the camera cannot be set to, naming why", async () => {
    const { commands, store } = setup();
    const answer = await commands.run("view.save", { key: "3", pose: pose({ eye: { x: 0, y: 0, z: 0 } }) });
    expect(answer).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(!answer.ok && answer.error.message).toContain("same point");
    expect(store.canUndo).toBe(false);
  });

  it("answers busy while a gesture holds an undo group open, and changes nothing", async () => {
    const { commands, store, model } = setup();
    model.commands.workspace.provideCamera(fakeCamera().service);
    const group = store.beginGroup();
    expect(await commands.run("view.save", { key: "3" })).toMatchObject({ ok: false, error: { code: "busy", details: { reason: "undo_group_open" } } });
    group.close();
    expect(store.getSnapshot().views).toBeUndefined();
  });

  it("can be undone and redone through edit.undo and edit.redo", async () => {
    const { commands, store, model } = setup();
    model.commands.workspace.provideCamera(fakeCamera().service);
    okResult(await commands.run("view.save", { key: "5" }));
    okResult(await commands.run("edit.undo"));
    expect(store.getSnapshot().views).toBeUndefined();
    okResult(await commands.run("edit.redo"));
    expect(store.getSnapshot().views).toHaveLength(1);
  });
});

describe("view.recall", () => {
  it("moves the camera to the saved view, smoothly by default, and leaves the document alone", async () => {
    const { commands, store, model } = setup();
    const cam = fakeCamera();
    model.commands.workspace.provideCamera(cam.service);
    const saved = pose({ eye: { x: 5, y: 6, z: 7 } });
    okResult(await commands.run("view.save", { key: "3", pose: saved }));
    store.markSaved();
    const before = store.getSnapshot();
    const depth = undoDepth(store);
    okResult(await commands.run("view.recall", { key: "3" }));
    expect(cam.state.moves).toEqual([{ pose: saved, animate: true }]);
    okResult(await commands.run("view.recall", { key: "3", animate: false }));
    expect(cam.state.moves.at(-1)).toEqual({ pose: saved, animate: false });
    expect(store.getSnapshot()).toBe(before);
    expect(store.isDirty).toBe(false);
    expect(undoDepth(store)).toBe(depth);
  });

  it("answers not_found with the key for an empty key and moves nothing", async () => {
    const { commands, model } = setup();
    const cam = fakeCamera();
    model.commands.workspace.provideCamera(cam.service);
    expect(await commands.run("view.recall", { key: "3" })).toMatchObject({ ok: false, error: { code: "not_found", details: { key: "3" } } });
    expect(cam.state.moves).toEqual([]);
  });

  it("is unavailable without a camera", async () => {
    const { commands } = setup();
    expect(commands.availability("view.recall")).toMatchObject({ available: false, reason: "needs_camera" });
    expect(await commands.run("view.recall", { key: "3" })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "needs_camera" } } });
  });

  it("runs while a gesture holds an undo group open (it commits nothing)", async () => {
    const { commands, store, model } = setup();
    const cam = fakeCamera();
    model.commands.workspace.provideCamera(cam.service);
    okResult(await commands.run("view.save", { key: "1" }));
    const group = store.beginGroup();
    okResult(await commands.run("view.recall", { key: "1" }));
    group.close();
    expect(cam.state.moves).toHaveLength(1);
  });

  it("recalls the view that was in the document when it was opened (a loaded document with views)", async () => {
    const { commands, store, model } = setup();
    const cam = fakeCamera();
    model.commands.workspace.provideCamera(cam.service);
    const stored = pose({ projection: "orthographic", orthoHeight: 33 });
    store.load({ ...store.getSnapshot(), nextId: 5, views: [{ id: "v4", name: "Oben", key: "7", pose: stored }] });
    okResult(await commands.run("view.recall", { key: "7" }));
    expect(cam.state.pose).toEqual(stored);
  });
});

describe("the view commands in the command list", () => {
  it("are listed with their parameters; save changes the document, recall does not", () => {
    const { commands } = setup();
    const list = commands.list();
    expect(list.find((c) => c.id === "view.save")).toMatchObject({ undo: "group" });
    expect(list.find((c) => c.id === "view.recall")).toMatchObject({ undo: "none" });
  });
});
