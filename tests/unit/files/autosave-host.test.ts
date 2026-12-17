// The autosave of the open document on its stores: the calm notice for a failed write (once, away when it works again, no
// notice while the engine is only away for a moment), and the retirement of the old entry when another document is opened.
import { describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { EngineNotRunningError } from "../../../app/src/engine/errors.ts";
import { AUTOSAVE_NOTICE_KEY, DocumentAutosave } from "../../../app/src/files/autosave-host.ts";
import { HistoryTooLong } from "../../../app/src/files/pack.ts";
import { MeshFilesPending } from "../../../app/src/files/backup-pack.ts";
import { NoticeStore } from "../../../app/src/files/notices.ts";
import { sessionIdentityStore } from "../../../app/src/files/host.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { edit, fakeBridge, newDoc } from "./flow-helpers.ts";

interface Timer {
  at: number;
  run: () => void;
}

/** A clock the test moves by hand; the scheduler's timers fire when it passes them. */
function clock() {
  let now = 0;
  const timers: Timer[] = [];
  return {
    now: () => now,
    timers: {
      setTimeout: (run: () => void, ms: number) => {
        const timer = { at: now + ms, run };
        timers.push(timer);
        return timer;
      },
      clearTimeout: (handle: unknown) => {
        const i = timers.indexOf(handle as Timer);
        if (i >= 0) timers.splice(i, 1);
      },
    },
    async advance(ms: number) {
      now += ms;
      for (const timer of timers.filter((x) => x.at <= now)) {
        timers.splice(timers.indexOf(timer), 1);
        timer.run();
      }
      for (let i = 0; i < 10; i++) await Promise.resolve();
    },
  };
}

function setup(pack: () => Promise<Uint8Array>) {
  const store = new DocumentStore(newDoc());
  const bridge = fakeBridge();
  const notices = new NoticeStore();
  const time = clock();
  const t = makeState("de").t;
  const autosave = new DocumentAutosave({
    store,
    recovery: bridge.recovery,
    engine: { pack },
    notices,
    getFile: () => ({ displayName: "Halter.hcube", token: "tok-1" }),
    text: () => ({ t, language: "de" as const }),
    scheduler: { now: time.now, timers: time.timers, quietMs: 3000, maxWaitMs: 60_000, retryMs: 60_000 },
  });
  return { store, bridge, notices, time, autosave };
}

describe("DocumentAutosave", () => {
  it("writes the entry of a changed document under its id with its name and token", async () => {
    const { store, bridge, time, autosave } = setup(async () => new Uint8Array([7]));
    autosave.start("doc-1");
    edit(store);
    await time.advance(3000);
    expect(bridge.recovery.write).toHaveBeenCalledTimes(1);
    expect(bridge.recovery.write.mock.calls[0]![0]).toMatchObject({ id: "doc-1", displayName: "Halter.hcube", token: "tok-1", bytes: new Uint8Array([7]) });
  });

  it("a failed write gives one calm notice (HC-FILE-020) with the cause, not one per attempt; it goes when a write works", async () => {
    let fail = true;
    const { store, bridge, notices, time, autosave } = setup(async () => {
      if (fail) throw Object.assign(new Error("no space left"), { code: "ENOSPC" });
      return new Uint8Array([1]);
    });
    autosave.start("doc-1");
    edit(store);
    await time.advance(3000);
    expect(notices.getNotices()).toHaveLength(1);
    const shown = notices.getNotices()[0]!;
    expect(shown).toMatchObject({ key: AUTOSAVE_NOTICE_KEY, code: "HC-FILE-020" });
    expect(shown.details.map((d) => d.text).join("\n")).toContain("ENOSPC");
    expect(shown.details[0]!.text).toContain("Strg+S");
    // The retry after a minute fails again: still one notice, and after the user closed it, none.
    notices.dismiss(AUTOSAVE_NOTICE_KEY);
    await time.advance(60_000);
    expect(notices.getNotices()).toHaveLength(0);
    fail = false;
    await time.advance(60_000);
    expect(bridge.recovery.write).toHaveBeenCalledTimes(1);
    // Cleared by the success: a later failure may speak again.
    fail = true;
    edit(store, "in");
    await time.advance(3000);
    expect(notices.getNotices()).toHaveLength(1);
  });

  it("a document too large for a project file: the notice names both sizes and says that saving fails too", async () => {
    const { store, bridge, notices, time, autosave } = setup(async () => {
      throw new HistoryTooLong(20_971_520);
    });
    autosave.start("doc-1");
    edit(store);
    await time.advance(3000);
    const shown = notices.getNotices()[0]!;
    expect(shown.code).toBe("HC-FILE-020");
    expect(shown.headline).toContain("zu groß");
    expect(shown.details[0]!.text).toContain("20 MiB");
    expect(shown.details[0]!.text).toContain("12 MiB");
    expect(bridge.recovery.write).not.toHaveBeenCalled();
  });

  it("the engine being away for a moment is no notice", async () => {
    const { store, notices, time, autosave } = setup(async () => {
      throw new EngineNotRunningError();
    });
    autosave.start("doc-1");
    edit(store);
    await time.advance(3000);
    expect(notices.getNotices()).toHaveLength(0);
  });

  it("a backup that has to wait for the engine or for mesh files is tried again after three seconds, without a notice", async () => {
    const reasons = [new EngineNotRunningError(), new MeshFilesPending()];
    const { store, bridge, notices, time, autosave } = setup(async () => {
      const reason = reasons.shift();
      if (reason) throw reason;
      return new Uint8Array([1]);
    });
    autosave.start("doc-1");
    edit(store);
    for (let i = 0; i < 3; i++) {
      expect(bridge.recovery.write).not.toHaveBeenCalled();
      await time.advance(3000);
      expect(notices.getNotices()).toHaveLength(0);
    }
    expect(bridge.recovery.write).toHaveBeenCalledTimes(1);
  });

  it("replacing the document deletes the old entry and starts one for the new id", async () => {
    const { store, bridge, time, autosave } = setup(async () => new Uint8Array([1]));
    autosave.start("doc-1");
    edit(store);
    await time.advance(3000);
    await autosave.replace("doc-2");
    expect(bridge.recovery.discard).toHaveBeenCalledWith("doc-1");
    store.load(newDoc("00000000-0000-4000-8000-0000000000cc"));
    edit(store);
    await time.advance(3000);
    expect(bridge.recovery.write.mock.calls.at(-1)![0]).toMatchObject({ id: "doc-2" });
  });

  it("a document that becomes clean deletes its entry", async () => {
    const { store, bridge, time, autosave } = setup(async () => new Uint8Array([1]));
    autosave.start("doc-1");
    edit(store);
    await time.advance(3000);
    store.markSaved();
    await time.advance(0);
    expect(bridge.recovery.discard).toHaveBeenCalledWith("doc-1");
  });

  it("a document with an entry on disk already (restored, or kept across a reload) deletes it when it is saved before any write", async () => {
    const { store, bridge, time, autosave } = setup(async () => new Uint8Array([1]));
    store.markUnsaved();
    autosave.start("restored", true);
    store.markSaved();
    await time.advance(0);
    expect(bridge.recovery.write).not.toHaveBeenCalled();
    expect(bridge.recovery.discard).toHaveBeenCalledWith("restored");
  });

  it("replace() with entryExists carries the knowledge into the new scheduler", async () => {
    const { store, bridge, time, autosave } = setup(async () => new Uint8Array([1]));
    autosave.start("doc-1");
    await autosave.replace("restored", { entryExists: true });
    store.markUnsaved();
    store.markSaved();
    await time.advance(0);
    expect(bridge.recovery.discard).toHaveBeenCalledWith("restored");
  });

  it("a restored document (unsaved from the start) is written soon", async () => {
    const { store, bridge, time, autosave } = setup(async () => new Uint8Array([1]));
    store.markUnsaved();
    autosave.start("restored");
    await time.advance(3000);
    expect(bridge.recovery.write).toHaveBeenCalledTimes(1);
  });
});

describe("sessionIdentityStore", () => {
  const memory = () => {
    const map = new Map<string, string>();
    return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k), map };
  };

  it("writes and reads the identity, null removes it", () => {
    const storage = memory();
    const store = sessionIdentityStore(storage);
    expect(store.read()).toBeNull();
    store.write({ file: { token: "t", displayName: "a.hcube", displayPath: "C:\\a.hcube" }, dirty: true, recoveryId: "rec-1" });
    expect(store.read()).toEqual({ file: { token: "t", displayName: "a.hcube", displayPath: "C:\\a.hcube" }, dirty: true, recoveryId: "rec-1" });
    store.write(null);
    expect(storage.map.size).toBe(0);
  });

  it("ignores damaged or foreign content and a storage that refuses", () => {
    const storage = memory();
    const store = sessionIdentityStore(storage);
    for (const bad of ["not json", "{}", JSON.stringify({ file: {}, dirty: "yes", recoveryId: 3 })]) {
      storage.setItem(`${[...storage.map.keys()][0] ?? "halfcube.session.file"}`, bad);
      expect(store.read()).toBeNull();
    }
    const deny = (): never => {
      throw new Error("denied");
    };
    const refusing = { getItem: deny, setItem: deny, removeItem: deny };
    const quiet = sessionIdentityStore(refusing);
    expect(quiet.read()).toBeNull();
    expect(() => quiet.write({ file: { token: null, displayName: null, displayPath: null }, dirty: false, recoveryId: "x" })).not.toThrow();
  });
});
