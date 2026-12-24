// The commands of rendered pictures: what they store, what they remember, and that starting one does not make the next command wait.
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_RENDER_SETUP } from "../../../app/src/document/render-setup.ts";
import { settingsStore } from "../../../app/src/prefs/settings-runtime.ts";
import type { ProjectPicture } from "../../../app/src/render/pictures.ts";
import { DEFAULT_FOV_Y } from "../../../app/src/viewport/camera.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

const pose = { target: { x: 0, y: 0, z: 0 }, eye: { x: 0, y: -300, z: 100 }, up: { x: 0, y: 0, z: 1 }, projection: "perspective", orthoHeight: 200 };

/** The commands with a picture program that says yes, and a camera. */
function rig() {
  const s = setup();
  const { render } = s.model;
  let job: object | null = null;
  vi.spyOn(render, "getState").mockImplementation(() => ({ available: true, phase: job ? "rendering" : "idle", job }) as never);
  const start = vi.spyOn(render, "start").mockImplementation(() => {
    if (job) return { ok: false, reason: "busy" };
    job = {};
    return { ok: true, job: 7, done: new Promise(() => undefined) };
  });
  vi.spyOn(render, "cancel").mockImplementation(() => ((job = null), true));
  s.commands.workspace.provideCamera({ getPose: () => pose } as never);
  return { ...s, start };
}

afterEach(() => {
  settingsStore.setMany({ renderQuality: "standard", renderSize: "fullHd" });
  vi.restoreAllMocks();
});

const picture: ProjectPicture = { checksum: "a".repeat(64), width: 16, height: 16, createdAt: "2026-12-24T10:00:00.000Z", mood: "studio", quality: "draft", samples: 8, transparent: false, stopped: false, bytes: new Uint8Array(5) };

describe("render.start and render.cancel", () => {
  it("answer at once, remember quality and size, and take the camera of the view", async () => {
    const { commands, store, start } = rig();
    expect(okResult(await commands.run("render.start", { quality: "fine", size: "4k" }))).toEqual({ job: 7, quality: "fine", size: "4k" });
    expect(start).toHaveBeenCalledWith({ quality: "fine", size: "4k", device: "auto", pose: { ...pose, target: [0, 0, 0], eye: [0, -300, 100], up: [0, 0, 1] }, viewFovY: expect.closeTo(DEFAULT_FOV_Y, 9) });
    expect(settingsStore.getState()).toMatchObject({ renderQuality: "fine", renderSize: "4k" });
    expect(undoDepth(store)).toBe(0);
    // The picture is still being made: other commands run.
    okResult(await commands.run("parameter.add", { name: "Breite", value: "10" }));
    expect(await commands.run("render.start")).toMatchObject({ ok: false, error: { code: "busy" } });
    expect(okResult(await commands.run("render.cancel"))).toEqual({ cancelled: true });
    expect(okResult(await commands.run("render.start"))).toMatchObject({ quality: "fine", size: "4k" });
  });

  it("hand over what the window shows when that is not the whole document", async () => {
    const { commands, start } = rig();
    commands.workspace.renderPlaces = () => [{ body: "b1" }] as never;
    okResult(await commands.run("render.start"));
    expect(start.mock.calls[0]![0]).toMatchObject({ places: [{ body: "b1" }] });
  });

  it("take only the part of the view that lies in the frame", async () => {
    const { commands, start } = rig();
    commands.workspace.provideRenderShare(0.5);
    okResult(await commands.run("render.start"));
    const request = start.mock.calls[0]![0];
    expect(request.pose.orthoHeight).toBe(100);
    expect(Math.tan(request.viewFovY! / 2)).toBeCloseTo(Math.tan(DEFAULT_FOV_Y / 2) / 2, 9);
  });

  it("say why not: no picture program here, no view, nothing to cancel, a refusal with its code", async () => {
    const plain = setup();
    expect(await plain.commands.run("render.start")).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "no_renderer" } } });
    expect(await plain.commands.run("render.cancel")).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "not_rendering" } } });
    const { commands, start } = rig();
    start.mockReturnValueOnce({ ok: false, reason: "failed", failure: { reason: "nothing_visible", detail: "" } });
    expect(await commands.run("render.start")).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "nothing_visible", code: "HC-RENDER-007" } } });
    commands.workspace.provideCamera(null);
    expect(await commands.run("render.start")).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "no_view" } } });
  });
});

describe("the setup of the pictures", () => {
  it("is one undo step per command, and nothing when nothing changes", async () => {
    const { commands, store } = setup();
    expect(okResult(await commands.run("render.setLight", { mood: "evening", direction: -30 }))).toEqual({ changed: true });
    expect(okResult(await commands.run("render.setLight", { mood: "evening" }))).toEqual({ changed: false });
    okResult(await commands.run("render.setGround", { mirror: true }));
    okResult(await commands.run("render.setCamera", { aspect: "portrait", focalLength: 85, blur: 20 }));
    expect(store.getSnapshot().render).toEqual({ ...DEFAULT_RENDER_SETUP, mood: "evening", direction: -30, mirror: true, aspect: "portrait", focalLength: 85, blur: 20 });
    expect(undoDepth(store)).toBe(3);
    okResult(await commands.run("render.setCamera", { focalLength: null }));
    expect(store.getSnapshot().render).not.toHaveProperty("focalLength");
  });

  it("takes nothing outside of its range", async () => {
    const { commands, store } = setup();
    for (const [id, params] of [["render.setLight", { direction: 181 }], ["render.setLight", { mood: "noon" }], ["render.setLight", { shadow: 0.5 }], ["render.setCamera", { focalLength: 5 }], ["render.setCamera", { blur: 101 }]] as const)
      expect(await commands.run(id, params), `${id} ${JSON.stringify(params)}`).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.getSnapshot().render).toBeUndefined();
  });
});

describe("the pictures of the project", () => {
  it("are listed without their bytes and deleted for good, outside of undo", async () => {
    const { commands, model, store } = setup();
    model.pictures.add(picture);
    store.markSaved();
    expect(okResult(await commands.run("render.image.list"))).toEqual({ images: [{ image: picture.checksum, width: 16, height: 16, createdAt: picture.createdAt, mood: "studio", quality: "draft", samples: 8, transparent: false, stopped: false, byteLength: 5 }] });
    expect(okResult(await commands.run("render.image.delete", { image: picture.checksum }))).toEqual({ image: picture.checksum });
    expect(model.pictures.list()).toEqual([]);
    expect(store.isDirty).toBe(true);
    expect(undoDepth(store)).toBe(0);
    expect(await commands.run("render.image.delete", { image: picture.checksum })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});
