// The commands behind the menu of the Home button: view.setStart (from the direction it is given, else from the camera) and
// view.clearStart: parameters, answers, one undo step each, and what a refused one leaves behind (nothing).
import { describe, expect, it } from "vitest";
import type { CameraService } from "../../../app/src/commands/index.ts";
import type { StartView, ViewPose } from "../../../app/src/document/types.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

const pose = (over: Partial<ViewPose> = {}): ViewPose => ({
  target: { x: 0, y: 0, z: 0 },
  eye: { x: 100, y: -100, z: 80 },
  up: { x: 0, y: 0, z: 1 },
  projection: "perspective",
  orthoHeight: 120,
  ...over,
});

function withCamera(start: ViewPose = pose()) {
  const s = setup();
  const camera = { pose: start };
  const service: CameraService = { getPose: () => camera.pose, setPose: (p) => { camera.pose = p; } };
  s.model.commands.workspace.provideCamera(service);
  return { ...s, camera };
}

describe("view.setStart", () => {
  it("takes the direction of the camera without parameters, as one undo step, and answers what it stored", async () => {
    const { commands, store } = withCamera(pose({ target: { x: 5, y: 5, z: 5 }, eye: { x: 5, y: -15, z: 25 } }));
    const r = okResult<{ startView: StartView; changed: boolean }>(await commands.run("view.setStart", {}));
    expect(r.changed).toBe(true);
    expect(r.startView.direction.x).toBe(0);
    expect(r.startView.direction.y).toBeLessThan(0);
    expect(r.startView.direction.z).toBeGreaterThan(0);
    expect(store.getSnapshot().startView).toEqual(r.startView);
    expect(store.isDirty).toBe(true);
    expect(undoDepth(store)).toBe(1);
  });

  it("takes the direction it is given, also without a camera (the menu passes the view it was opened in)", async () => {
    const { commands, store } = setup();
    const r = okResult<{ startView: StartView }>(await commands.run("view.setStart", { view: { direction: { x: 0, y: 0, z: 4 }, up: { x: 0, y: 1, z: 0 } } }));
    expect(r.startView).toEqual({ direction: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 } });
    expect(store.getSnapshot().startView).toEqual(r.startView);
  });

  it("the same direction again answers changed: false and adds no undo step", async () => {
    const { commands, store } = withCamera();
    await commands.run("view.setStart", {});
    expect(okResult<{ changed: boolean }>(await commands.run("view.setStart", {})).changed).toBe(false);
    expect(undoDepth(store)).toBe(1);
  });

  it("answers unavailable (needs_camera) without a direction and a camera, and changes nothing", async () => {
    const { commands, store } = setup();
    expect(await commands.run("view.setStart", {})).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "needs_camera" } } });
    expect(store.isDirty).toBe(false);
  });

  it("refuses a camera or a direction that cannot be turned to, and changes nothing", async () => {
    const { commands, store } = withCamera(pose({ eye: { x: 0, y: 0, z: 0 } }));
    expect(await commands.run("view.setStart", {})).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "invalid_view" } } });
    const zero = await commands.run("view.setStart", { view: { direction: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 } } });
    expect(zero).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("view.setStart", { view: { direction: { x: 1, y: 0, z: 0 } } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.isDirty).toBe(false);
    expect(undoDepth(store)).toBe(0);
  });
});

describe("view.clearStart", () => {
  it("takes the start view away as one undo step; undo brings it back", async () => {
    const { commands, store } = withCamera();
    await commands.run("view.setStart", {});
    const own = store.getSnapshot().startView;
    expect(okResult<{ changed: boolean }>(await commands.run("view.clearStart", {})).changed).toBe(true);
    expect("startView" in store.getSnapshot()).toBe(false);
    expect(undoDepth(store)).toBe(2);
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot().startView).toEqual(own);
  });

  it("clearing what is not set answers changed: false and leaves the document clean", async () => {
    const { commands, store } = setup();
    expect(okResult<{ changed: boolean }>(await commands.run("view.clearStart", {})).changed).toBe(false);
    expect(store.isDirty).toBe(false);
    expect(undoDepth(store)).toBe(0);
  });
});
