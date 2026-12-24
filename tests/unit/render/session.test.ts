// The session that makes pictures, with a scripted picture program: the phases, a picture that gets clearer, cancelling, every way it can fail, and that
// the document may change meanwhile without anything of it reaching the picture.
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_RENDER_SETUP } from "../../../app/src/document/render-setup.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { RenderEndReason } from "../../../app/src/render/bridge.ts";
import { RENDER_CODES } from "../../../app/src/render/failure.ts";
import { MAX_PICTURE_BYTES, MAX_PICTURES_BYTES, MAX_PROJECT_PICTURES } from "../../../app/src/engine/generated/protocol.ts";
import { ProjectPictures } from "../../../app/src/render/pictures.ts";
import { changeRenderSetup, RenderSession, type RenderRequest, type RenderStart } from "../../../app/src/render/session.ts";
import { boxView, docWith, modelView, scripted } from "./helpers.ts";

const request: RenderRequest = { quality: "draft", size: "small", pose: { target: [0, 0, 0], eye: [0, -300, 100], up: [0, 0, 1], projection: "perspective", orthoHeight: 200 } };
const BYTES = 1280 * 720 * 4;
const pixels = { offset: 0, byteLength: BYTES };
const size = { width: 1280, height: 720 };
const payload = (value: number): ArrayBuffer => new Uint8Array(BYTES).fill(value).buffer;

function rig(over: { connect?: null; doc?: ReturnType<typeof docWith> } = {}) {
  const program = scripted();
  const store = new DocumentStore(over.doc ?? docWith([{ id: "b1" }]));
  store.markSaved();
  const pictures = new ProjectPictures();
  // A mesh body has no finer mesh: nothing is asked of an engine.
  let view = modelView(boxView("b1", [0, 0, 0], [40, 40, 20], { kind: "mesh" } as never));
  const analysis = { request: vi.fn<() => Promise<never>>(() => Promise.reject(new Error("no engine"))) };
  const session = new RenderSession({ store, view: () => view, analysis: analysis as never, pictures, connect: over.connect === null ? null : program.connect, now: () => new Date("2026-12-24T10:00:00Z") });
  const phases: string[] = [];
  session.subscribe(() => {
    const { phase } = session.getState();
    if (phases.at(-1) !== phase) phases.push(phase);
  });
  return { program, store, pictures, session, phases, analysis, show: (v: typeof view) => (view = v) };
}
type Rig = ReturnType<typeof rig>;
const begun = (start: RenderStart) => {
  if (!start.ok) throw new Error(`not started: ${JSON.stringify(start)}`);
  return start;
};
const rendering = (r: Rig) => vi.waitFor(() => expect(r.program.sent.some((s) => s.message.type === "render")).toBe(true));
const result = (job: number, value = 9) => ({ message: { type: "result", job, size, pixels, samples: 64, seconds: 2, stoppedBy: "samples", device: "Test" } as never, payload: payload(value) });

describe("leaving the workspace", () => {
  it("does not end the picture that is being made; the program goes when it is done", async () => {
    const r = rig();
    r.session.open();
    const { job, done } = begun(r.session.start(request));
    await rendering(r);
    r.session.close();
    expect(r.program.closed).toBe(0);
    expect(r.session.getState()).toMatchObject({ job: { id: job }, last: null });
    const end = result(job);
    r.program.say(end.message, end.payload);
    const outcome = await done;
    expect(outcome.kind).toBe("done");
    expect(r.session.getState()).toMatchObject({ job: null, last: { job, kind: "done", checksum: (outcome as { checksum: string }).checksum } });
    expect(r.program.closed).toBe(1);
  });
});

describe("a picture", () => {
  it("goes through its phases, gets clearer and lies in the project, which then has something to save", async () => {
    const r = rig();
    const { job, done } = begun(r.session.start(request));
    expect(r.session.getState()).toMatchObject({ phase: "preparing", job: { id: job, quality: "draft", size, picture: null } });
    await rendering(r);
    expect(r.program.sent.map((s) => s.message.type)).toEqual(["scene", "render"]);
    expect(r.program.sent[1]!.message).toMatchObject({ job, scene: job, size, samples: 64 });
    r.program.say({ type: "progress", job, phase: "rendering", samples: 8, part: 0.25, seconds: 1 } as never);
    r.program.say({ type: "preview", job, size, pixels, samples: 8 } as never, payload(5));
    expect(r.session.getState()).toMatchObject({ phase: "rendering", job: { part: 0.25, samples: 8 } });
    expect(r.session.getState().job!.picture!.pixels[0]).toBe(5);
    const end = result(job);
    r.program.say(end.message, end.payload);
    const outcome = await done;
    expect(outcome).toMatchObject({ kind: "done" });
    expect(r.pictures.list()).toEqual([
      expect.objectContaining({ checksum: (outcome as { checksum: string }).checksum, ...size, mood: "studio", quality: "draft", samples: 64, stopped: false, transparent: false, createdAt: "2026-12-24T10:00:00.000Z" }),
    ]);
    expect(r.store.isDirty).toBe(true);
    expect(r.store.canUndo).toBe(false);
    expect(r.phases).toEqual(["preparing", "rendering", "finishing", "idle", "off"]);
    // Nobody is in the workspace: the program is not kept.
    expect(r.program.closed).toBe(1);
  });

  it("is of what was there when it was started, whatever is built, lit or shown meanwhile", async () => {
    const r = rig();
    const { job, done } = begun(r.session.start(request));
    changeRenderSetup(r.store, { mood: "dark" });
    r.store.commit((d) => ({ ...d, components: d.components.map((c) => ({ ...c, bodies: [] })) }));
    r.show(modelView());
    await rendering(r);
    const scene = r.program.sent[0]!.message as { meshes: unknown[] };
    expect(scene.meshes).toHaveLength(1);
    const end = result(job);
    r.program.say(end.message, end.payload);
    await done;
    expect(r.pictures.list()[0]).toMatchObject({ mood: "studio" });
  });

  it("is one at a time, and the next one takes the program that is there", async () => {
    const r = rig();
    r.session.open();
    await vi.waitFor(() => expect(r.session.getState()).toMatchObject({ phase: "idle", program: { name: "stand-in" } }));
    for (const value of [1, 2]) {
      const { job, done } = begun(r.session.start(request));
      expect(r.session.start(request)).toEqual({ ok: false, reason: "busy" });
      await vi.waitFor(() => expect(r.program.sent.at(-1)!.message).toMatchObject({ type: "render", job }));
      const end = result(job, value);
      r.program.say(end.message, end.payload);
      await done;
    }
    expect(r.program.starts).toBe(1);
    expect(r.pictures.list()).toHaveLength(2);
    expect(r.session.getState().phase).toBe("idle");
    r.session.close();
    expect(r.session.getState().phase).toBe("off");
    expect(r.program.closed).toBe(1);
  });

  it("does not get into another project that was opened meanwhile", async () => {
    const r = rig();
    const { job, done } = begun(r.session.start(request));
    await rendering(r);
    r.store.load({ ...docWith([]), documentId: "doc-other" });
    const end = result(job);
    r.program.say(end.message, end.payload);
    expect(await done).toEqual({ kind: "done", checksum: null });
    expect(r.pictures.list()).toEqual([]);
  });
});

describe("cancelling", () => {
  it("keeps what is there by then, marked as stopped", async () => {
    const r = rig();
    const { job, done } = begun(r.session.start(request));
    await rendering(r);
    expect(r.session.cancel()).toBe(true);
    expect(r.session.cancel()).toBe(false);
    expect(r.session.getState().phase).toBe("stopping");
    expect(r.program.sent.at(-1)!.message).toEqual({ type: "cancel", job });
    r.program.say({ type: "cancelled", job, size, pixels, samples: 3 } as never, payload(4));
    expect(await done).toMatchObject({ kind: "cancelled", checksum: expect.any(String) });
    expect(r.pictures.list()).toEqual([expect.objectContaining({ stopped: true, samples: 3 })]);
  });

  it("before there is anything leaves nothing", async () => {
    const r = rig();
    r.program.ready = false;
    const { done } = begun(r.session.start(request));
    expect(r.session.cancel()).toBe(true);
    expect(await done).toEqual({ kind: "cancelled", checksum: null });
    expect(r.pictures.list()).toEqual([]);
    expect(r.session.getState()).toMatchObject({ job: null, failure: null });
  });

  it("of a program that has to be ended is no failure, and the last picture that was seen stays", async () => {
    const r = rig();
    const { job, done } = begun(r.session.start(request));
    await rendering(r);
    r.program.say({ type: "preview", job, size, pixels, samples: 2 } as never, payload(6));
    r.session.cancel();
    r.program.events.end({ reason: "hang", message: "It did not stop." });
    expect(await done).toMatchObject({ kind: "cancelled", checksum: expect.any(String) });
    expect(r.session.getState().failure).toBeNull();
    expect(r.pictures.list()).toEqual([expect.objectContaining({ stopped: true, samples: 2 })]);
  });

  it("nothing is false", () => {
    expect(rig().session.cancel()).toBe(false);
  });
});

describe("failures, each with its reason; the document stays as it was", () => {
  const failed = async (r: Rig, act: (job: number) => void): Promise<unknown> => {
    const doc = r.store.getSnapshot();
    const { job, done } = begun(r.session.start(request));
    await rendering(r);
    act(job);
    const outcome = await done;
    expect(r.store.getSnapshot()).toBe(doc);
    expect(r.store.isDirty).toBe(false);
    expect(r.pictures.list()).toEqual([]);
    expect(r.session.getState().job).toBeNull();
    return outcome;
  };

  it.each([["crashed", "crashed"], ["memory", "memory"], ["hang", "hang"], ["protocol", "internal"]] as [RenderEndReason, string][])("the program ends: %s", async (reason, wanted) => {
    const r = rig();
    expect(await failed(r, () => r.program.events.end({ reason, message: "why" }))).toMatchObject({ kind: "failed", failure: { reason: wanted, detail: "why", size } });
    expect(r.session.getState()).toMatchObject({ phase: "off", failure: { reason: wanted } });
    // The next picture starts a new program.
    begun(r.session.start(request));
    expect(r.session.getState().failure).toBeNull();
    await vi.waitFor(() => expect(r.program.starts).toBe(2));
  });

  it.each([["out_of_memory", "memory"], ["device_failed", "device_failed"], ["limit_exceeded", "scene_too_large"], ["internal", "internal"]])("the program says %s", async (code, wanted) => {
    const r = rig();
    expect(await failed(r, (job) => r.program.say({ type: "error", code, message: "text", job } as never))).toMatchObject({ failure: { reason: wanted, detail: "text" } });
  });

  it("too little memory offers the next smaller size", async () => {
    const r = rig();
    const { job, done } = begun(r.session.start({ ...request, size: "4k" }));
    await rendering(r);
    r.program.say({ type: "error", code: "out_of_memory", message: "none left", job } as never);
    await done;
    expect(r.session.getState().failure).toMatchObject({ reason: "memory", smaller: "wqhd" });
    r.session.dismissFailure();
    expect(r.session.getState().failure).toBeNull();
  });

  it("there is no program, or it did not start", async () => {
    const r = rig();
    r.program.refuse = { ok: false, reason: "missing", message: "not found", details: "looked there" };
    expect(await begun(r.session.start(request)).done).toMatchObject({ kind: "failed", failure: { reason: "missing", detail: "not found (looked there)" } });
    // open() alone says nothing: a failure is told when a picture is wanted.
    r.session.dismissFailure();
    r.session.open();
    await vi.waitFor(() => expect(r.program.starts).toBe(2));
    expect(r.session.getState().failure).toBeNull();
  });

  it("the engine gives no meshes", async () => {
    const r = rig();
    r.show(modelView(boxView("b1", [0, 0, 0], [40, 40, 20])));
    expect(await begun(r.session.start(request)).done).toMatchObject({ failure: { reason: "mesh_failed", detail: "no engine" } });
  });

  it("refuses at once: the demo, nothing to see, a full project", () => {
    const demo = rig({ connect: null });
    expect(demo.session.getState().available).toBe(false);
    expect(demo.session.start(request)).toMatchObject({ ok: false, failure: { reason: "not_here" } });
    expect(rig({ doc: docWith([{ id: "b1", visible: false }]) }).session.start(request)).toMatchObject({ ok: false, failure: { reason: "nothing_visible" } });
    const full = rig();
    for (let i = 0; i < MAX_PROJECT_PICTURES; i++) full.pictures.add({ checksum: String(i).padStart(64, "0"), bytes: new Uint8Array(1) } as never);
    expect(full.session.start(request)).toMatchObject({ ok: false, failure: { reason: "project_full", limit: { what: "pictureCount" } } });
    expect(full.program.starts).toBe(0);
    // Room for a small picture, but maybe not for a 4K one: that is said before it is calculated.
    const nearly = rig();
    nearly.pictures.add({ checksum: "a".repeat(64), bytes: { byteLength: MAX_PICTURE_BYTES } } as never);
    nearly.pictures.add({ checksum: "b".repeat(64), bytes: { byteLength: MAX_PICTURES_BYTES - MAX_PICTURE_BYTES - 20 * 2 ** 20 } } as never);
    expect(nearly.session.start({ ...request, size: "4k" })).toMatchObject({ ok: false, failure: { reason: "project_full", limit: { what: "picturesBytes" } } });
    expect(nearly.session.start({ ...request, size: "fullHd" })).toMatchObject({ ok: true });
    expect(new Set(Object.values(RENDER_CODES)).size).toBe(12);
  });
});

it("reset ends the picture and the program, and starts a new one while the workspace is open", async () => {
  const r = rig();
  r.session.open();
  const { done } = begun(r.session.start(request));
  await rendering(r);
  r.session.reset();
  expect(await done).toEqual({ kind: "cancelled", checksum: null });
  expect(r.program.closed).toBe(1);
  await vi.waitFor(() => expect(r.session.getState().phase).toBe("idle"));
  expect(r.program.starts).toBe(2);
  // What the first program still says is about nothing any more.
  expect(r.session.getState().failure).toBeNull();
});

it("changeRenderSetup is one commit, or none when nothing is different, and takes a value away with null", () => {
  const { store } = rig();
  expect(changeRenderSetup(store, { mood: "dark", focalLength: 85 })).toBe(true);
  expect(changeRenderSetup(store, { mood: "dark" })).toBe(false);
  expect(changeRenderSetup(store, { focalLength: null })).toBe(true);
  expect(store.getSnapshot().render).toEqual({ ...DEFAULT_RENDER_SETUP, mood: "dark" });
  store.undo();
  store.undo();
  expect(store.getSnapshot().render).toBeUndefined();
  expect(store.canUndo).toBe(false);
});
