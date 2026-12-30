// The computer stays awake exactly as long as a picture is being calculated, whatever ends it. The program is replaced, so every ending can be brought about.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RENDER_PROTOCOL_VERSION } from "../../../app/src/render/generated/protocol.ts";
import { RenderHost } from "../../../desktop/src/render-host.ts";
import { StayAwake } from "../../../desktop/src/stay-awake.ts";

const { killed, programs } = vi.hoisted(() => ({ killed: vi.fn<() => void>(), programs: [] as { onMessage: (header: string, payload: null) => void; onExit: (info: object) => void }[] }));
vi.mock("../../../desktop/src/native-transport.ts", () => ({
  NativeTransport: class {
    onMessage = (): void => {};
    onExit = (): void => {};
    diagnostics = "";
    constructor() {
      programs.push(this);
    }
    async start(): Promise<void> {}
    send(): void {}
    kill = killed;
  },
}));

const active = new Set<number>();
let begun = 0, most = 0;
const blocker = {
  start: vi.fn<(type: string) => number>(() => {
    active.add(++begun);
    most = Math.max(most, active.size);
    return begun;
  }),
  stop: vi.fn<(id: number) => void>((id) => {
    if (!active.delete(id)) throw new Error(`stopped twice: ${id}`);
  }),
};
beforeEach(() => {
  active.clear();
  programs.length = begun = most = 0;
  vi.clearAllMocks();
});

async function hosted(awake = new StayAwake(blocker), occupied = false) {
  let fromPage: (message: unknown) => void = () => {}, closed = (): void => {};
  const host = new RenderHost({
    locate: () => ({ ok: true, exe: "picture", source: "test", launcher: null }),
    packaged: false,
    awake,
    occupied: () => occupied,
    cancelGraceMs: 10,
    pingIntervalMs: 5,
    pingTimeoutMs: 40,
    closeDelayMs: 0,
    createChannel: () => ({
      host: { postMessage: () => {}, onMessage: (h) => (fromPage = h), onClose: (h) => (closed = h), start: () => {}, close: () => {} },
      deliver: () => {},
    }),
  });
  await host.start();
  const program = programs.at(-1)!;
  const says = (message: object): void => program.onMessage(JSON.stringify(message), null);
  const page = (message: object): void => fromPage({ kind: "msg", header: JSON.stringify(message), payload: null });
  says({ type: "ready", protocolVersion: RENDER_PROTOCOL_VERSION, program: "stand-in", version: "1", revision: "1", devices: [{ id: "cpu", kind: "cpu", name: "Processor", usable: true }] });
  const render = (job: number): void => page({ type: "render", job, scene: 1, size: { width: 64, height: 64 }, samples: 4, noiseThreshold: 0, seconds: 0, denoise: false });
  return { host, says, page, render, closePort: () => closed(), closePage: () => fromPage({ kind: "close" }), nonsense: () => fromPage(5), exit: (code: number) => program.onExit({ kind: "exit", code, message: "gone" }) };
}
const result = (job: number): object => ({ type: "result", job, size: { width: 64, height: 64 }, samples: 4, seconds: 1, end: "samples", device: "Processor", pixels: { offset: 0, byteLength: 64 * 64 * 4 } });
type Hosted = Awaited<ReturnType<typeof hosted>>;

describe("the computer stays awake while a picture is being calculated", () => {
  it("not for a picture that is refused because something else is calculated", async () => {
    const h = await hosted(undefined, true);
    h.render(1);
    expect([h.host.rendering, active.size]).toEqual([false, 0]);
    h.host.kill();
    const free = await hosted();
    free.render(1);
    expect([free.host.rendering, active.size]).toEqual([true, 1]);
    free.host.kill();
    expect(free.host.rendering).toBe(false);
  });

  it("not before the picture, and only the computer, not the screen", async () => {
    const h = await hosted();
    expect(blocker.start).not.toHaveBeenCalled();
    h.render(1);
    expect(blocker.start.mock.calls).toEqual([["prevent-app-suspension"]]);
    expect(active.size).toBe(1);
    h.host.kill();
  });

  it.each<[string, (h: Hosted) => void, "goes on"?]>([
    ["cancelled", (h) => (h.page({ type: "cancel", job: 1 }), h.says({ type: "cancelled", job: 1, samples: 0 })), "goes on"],
    ["a cancel nobody answers", (h) => h.page({ type: "cancel", job: 1 })],
    ["an error of the picture", (h) => h.says({ type: "error", code: "internal", message: "no", job: 1 }), "goes on"],
    ["an error that names nothing", (h) => h.says({ type: "error", code: "bad_message", message: "no" }), "goes on"],
    ["a crash", (h) => h.exit(3)],
    ["no memory left", (h) => h.exit(20)],
    ["a program that hangs", () => {}],
    ["a program that says something else", (h) => h.says({ type: "nonsense" })],
    ["a page that sends nonsense", (h) => h.nonsense()],
    ["the page is done with it", (h) => h.closePage()],
    ["the port closes: the page crashed or its window closed", (h) => h.closePort()],
    ["the window goes away or the program quits", (h) => h.host.kill()],
    ["another start", (h) => void h.host.start()],
  ])("%s: it may sleep again", async (_name, ending, program) => {
    const h = await hosted();
    h.render(1);
    expect(active.size).toBe(1);
    ending(h);
    await vi.waitFor(() => expect(active.size).toBe(0));
    expect(killed).toHaveBeenCalledTimes(program ? 0 : 1);
    h.host.kill();
    expect(blocker.stop).toHaveBeenCalledTimes(1);
  });

  it("done: it may sleep again, and the next picture keeps it awake anew", async () => {
    const h = await hosted();
    for (const job of [1, 2]) {
      h.render(job);
      expect(active.size).toBe(1);
      programs.at(-1)!.onMessage(JSON.stringify(result(job)), new ArrayBuffer(64 * 64 * 4) as never);
      expect(active.size).toBe(0);
    }
    expect(blocker.start).toHaveBeenCalledTimes(2);
    h.host.kill();
  });

  it("two windows need one request, until the last of them is done", async () => {
    const awake = new StayAwake(blocker);
    const a = await hosted(awake), b = await hosted(awake);
    a.render(1);
    b.render(1);
    a.host.kill();
    expect(active.size).toBe(1);
    b.host.kill();
    expect([active.size, most, blocker.start.mock.calls.length]).toEqual([0, 1, 1]);
  });
});
