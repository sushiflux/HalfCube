// The whole way with the real sandbox launcher and the stand-in program: page session -> main-process host -> sandbox -> picture, and everything that can
// go wrong on it. What is drawn lies where the 3D view shows it.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { MessageChannel as NodeMessageChannel, type MessagePort as NodePort } from "node:worker_threads";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_RENDER_SETUP, withRenderSetup } from "../../../app/src/document/render-setup.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { FromRenderHost } from "../../../app/src/render/bridge.ts";
import { speak, type RenderConnect } from "../../../app/src/render/connection.ts";
import { MAX_RENDER_HEADER_BYTES } from "../../../app/src/render/generated/protocol.ts";
import { ProjectPictures } from "../../../app/src/render/pictures.ts";
import { RenderSession, type LivePicture, type RenderRequest, type RenderStart } from "../../../app/src/render/session.ts";
import { DEFAULT_FOV_Y, defaultView, poseOfView, withProjection, worldToScreen, type Lens } from "../../../app/src/viewport/camera.ts";
import { RenderHost, type RenderHostOptions } from "../../../desktop/src/render-host.ts";
import type { RenderLocation } from "../../../desktop/src/render-path.ts";
import { describeUnless, nativeTestingExe } from "../engine/helpers/builds.ts";
import { processAlive } from "../engine/helpers/harness.ts";
import { boxView, docWith, modelView } from "./helpers.ts";

const folder = join(dirname(dirname(nativeTestingExe)), "render-standin-tests");
const exe = join(folder, "halfcube-render.exe"), launcher = join(folder, "halfcube-engine-sandbox.exe");
const skip = process.platform !== "win32" || !existsSync(exe) || !existsSync(launcher) ? `stand-in picture program missing (${exe})` : false;
const located: RenderLocation = { ok: true, exe, source: "stand-in", launcher: { exe: launcher, args: ["--program=render", "--memory-mb=2048"] } };

const hosts: RenderHost[] = [];
const channels: NodeMessageChannel[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.kill();
  for (const { port1, port2 } of channels.splice(0)) [port1, port2].forEach((p) => p.close());
  delete process.env.HALFCUBE_TEST_RENDER;
});

function hosted(options: Partial<RenderHostOptions> = {}) {
  let delivered: NodePort | null = null;
  const log: string[] = [];
  const host = new RenderHost({
    locate: () => located,
    packaged: false,
    log: (line) => log.push(line),
    createChannel: () => {
      const channel = new NodeMessageChannel();
      channels.push(channel);
      const { port1 } = channel;
      return {
        host: {
          postMessage: (m) => port1.postMessage(m),
          onMessage: (handler) => port1.on("message", handler),
          onClose: (handler) => port1.on("close", handler),
          start: () => port1.start(),
          close: () => port1.close(),
        },
        deliver: () => (delivered = channel.port2),
      };
    },
    ...options,
  });
  hosts.push(host);
  const connect: RenderConnect = async (events) => {
    const started = await host.start();
    if (!started.ok) return started;
    return { ok: true, connection: speak(delivered as unknown as MessagePort, events) };
  };
  return { host, connect, log, port: () => delivered! };
}

const lens: Lens = { width: 1280, height: 720, fovY: DEFAULT_FOV_Y };
// From below, where no ground is in the way: what is opaque is the body.
const view = { ...defaultView(), target: [20, 20, 10] as [number, number, number], elevation: -0.5, azimuth: 0.6, distance: 160 };
const request: RenderRequest = { quality: "draft", size: "small", pose: poseOfView(view, lens) };
const block = boxView("b1", [0, 0, 0], [40, 40, 20], { kind: "mesh" } as never);

function sessionOf(connect: RenderConnect, doc: HalfCubeDocument = docWith([{ id: "b1" }])) {
  const store = new DocumentStore(doc);
  const pictures = new ProjectPictures();
  const session = new RenderSession({ store, view: () => modelView(block), analysis: { request: () => Promise.reject(new Error("no engine")) } as never, pictures, connect });
  return { store, pictures, session };
}
const begun = (start: RenderStart) => {
  if (!start.ok) throw new Error(JSON.stringify(start));
  return start;
};

/** The box of what is opaque, in pixels: left, top, right, bottom. */
function opaque({ width, height, pixels }: LivePicture): number[] {
  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (pixels[(y * width + x) * 4 + 3]! >= 128) {
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + 1);
      }
  return [left, top, right, bottom];
}

describeUnless(skip, "the picture program with the real launcher", () => {
  it.each(["perspective", "orthographic"] as const)("draws the body where the 3D view shows it (%s), in the strictest sandbox", async (projection) => {
    const v = withProjection(view, projection);
    const h = hosted();
    const { session, pictures, store } = sessionOf(h.connect, withRenderSetup(docWith([{ id: "b1" }]), { ...DEFAULT_RENDER_SETUP, transparent: true }));
    let seen: LivePicture | null = null;
    const previews = new Set<number>();
    session.subscribe(() => {
      const picture = session.getState().job?.picture;
      if (picture) previews.add((seen = picture).samples);
    });
    session.open();
    expect(await begun(session.start({ ...request, pose: poseOfView(v, lens) })).done).toMatchObject({ kind: "done", checksum: expect.any(String) });
    expect(session.getState()).toMatchObject({ phase: "idle", failure: null, sandbox: "lpac", program: { name: "stand-in" } });
    expect(previews.size).toBeGreaterThan(1);
    const corners = [0, 40].flatMap((x) => [0, 40].flatMap((y) => [0, 20].map((z) => worldToScreen(v, lens, [x, y, z])!)));
    const wanted = [Math.min(...corners.map((c) => c.x)), Math.min(...corners.map((c) => c.y)), Math.max(...corners.map((c) => c.x)), Math.max(...corners.map((c) => c.y))];
    opaque(seen!).forEach((edge, i) => expect(Math.abs(edge - wanted[i]!)).toBeLessThanOrEqual(1.5));
    expect(pictures.list()).toHaveLength(1);
    expect(store.isDirty).toBe(true);
    const { pid } = h.host;
    expect(processAlive(pid!)).toBe(true);
    session.close();
    await vi.waitFor(() => expect(processAlive(pid!)).toBe(false), { timeout: 5000 });
  }, 60_000);

  it.each([["crash", "crashed"], ["memory", "memory"], ["memory-exit", "memory"]])("%s: is told as %s, and the next picture works", async (mode, reason) => {
    process.env.HALFCUBE_TEST_RENDER = mode;
    const h = hosted();
    const { session, pictures } = sessionOf(h.connect);
    expect(await begun(session.start(request)).done).toMatchObject({ kind: "failed", failure: { reason } });
    delete process.env.HALFCUBE_TEST_RENDER;
    expect(await begun(session.start(request)).done).toMatchObject({ kind: "done" });
    expect(pictures.list()).toHaveLength(1);
  }, 60_000);

  it("hang: a program that does not answer is ended", async () => {
    process.env.HALFCUBE_TEST_RENDER = "hang";
    const h = hosted({ pingIntervalMs: 50, pingTimeoutMs: 600 });
    const { session } = sessionOf(h.connect);
    expect(await begun(session.start(request)).done).toMatchObject({ kind: "failed", failure: { reason: "hang" } });
    expect(h.host.pid).toBeUndefined();
  }, 30_000);

  // "stubborn" calculates nothing and does not hear the cancel: there is nothing to keep.
  it.each(["slow", "stubborn"])("cancel (%s): the picture stops and what was seen stays; a program that does not stop is ended", async (mode) => {
    process.env.HALFCUBE_TEST_RENDER = mode;
    const h = hosted({ cancelGraceMs: 700 });
    const { session, pictures } = sessionOf(h.connect);
    session.open();
    const { done } = begun(session.start({ ...request, quality: "fine" }));
    await vi.waitFor(() => expect(mode === "slow" ? session.getState().job?.picture : session.getState().phase === "rendering").toBeTruthy(), { timeout: 20_000 });
    const { pid } = h.host;
    session.cancel();
    expect(await done).toMatchObject({ kind: "cancelled", checksum: pictures.list()[0]?.checksum ?? null });
    expect(pictures.list().map((p) => p.stopped)).toEqual(mode === "slow" ? [true] : []);
    expect(session.getState().failure).toBeNull();
    await vi.waitFor(() => expect(processAlive(pid!)).toBe(mode === "slow"), { timeout: 5000 });
  }, 60_000);

  it("an installed program takes no stand-in", async () => {
    const h = hosted({ packaged: true });
    const { session } = sessionOf(h.connect);
    expect(await begun(session.start(request)).done).toMatchObject({ kind: "failed", failure: { reason: "internal", detail: expect.stringContaining("stand-in") } });
  }, 30_000);

  it("the launcher starts no program but the two it knows, and no path", async () => {
    for (const program of ["cmd", "..\\halfcube-render", "C:\\Windows\\System32\\cmd.exe", ""]) {
      const h = hosted({ locate: () => ({ ok: true, exe, source: "stand-in", launcher: { exe: launcher, args: [`--program=${program}`, "--memory-mb=2048"] } }) });
      const { session } = sessionOf(h.connect);
      expect({ program, kind: (await begun(session.start(request)).done).kind }).toEqual({ program, kind: "failed" });
      expect(h.log.join("\n")).not.toContain("sandbox level");
    }
  }, 60_000);

  it.each<[string, unknown]>([
    ["no JSON", { kind: "msg", header: "{", payload: null }],
    ["a ping of its own", { kind: "msg", header: JSON.stringify({ type: "ping", id: 1 }), payload: null }],
    ["an unknown field", { kind: "msg", header: JSON.stringify({ type: "cancel", job: 1, path: "x" }), payload: null }],
    ["a header that is too long", { kind: "msg", header: " ".repeat(MAX_RENDER_HEADER_BYTES + 1), payload: null }],
    ["something that is no message", 5],
  ])("a page that sends %s: the program is ended", async (_name, message) => {
    const h = hosted({ closeDelayMs: 0 });
    expect(await h.host.start()).toMatchObject({ ok: true });
    const heard: FromRenderHost[] = [];
    h.port().on("message", (m: FromRenderHost) => heard.push(m));
    h.port().postMessage(message);
    await vi.waitFor(() => expect(heard.at(-1)).toMatchObject({ kind: "end", end: { reason: "protocol" } }), { timeout: 10_000 });
    expect(h.host.pid).toBeUndefined();
  }, 30_000);
});

describe("without the program", () => {
  it("a missing one is told as missing", async () => {
    const h = hosted({ locate: () => ({ ok: false, message: "not there", details: "looked" }) });
    const { session } = sessionOf(h.connect);
    expect(await begun(session.start(request)).done).toMatchObject({ kind: "failed", failure: { reason: "missing" } });
  });
});
