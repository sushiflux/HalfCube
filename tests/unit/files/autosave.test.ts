// The autosave scheduler (app/src/files/autosave.ts) with fake timers: when it writes, when it must not, and when it deletes.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AutosaveScheduler, type AutosaveOptions, type AutosaveOutcome } from "../../../app/src/files/autosave.ts";
import type { FileError } from "../../../app/src/files/types.ts";

const SEC = 1000;
const START = 1_000_000;
const fileError: FileError = { code: "HC-FILE-020", systemCode: "ENOSPC", systemText: "no space left on device", path: "" };

function setup(overrides: Partial<AutosaveOptions> = {}) {
  const doc = { dirty: false };
  const writes: number[] = [];
  const discards: number[] = [];
  const gates: Array<(outcome: AutosaveOutcome) => void> = [];
  let outcomes: Array<AutosaveOutcome | "gate" | Error> = [];
  const options: AutosaveOptions = {
    isDirty: () => doc.dirty,
    write: () => {
      writes.push(Date.now());
      const next = outcomes.shift() ?? { ok: true };
      if (next === "gate") return new Promise<AutosaveOutcome>((resolve) => gates.push(resolve));
      if (next instanceof Error) return Promise.reject(next);
      return Promise.resolve(next);
    },
    discard: async () => {
      discards.push(Date.now());
    },
    ...overrides,
  };
  const scheduler = new AutosaveScheduler(options);
  /** A change of the document: dirty from now on. */
  const change = () => {
    doc.dirty = true;
    scheduler.notify();
  };
  const clean = () => {
    doc.dirty = false;
    scheduler.notify();
  };
  return {
    scheduler,
    doc,
    writes,
    discards,
    gates,
    change,
    clean,
    script: (...list: Array<AutosaveOutcome | "gate" | Error>) => {
      outcomes = list;
    },
  };
}

describe("autosave scheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: START });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("an entry that exists already (restored backup, id kept across a reload) is deleted when the document becomes clean, without a write of ours", async () => {
    const t = setup({ entryExists: true });
    t.change();
    t.clean(); // saved before the first write
    await vi.advanceTimersByTimeAsync(0);
    expect(t.writes).toHaveLength(0);
    expect(t.discards).toHaveLength(1);
  });

  it("without that knowledge a clean document deletes nothing (no entry of ours)", async () => {
    const t = setup();
    t.change();
    t.clean();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.discards).toHaveLength(0);
  });

  it("never writes a clean document", async () => {
    const t = setup();
    t.scheduler.notify();
    await vi.advanceTimersByTimeAsync(5 * 60 * SEC);
    expect(t.writes).toHaveLength(0);
    expect(t.discards).toHaveLength(0);
    expect(t.scheduler.getState().status).toBe("idle");
  });

  it("writes after 3 seconds of quiet", async () => {
    const t = setup();
    t.change();
    expect(t.scheduler.getState().status).toBe("waiting");
    await vi.advanceTimersByTimeAsync(2999);
    expect(t.writes).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.writes).toHaveLength(1);
    expect(t.scheduler.getState()).toMatchObject({ status: "idle", lastError: null });
    expect(t.scheduler.getState().lastSuccessAt).toBe(START + 3 * SEC);
  });

  it("every change restarts the quiet wait", async () => {
    const t = setup();
    t.change();
    await vi.advanceTimersByTimeAsync(2 * SEC);
    t.change();
    await vi.advanceTimersByTimeAsync(2 * SEC);
    expect(t.writes).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1 * SEC);
    expect(t.writes).toEqual([START + 5 * SEC]);
  });

  it("writes at the latest 60 seconds after the first unsaved change when the user never pauses", async () => {
    const t = setup();
    t.change();
    for (let i = 0; i < 59; i++) {
      await vi.advanceTimersByTimeAsync(SEC);
      t.change(); // one change per second, never 3 s of quiet
    }
    expect(t.writes).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(SEC);
    expect(t.writes).toEqual([START + 60 * SEC]);
  });

  it("the next maximum wait counts from the first change after a write started", async () => {
    const t = setup();
    t.change();
    for (let i = 0; i < 59; i++) {
      await vi.advanceTimersByTimeAsync(SEC);
      t.change();
    }
    await vi.advanceTimersByTimeAsync(SEC); // the write at 60 s
    expect(t.writes).toHaveLength(1);
    t.change(); // first change after that write, at 60 s
    for (let i = 0; i < 59; i++) {
      await vi.advanceTimersByTimeAsync(SEC);
      t.change();
    }
    expect(t.writes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(SEC);
    expect(t.writes).toEqual([START + 60 * SEC, START + 120 * SEC]);
  });

  it("one write at a time: a change during a write waits for it, then follows the normal rules", async () => {
    const t = setup();
    t.script("gate", { ok: true });
    t.change();
    await vi.advanceTimersByTimeAsync(3 * SEC);
    expect(t.writes).toHaveLength(1);
    expect(t.scheduler.getState().status).toBe("writing");
    await vi.advanceTimersByTimeAsync(10 * SEC);
    t.change(); // during the write
    await vi.advanceTimersByTimeAsync(10 * SEC);
    expect(t.writes).toHaveLength(1); // still the first one
    t.gates[0]?.({ ok: true });
    // The change was 10 s ago, so the quiet time has passed: the next write follows at once.
    await vi.advanceTimersByTimeAsync(0);
    expect(t.writes).toHaveLength(2);
  });

  it("a change shortly before the write ends gets its own 3 seconds of quiet", async () => {
    const t = setup();
    t.script("gate", { ok: true });
    t.change();
    await vi.advanceTimersByTimeAsync(3 * SEC);
    await vi.advanceTimersByTimeAsync(5 * SEC);
    t.change();
    await vi.advanceTimersByTimeAsync(SEC);
    t.gates[0]?.({ ok: true });
    await vi.advanceTimersByTimeAsync(1999);
    expect(t.writes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.writes).toHaveLength(2);
  });

  it("a change that is undone before the timer fires writes nothing and deletes nothing when there is no entry", async () => {
    const t = setup();
    t.change();
    await vi.advanceTimersByTimeAsync(SEC);
    t.clean();
    await vi.advanceTimersByTimeAsync(60 * SEC);
    expect(t.writes).toHaveLength(0);
    expect(t.discards).toHaveLength(0);
    expect(t.scheduler.getState().status).toBe("idle");
  });

  it("deletes the entry when the document becomes clean (saved), and only once", async () => {
    const t = setup();
    t.change();
    await vi.advanceTimersByTimeAsync(3 * SEC);
    expect(t.writes).toHaveLength(1);
    t.clean();
    t.clean();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.discards).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(60 * SEC);
    expect(t.writes).toHaveLength(1);
    expect(t.discards).toHaveLength(1);
  });

  it("a save while a write runs: the entry is deleted after the write has finished", async () => {
    const t = setup();
    t.script("gate");
    t.change();
    await vi.advanceTimersByTimeAsync(3 * SEC);
    t.clean();
    await vi.advanceTimersByTimeAsync(SEC);
    expect(t.discards).toHaveLength(0);
    t.gates[0]?.({ ok: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(t.discards).toHaveLength(1);
  });

  it("a change right after the entry was deleted writes a new one after the deletion", async () => {
    const order: string[] = [];
    const t = setup({
      write: async () => {
        order.push("write");
        return { ok: true };
      },
      discard: async () => {
        order.push("discard");
        await new Promise((resolve) => setTimeout(resolve, 100));
        order.push("discarded");
      },
    });
    t.change();
    await vi.advanceTimersByTimeAsync(3 * SEC);
    t.clean();
    t.change();
    await vi.advanceTimersByTimeAsync(3 * SEC + 200);
    expect(order).toEqual(["write", "discard", "discarded", "write"]);
  });

  it("a failed write shows the error, keeps the changes unwritten and tries again after 60 seconds without a new change", async () => {
    const t = setup();
    t.script({ ok: false, error: fileError }, { ok: true });
    t.change();
    await vi.advanceTimersByTimeAsync(3 * SEC);
    expect(t.writes).toHaveLength(1);
    expect(t.scheduler.getState().lastError).toEqual(fileError);
    expect(t.scheduler.getState().lastSuccessAt).toBeNull();
    await vi.advanceTimersByTimeAsync(59 * SEC);
    expect(t.writes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(SEC);
    expect(t.writes).toHaveLength(2);
    expect(t.scheduler.getState().lastError).toBeNull();
    expect(t.scheduler.getState().lastSuccessAt).not.toBeNull();
  });

  it("after a failure further changes do not retry sooner than 60 seconds", async () => {
    const t = setup();
    t.script({ ok: false, error: fileError });
    t.change();
    await vi.advanceTimersByTimeAsync(3 * SEC);
    for (let i = 0; i < 30; i++) {
      await vi.advanceTimersByTimeAsync(SEC);
      t.change();
    }
    expect(t.writes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(30 * SEC);
    expect(t.writes).toHaveLength(2);
  });

  it("a thrown error becomes HC-FILE-020 with its system code and text", async () => {
    const t = setup();
    t.script(Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" }));
    t.change();
    await vi.advanceTimersByTimeAsync(3 * SEC);
    expect(t.scheduler.getState().lastError).toMatchObject({ code: "HC-FILE-020", systemCode: "EPERM", systemText: "EPERM: operation not permitted" });
  });

  it("a document that became clean forgets the error", async () => {
    const t = setup();
    t.script({ ok: false, error: fileError });
    t.change();
    await vi.advanceTimersByTimeAsync(3 * SEC);
    expect(t.scheduler.getState().lastError).not.toBeNull();
    t.clean();
    expect(t.scheduler.getState().lastError).toBeNull();
    await vi.advanceTimersByTimeAsync(120 * SEC);
    expect(t.writes).toHaveLength(1);
  });

  it("a failed discard is logged and does not break the scheduler", async () => {
    const log = vi.fn<(line: string) => void>();
    const t = setup({ discard: () => Promise.reject(new Error("EBUSY")), log });
    t.change();
    await vi.advanceTimersByTimeAsync(3 * SEC);
    t.clean();
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("EBUSY"));
    t.change();
    await vi.advanceTimersByTimeAsync(3 * SEC);
    expect(t.writes).toHaveLength(2);
  });

  it("publishes state changes to subscribers and keeps the same object while nothing changes", async () => {
    const t = setup();
    const seen: string[] = [];
    const off = t.scheduler.subscribe(() => seen.push(t.scheduler.getState().status));
    const first = t.scheduler.getState();
    t.scheduler.notify();
    expect(t.scheduler.getState()).toBe(first);
    t.change();
    t.change();
    expect(seen).toEqual(["waiting"]);
    await vi.advanceTimersByTimeAsync(3 * SEC);
    expect(seen).toEqual(["waiting", "writing", "idle"]);
    off();
    t.change();
    expect(seen).toHaveLength(3);
  });

  it("dispose stops the waiting and later calls", async () => {
    const t = setup();
    t.change();
    t.scheduler.dispose();
    await vi.advanceTimersByTimeAsync(2 * 60 * SEC);
    t.change();
    await vi.advanceTimersByTimeAsync(2 * 60 * SEC);
    expect(t.writes).toHaveLength(0);
  });

  it("after a large backup the next one waits in proportion to its size, at most a minute; a small one changes nothing", async () => {
    const t = setup();
    const MB = 1024 * 1024;
    t.script({ ok: true, bytes: 48 * MB }, { ok: true, bytes: 240 * MB }, { ok: true, bytes: MB });
    t.change();
    await vi.advanceTimersByTimeAsync(3 * SEC);
    expect(t.writes).toHaveLength(1);
    t.change();
    await vi.advanceTimersByTimeAsync(19 * SEC);
    expect(t.writes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1 * SEC);
    expect(t.writes).toHaveLength(2);
    t.change();
    await vi.advanceTimersByTimeAsync(59 * SEC);
    expect(t.writes).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1 * SEC);
    expect(t.writes).toHaveLength(3);
    // That one was small: three seconds after the next change it goes on as usual.
    t.change();
    await vi.advanceTimersByTimeAsync(3 * SEC);
    expect(t.writes).toHaveLength(4);
  });

  it("a small document whose write had to wait six seconds is written again three seconds after the next change, not a minute later", async () => {
    const t = setup();
    t.script("gate");
    t.change();
    await vi.advanceTimersByTimeAsync(3 * SEC);
    await vi.advanceTimersByTimeAsync(6 * SEC);
    t.gates[0]!({ ok: true, bytes: 4000 });
    await vi.advanceTimersByTimeAsync(0);
    t.change();
    await vi.advanceTimersByTimeAsync(3 * SEC);
    expect(t.writes).toHaveLength(2);
  });

  it("a write that was not possible yet is tried again after the quiet time, a failed one after the retry time", async () => {
    const t = setup();
    const error = { code: "HC-FILE-020" as const, systemCode: "", systemText: "", path: "" };
    t.script({ ok: false, error, soon: true }, { ok: false, error });
    t.change();
    await vi.advanceTimersByTimeAsync(3 * SEC);
    expect(t.writes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(3 * SEC);
    expect(t.writes).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(59 * SEC);
    expect(t.writes).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1 * SEC);
    expect(t.writes).toHaveLength(3);
  });

  it("uses the intervals it is given", async () => {
    const t = setup({ quietMs: 100, maxWaitMs: 1000, retryMs: 500 });
    t.change();
    await vi.advanceTimersByTimeAsync(100);
    expect(t.writes).toHaveLength(1);
  });
});
