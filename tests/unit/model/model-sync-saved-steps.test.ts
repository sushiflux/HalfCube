// ModelSync and the steps kept for the next opening of a document: when it asks for them (before the first request of a document on an engine)
// and when it has them saved (enough was computed and nothing is going on).
import { describe, expect, it } from "vitest";
import type { CommandInput, Reply } from "../../../app/src/engine/client.ts";
import type { WatchdogClock } from "../../../app/src/engine/watchdog.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { ModelSync, SAVE_STEPS_AFTER_MS, SAVE_STEPS_IDLE_MS } from "../../../app/src/model/model-sync.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const doc = (documentId: string): HalfCubeDocument => ({ ...document(rectangle(3)), documentId });
const renamed = (name: string) => (d: HalfCubeDocument): HalfCubeDocument => ({ ...d, timeline: d.timeline.map((f, i) => (i === 0 ? { ...f, name } : f)) });

function rig(first: HalfCubeDocument) {
  const said: string[] = [];
  const answers: { command: { revision: number; purpose: "commit" | "preview" }; resolve: (r: Reply<"model.sync">) => void }[] = [];
  const ready = new Set<() => void>();
  const timers = new Map<number, { at: number; run: () => void }>();
  let now = 0;
  let nextTimer = 0;
  const clock: WatchdogClock = {
    now: () => now,
    setTimer: (run, ms) => (timers.set(++nextTimer, { at: now + ms, run }), nextTimer),
    clearTimer: (h) => void timers.delete(h as number),
  };
  const link: EngineLink = {
    isReady: () => true,
    onReady: (l) => (ready.add(l), () => ready.delete(l)),
    request: ((command: CommandInput & { revision: number; purpose: "commit" | "preview" }) => {
      said.push(`sync ${command.purpose}`);
      return { id: answers.length + 1, reply: new Promise((resolve) => answers.push({ command, resolve })) };
    }) as unknown as EngineLink["request"],
    cancel: () => undefined,
    loadSteps: (id, accuracy) => void said.push(`load ${id} ${accuracy}`),
    saveSteps: (id, accuracy) => void said.push(`save ${id} ${accuracy}`),
  };
  const store = new DocumentStore(first);
  const sync = new ModelSync(link, store, { clock });
  return {
    store,
    sync,
    said,
    restart: () => ready.forEach((l) => l()),
    pass(ms: number) {
      now += ms;
      for (const [id, t] of [...timers]) if (t.at <= now && timers.delete(id)) t.run();
    },
    /** Answers the last request: one step that took so long, from the cache or not. */
    async answer(ms: number, cached = false) {
      const { command, resolve } = answers.at(-1)!;
      resolve({
        message: {
          type: "modelResult", replyTo: answers.length, revision: command.revision, purpose: command.purpose, outcome: "ok",
          steps: [{ featureId: "f1", state: "ok", cached, ms }], bodies: [], timings: { rebuildMs: ms, meshMs: 0, encodeMs: 0, totalMs: ms },
        },
        payload: null,
      });
      await flush();
    },
  };
}

const SLOW = SAVE_STEPS_AFTER_MS;

describe("ModelSync and the saved steps", () => {
  it("asks for them before the first request of a document, once, and again for another document or a new engine", async () => {
    const r = rig(doc("a"));
    expect(r.said).toEqual(["load a normal", "sync commit"]);
    await r.answer(1);
    r.store.commit(renamed("x"));
    await r.answer(1);
    expect(r.said.filter((s) => s.startsWith("load"))).toEqual(["load a normal"]);
    r.store.load(doc("b"));
    expect(r.said.slice(-2)).toEqual(["load b normal", "sync commit"]);
    await r.answer(1);
    r.restart();
    expect(r.said.slice(-2)).toEqual(["load b normal", "sync commit"]);
    r.sync.dispose();
  });

  it("saves after an expensive rebuild, when nothing came for a while, and only once", async () => {
    const r = rig(doc("a"));
    await r.answer(SLOW);
    r.pass(SAVE_STEPS_IDLE_MS - 1);
    expect(r.said).not.toContain("save a normal");
    r.pass(1);
    r.pass(SAVE_STEPS_IDLE_MS * 10);
    expect(r.said.filter((s) => s.startsWith("save"))).toEqual(["save a normal"]);
    r.sync.dispose();
  });

  it("does not save what was quick or came from the cache, but small changes add up", async () => {
    const r = rig(doc("a"));
    await r.answer(SLOW * 20, true);
    r.pass(SAVE_STEPS_IDLE_MS * 2);
    for (const name of ["x", "y"]) {
      expect(r.said).not.toContain("save a normal");
      r.store.commit(renamed(name));
      await r.answer(SLOW / 2);
      r.pass(SAVE_STEPS_IDLE_MS);
    }
    expect(r.said.at(-1)).toBe("save a normal");
    r.sync.dispose();
  });

  it("waits while a request runs or a dialog previews, and forgets the work of a document that was closed", async () => {
    const r = rig(doc("a"));
    await r.answer(SLOW);
    r.store.commit(renamed("x"));
    r.pass(SAVE_STEPS_IDLE_MS);
    expect(r.said).not.toContain("save a normal");
    await r.answer(1);
    void r.sync.setPreview({ build: (d) => d, features: [] });
    await r.answer(1);
    r.pass(SAVE_STEPS_IDLE_MS);
    expect(r.said).not.toContain("save a normal");
    void r.sync.clearPreview();
    await r.answer(1);
    r.store.load(doc("b"));
    await r.answer(1);
    r.pass(SAVE_STEPS_IDLE_MS * 2);
    expect(r.said.filter((s) => s.startsWith("save"))).toEqual([]);
    r.sync.dispose();
  });

  it("saves after the preview ended", async () => {
    const r = rig(doc("a"));
    void r.sync.setPreview({ build: (d) => d, features: [] });
    await r.answer(1);
    await r.answer(SLOW);
    void r.sync.clearPreview();
    await r.answer(1);
    r.pass(SAVE_STEPS_IDLE_MS);
    expect(r.said.at(-1)).toBe("save a normal");
    r.sync.dispose();
  });

  it("saves nothing after it was disposed", async () => {
    const r = rig(doc("a"));
    await r.answer(SLOW);
    r.sync.dispose();
    r.pass(SAVE_STEPS_IDLE_MS);
    expect(r.said).not.toContain("save a normal");
  });
});
