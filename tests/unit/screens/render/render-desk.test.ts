// What the render workspace shows: a new picture comes to the front, a finished one stays there only for who was watching, and what is measured and what is in no file yet.
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_RENDER_SETUP } from "../../../../app/src/document/render-setup.ts";
import { RenderDesk, tookKey, type RenderNote } from "../../../../app/src/screens/main/render/render-desk.ts";

const IDLE = { available: true, phase: "idle", job: null, failure: null, last: null, devices: [], program: null, sandbox: null };
const JOB = { id: 1, quality: "draft", sizeName: "small", size: { width: 1280, height: 720 }, part: 0, startedAt: 100 };

function rig() {
  let state: Record<string, unknown> = IDLE;
  let clock = 100;
  const session = new Set<() => void>(), shelf = new Set<() => void>(), there = new Set<string>();
  const on = (set: Set<() => void>) => (l: () => void) => (set.add(l), () => void set.delete(l));
  const desk = new RenderDesk({
    session: { getState: () => state, subscribe: on(session) } as never,
    pictures: { byChecksum: (c: string) => (there.has(c) ? {} : undefined), subscribe: on(shelf) } as never,
    now: () => clock,
  });
  const notes: RenderNote[] = [];
  desk.listenEnd((note) => notes.push(note));
  desk.connect();
  return {
    desk,
    notes,
    to: (patch: object, at = clock) => {
      clock = at;
      state = { ...state, ...patch };
      for (const l of session) l();
    },
    shelf: (...checksums: string[]) => {
      there.clear();
      for (const c of checksums) there.add(c);
      for (const l of shelf) l();
    },
  };
}
const run = (r: ReturnType<typeof rig>, part = 0.5) => {
  r.to({ phase: "preparing", job: JOB });
  r.to({ phase: "rendering", job: { ...JOB, part } }, 600);
};

describe("choices one after the other", () => {
  it("those that still wait are dropped with another project, and its own do not wait for the old ones", async () => {
    const { desk } = rig(), done: string[] = [];
    let go = (): void => undefined;
    desk.inTurn(() => new Promise<void>((r) => (go = r)).then(() => void done.push("running")));
    desk.inTurn(async () => void done.push("waiting"));
    await Promise.resolve();
    desk.reset();
    desk.inTurn(async () => void done.push("new"));
    await new Promise((r) => setTimeout(r));
    expect(done).toEqual(["new"]);
    go();
    await new Promise((r) => setTimeout(r));
    expect(done).toEqual(["new", "running"]);
  });
});

describe("the desk of the render workspace", () => {
  it("shows the picture while it is made and when it is done, and knows how long it took", () => {
    const r = rig();
    run(r);
    expect(r.desk.getState()).toMatchObject({ shown: { kind: "job" }, endsAt: null });
    r.shelf("a");
    r.to({ phase: "idle", job: null, last: { job: 1, kind: "done", checksum: "a" } }, 4100);
    const { shown, took, unsaved, endsAt } = r.desk.getState();
    expect([shown, took.get(tookKey("draft", "small")), [...unsaved], endsAt]).toEqual([{ kind: "picture", checksum: "a" }, 4000, ["a"], null]);
    expect(r.notes).toEqual(["ready"]);
    r.desk.saved();
    expect(r.desk.getState().unsaved.size).toBe(0);
    // Deleted, or taken back by another project: the model is there.
    r.shelf();
    expect(r.desk.getState().shown).toBeNull();
  });

  it("leaves the screen alone when one looks at the model meanwhile", () => {
    const r = rig();
    run(r);
    r.desk.show(null);
    r.to({ phase: "idle", job: null, last: { job: 1, kind: "done", checksum: "a" } });
    expect(r.desk.getState().shown).toBeNull();
  });

  it("a cancelled picture keeps how far it was and measures no time; without a picture the model is back", () => {
    const r = rig();
    run(r, 0.426);
    r.shelf("a");
    r.to({ phase: "idle", job: null, last: { job: 1, kind: "cancelled", checksum: "a" } });
    expect(r.desk.getState().stoppedAt.get("a")).toBe(42);
    expect(r.desk.getState().took.size).toBe(0);
    r.to({ phase: "preparing", job: { ...JOB, id: 2 } });
    r.to({ phase: "idle", job: null, last: { job: 2, kind: "cancelled", checksum: null } });
    expect(r.desk.getState().shown).toBeNull();
    expect(r.notes).toEqual(["cancelled", "cancelledEmpty"]);
  });

  it("a failure comes to the front and goes when it is dismissed", () => {
    const r = rig();
    run(r);
    r.to({ phase: "idle", job: null, failure: { reason: "memory", smaller: "small" }, last: { job: 1, kind: "failed", checksum: null } });
    expect(r.desk.getState().shown).toEqual({ kind: "failure" });
    expect(r.notes).toEqual(["failed"]);
    r.to({ failure: null });
    expect(r.desk.getState().shown).toBeNull();
  });

  it("a dragged slider shows the model; leaving ends menus and drags", () => {
    const r = rig();
    const heard = vi.fn<() => void>();
    r.desk.subscribe(heard);
    r.shelf("a");
    r.desk.show({ kind: "picture", checksum: "a" });
    r.desk.preview({ ...DEFAULT_RENDER_SETUP, warmth: 20 });
    expect(r.desk.getState()).toMatchObject({ shown: null, draft: { warmth: 20 } });
    r.desk.toggleMenu("quality");
    r.desk.leave();
    expect(r.desk.getState()).toMatchObject({ menu: null, draft: null });
    expect(heard).toHaveBeenCalled();
  });
});
