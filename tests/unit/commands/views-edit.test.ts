// The commands that edit the saved views (view.add, view.rename, view.update, view.assignKey, view.delete) and view.recallById:
// parameters, answers, one undo step each, and what a refused edit leaves behind (nothing).
import { describe, expect, it } from "vitest";
import type { CameraService } from "../../../app/src/commands/index.ts";
import type { NamedView, ViewPose } from "../../../app/src/document/types.ts";
import { MAX_NAMED_VIEWS, MAX_VIEW_NAME_LENGTH, viewsOf } from "../../../app/src/document/views.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

const pose = (over: Partial<ViewPose> = {}): ViewPose => ({
  target: { x: 0, y: 0, z: 0 },
  eye: { x: 100, y: -100, z: 80 },
  up: { x: 0, y: 0, z: 1 },
  projection: "perspective",
  orthoHeight: 120,
  ...over,
});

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

const withCamera = () => {
  const s = setup();
  const cam = fakeCamera();
  s.model.commands.workspace.provideCamera(cam.service);
  return { ...s, cam };
};

describe("view.add", () => {
  it("adds a view without a key from the camera, named View <n> by default, as one undo step", async () => {
    const { commands, store, cam } = withCamera();
    cam.state.pose = pose({ eye: { x: 1, y: -2, z: 3 } });
    const r = okResult<{ view: NamedView }>(await commands.run("view.add", {}));
    expect(r.view).toMatchObject({ name: "View 1", key: null, pose: { eye: { x: 1, y: -2, z: 3 } } });
    expect(okResult<{ view: NamedView }>(await commands.run("view.add", {})).view.name).toBe("View 2");
    expect(undoDepth(store)).toBe(2);
    expect(store.isDirty).toBe(true);
  });

  it("takes the name and the pose it is given, also without a camera", async () => {
    const { commands, store } = setup();
    const r = okResult<{ view: NamedView }>(await commands.run("view.add", { name: "Lüftung", pose: pose({ projection: "orthographic" }) }));
    expect(r.view).toMatchObject({ name: "Lüftung", key: null, pose: { projection: "orthographic" } });
    expect(viewsOf(store.getSnapshot())).toHaveLength(1);
  });

  it("answers unavailable (needs_camera) without a pose and a camera, and changes nothing", async () => {
    const { commands, store } = setup();
    expect(await commands.run("view.add", {})).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "needs_camera" } } });
    expect(store.canUndo).toBe(false);
  });

  it("refuses an empty name, a name over the limit and a pose that cannot be set, naming the field", async () => {
    const { commands, store, cam } = withCamera();
    expect(await commands.run("view.add", { name: "" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("view.add", { name: "x".repeat(MAX_VIEW_NAME_LENGTH + 1) })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    cam.state.pose = pose({ orthoHeight: 0 });
    const bad = await commands.run("view.add", {});
    expect(bad).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(!bad.ok && bad.error.message).toContain("orthoHeight");
    expect(store.canUndo).toBe(false);
  });

  it("answers refused (too_many) when the list is full, with the limit", async () => {
    const { commands } = withCamera();
    for (let i = 0; i < MAX_NAMED_VIEWS; i++) okResult(await commands.run("view.add", {}));
    expect(await commands.run("view.add", {})).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "too_many", limit: MAX_NAMED_VIEWS } } });
    expect(await commands.run("view.save", { key: "3" })).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "too_many" } } });
  });

  it("answers busy while a gesture holds an undo group open", async () => {
    const { commands, store } = withCamera();
    const group = store.beginGroup();
    expect(await commands.run("view.add", {})).toMatchObject({ ok: false, error: { code: "busy" } });
    group.close();
  });
});

describe("view.rename", () => {
  it("renames a view, trimmed, as one undo step", async () => {
    const { commands, store } = withCamera();
    const id = okResult<{ view: NamedView }>(await commands.run("view.add", { name: "Alt" })).view.id;
    const r = okResult<{ view: NamedView; changed: boolean }>(await commands.run("view.rename", { id, name: "  Neu " }));
    expect(r).toMatchObject({ changed: true, view: { id, name: "Neu" } });
    expect(undoDepth(store)).toBe(2);
    okResult(await commands.run("edit.undo"));
    expect(viewsOf(store.getSnapshot())[0]?.name).toBe("Alt");
    okResult(await commands.run("edit.redo"));
    expect(viewsOf(store.getSnapshot())[0]?.name).toBe("Neu");
  });

  it("answers not_found with the id, invalid_params for a bad name, and changes nothing", async () => {
    const { commands, store } = withCamera();
    const id = okResult<{ view: NamedView }>(await commands.run("view.add", { name: "A" })).view.id;
    const depth = undoDepth(store);
    expect(await commands.run("view.rename", { id: "v99", name: "B" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "v99" } } });
    expect(await commands.run("view.rename", { id, name: "" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("view.rename", { id, name: "   " })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(undoDepth(store)).toBe(depth);
  });

  it("runs without a camera", async () => {
    const { commands } = setup();
    const id = okResult<{ view: NamedView }>(await commands.run("view.add", { name: "A", pose: pose() })).view.id;
    expect(okResult<{ changed: boolean }>(await commands.run("view.rename", { id, name: "B" })).changed).toBe(true);
  });
});

describe("view.update", () => {
  it("moves the view to the current camera and keeps name and key", async () => {
    const { commands, store, cam } = withCamera();
    okResult(await commands.run("view.save", { key: "4", name: "Vorn" }));
    cam.state.pose = pose({ eye: { x: 9, y: 9, z: 9 } });
    const id = viewsOf(store.getSnapshot())[0]!.id;
    const r = okResult<{ view: NamedView; changed: boolean }>(await commands.run("view.update", { id }));
    expect(r).toMatchObject({ changed: true, view: { name: "Vorn", key: "4", pose: { eye: { x: 9, y: 9, z: 9 } } } });
    expect(undoDepth(store)).toBe(2);
  });

  it("takes a pose from the parameters, reports changed false for the pose it has, and needs a camera otherwise", async () => {
    const { commands, store } = setup();
    const id = okResult<{ view: NamedView }>(await commands.run("view.add", { name: "A", pose: pose() })).view.id;
    expect(okResult<{ changed: boolean }>(await commands.run("view.update", { id, pose: pose() })).changed).toBe(false);
    expect(okResult<{ changed: boolean }>(await commands.run("view.update", { id, pose: pose({ orthoHeight: 5 }) })).changed).toBe(true);
    expect(await commands.run("view.update", { id })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "needs_camera" } } });
    expect(undoDepth(store)).toBe(2);
  });

  it("answers not_found for an unknown id", async () => {
    const { commands } = withCamera();
    expect(await commands.run("view.update", { id: "v5" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "v5" } } });
  });
});

describe("view.assignKey", () => {
  it("gives a view a key; the view that was on it keeps everything but the key; one undo step", async () => {
    const { commands, store } = withCamera();
    okResult(await commands.run("view.save", { key: "3", name: "Drei" }));
    const free = okResult<{ view: NamedView }>(await commands.run("view.add", { name: "Frei" })).view.id;
    const before = undoDepth(store);
    const r = okResult<{ view: NamedView; changed: boolean; displaced: NamedView | null }>(await commands.run("view.assignKey", { id: free, key: "3" }));
    expect(r).toMatchObject({ changed: true, view: { name: "Frei", key: "3" }, displaced: { name: "Drei", key: null } });
    expect(viewsOf(store.getSnapshot()).map((v) => [v.name, v.key])).toEqual([["Drei", null], ["Frei", "3"]]);
    expect(undoDepth(store)).toBe(before + 1);
    okResult(await commands.run("edit.undo"));
    expect(viewsOf(store.getSnapshot()).map((v) => [v.name, v.key])).toEqual([["Drei", "3"], ["Frei", null]]);
  });

  it("takes a key away with null", async () => {
    const { commands, store } = withCamera();
    okResult(await commands.run("view.save", { key: "3" }));
    const id = viewsOf(store.getSnapshot())[0]!.id;
    expect(okResult<{ view: NamedView }>(await commands.run("view.assignKey", { id, key: null })).view.key).toBeNull();
  });

  it("refuses a key that is not a digit and a missing key field, and answers not_found for an unknown id", async () => {
    const { commands, store } = withCamera();
    okResult(await commands.run("view.save", { key: "3" }));
    const id = viewsOf(store.getSnapshot())[0]!.id;
    expect(await commands.run("view.assignKey", { id, key: "10" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("view.assignKey", { id })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("view.assignKey", { id: "v77", key: "1" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});

describe("view.delete", () => {
  it("deletes a view as one undo step, frees its key and can be undone", async () => {
    const { commands, store } = withCamera();
    okResult(await commands.run("view.save", { key: "3", name: "Drei" }));
    const id = viewsOf(store.getSnapshot())[0]!.id;
    const r = okResult<{ view: NamedView }>(await commands.run("view.delete", { id }));
    expect(r.view).toMatchObject({ name: "Drei", key: "3" });
    expect(store.getSnapshot().views).toBeUndefined();
    expect(await commands.run("view.recall", { key: "3" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    okResult(await commands.run("edit.undo"));
    expect(viewsOf(store.getSnapshot())).toHaveLength(1);
    okResult(await commands.run("view.recall", { key: "3" }));
  });

  it("answers not_found for an unknown id and busy during a gesture", async () => {
    const { commands, store } = withCamera();
    expect(await commands.run("view.delete", { id: "v1" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "v1" } } });
    okResult(await commands.run("view.add", {}));
    const group = store.beginGroup();
    expect(await commands.run("view.delete", { id: "v1" })).toMatchObject({ ok: false, error: { code: "busy" } });
    group.close();
    expect(viewsOf(store.getSnapshot())).toHaveLength(1);
  });
});

describe("view.recallById", () => {
  it("moves the camera to the view, smoothly by default, and leaves the document and its history alone", async () => {
    const { commands, store, cam } = withCamera();
    const saved = pose({ eye: { x: 5, y: 6, z: 7 } });
    const id = okResult<{ view: NamedView }>(await commands.run("view.add", { name: "A", pose: saved })).view.id;
    store.markSaved();
    const before = store.getSnapshot();
    const depth = undoDepth(store);
    okResult(await commands.run("view.recallById", { id }));
    okResult(await commands.run("view.recallById", { id, animate: false }));
    expect(cam.state.moves).toEqual([{ pose: saved, animate: true }, { pose: saved, animate: false }]);
    expect(store.getSnapshot()).toBe(before);
    expect(store.isDirty).toBe(false);
    expect(undoDepth(store)).toBe(depth);
  });

  it("works for a view without a key, runs while a gesture is open, and answers not_found / needs_camera", async () => {
    const { commands, store, cam } = withCamera();
    const id = okResult<{ view: NamedView }>(await commands.run("view.add", {})).view.id;
    const group = store.beginGroup();
    okResult(await commands.run("view.recallById", { id }));
    group.close();
    expect(cam.state.moves).toHaveLength(1);
    expect(await commands.run("view.recallById", { id: "v40" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "v40" } } });
    const bare = setup();
    expect(bare.commands.availability("view.recallById")).toMatchObject({ available: false, reason: "needs_camera" });
  });
});

describe("the view commands in the command list", () => {
  it("lists the edits as undo steps and the recalls as camera moves only", () => {
    const { commands } = setup();
    const info = (id: string) => commands.list().find((c) => c.id === id);
    for (const id of ["view.save", "view.add", "view.rename", "view.update", "view.assignKey", "view.delete"]) expect(info(id)).toMatchObject({ undo: "group" });
    for (const id of ["view.recall", "view.recallById"]) expect(info(id)).toMatchObject({ undo: "none" });
  });
});
