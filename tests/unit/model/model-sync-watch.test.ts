// ModelSync and hanging work: the busy context of its requests, a cancel by the user (the change is taken back, the
// cancelled state is not sent again by itself) and a refusal of the engine client (told once, not sent again on its own).
import { describe, expect, it } from "vitest";
import type { CommandInput, Reply, RequestOptions } from "../../../app/src/engine/client.ts";
import { EngineCommandError, EngineRefusedError, EngineUserCancelledError } from "../../../app/src/engine/errors.ts";
import { fingerprint, HangGuard } from "../../../app/src/engine/hang-guard.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument, NamedView } from "../../../app/src/document/types.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { ModelSync, type ModelEngineEvent, type ModelTooLargeEvent, type ModelUnreadableEvent } from "../../../app/src/model/model-sync.ts";
import type { DisplayAccuracySource } from "../../../app/src/model/display-accuracy.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface Sent {
  command: CommandInput & { revision: number; document: HalfCubeDocument; purpose: string };
  options: RequestOptions;
  resolve: (r: Reply<"model.sync">) => void;
  reject: (e: Error) => void;
}

function watchLink(guard = new HangGuard()) {
  const sent: Sent[] = [];
  const readyListeners = new Set<() => void>();
  const cancels: number[] = [];
  const link: EngineLink = {
    isReady: () => true,
    onReady: (listener) => {
      readyListeners.add(listener);
      return () => readyListeners.delete(listener);
    },
    request: ((command: Sent["command"], options: RequestOptions = {}) => {
      let resolve!: Sent["resolve"];
      let reject!: Sent["reject"];
      const reply = new Promise<Reply<"model.sync">>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      sent.push({ command, options, resolve, reject });
      return { id: sent.length, reply };
    }) as unknown as EngineLink["request"],
    cancel: (id) => void cancels.push(id),
    refusal: (command) => {
      const record = guard.locked(fingerprint(command));
      return record ? new EngineRefusedError(record) : null;
    },
  };
  const ok = (i: number) =>
    sent[i]!.resolve({
      message: { type: "modelResult", replyTo: i + 1, revision: sent[i]!.command.revision, purpose: "commit", outcome: "ok", steps: [], bodies: [], timings: { rebuildMs: 0, meshMs: 0, encodeMs: 0, totalMs: 0 } },
      payload: null,
    });
  /** An engine restart: every ready listener runs, as when the session has a new engine. */
  const restart = () => readyListeners.forEach((l) => l());
  return { link, sent, ok, guard, restart, cancels };
}

/** A commit the engine does not read: a saved camera view. */
const viewOf = (key: "1" | "2"): NamedView => ({ id: `v${key}`, name: `View ${key}`, key, pose: { target: { x: 0, y: 0, z: 0 }, eye: { x: 10, y: 10, z: 10 }, up: { x: 0, y: 0, z: 1 }, projection: "perspective", orthoHeight: 50 } });
const withView = (d: HalfCubeDocument): HalfCubeDocument => ({ ...d, views: [...(d.views ?? []), viewOf(d.views?.length ? "2" : "1")] });
const cancelled = (id: number) => new EngineUserCancelledError(id);
const cancelledRestarted = (id: number) => new EngineUserCancelledError(id, { kind: "hang", message: "stopped" });

/** A commit the engine reads: the first step has another name. */
const renamed = (name: string) => (d: HalfCubeDocument): HalfCubeDocument => ({ ...d, timeline: d.timeline.map((f, i) => (i === 0 ? { ...f, name } : f)) });

function refusedError(command: CommandInput): EngineRefusedError {
  const guard = new HangGuard();
  const fp = fingerprint(command);
  guard.strike(fp, "model.sync", { kind: "hang", userCancelled: false, message: "1" });
  return new EngineRefusedError(guard.strike(fp, "model.sync", { kind: "hang", userCancelled: true, message: "2" }));
}

describe("ModelSync and hanging work", () => {
  it("sends the loaded document as \"open\" and a change as \"model\"; previews carry no busy context", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    expect(f.sent[0]!.options.busy).toEqual({ kind: "open" });
    f.ok(0);
    await flush();
    store.commit(renamed("A"));
    expect(f.sent[1]!.options.busy).toEqual({ kind: "model" });
    f.ok(1);
    await flush();
    store.load(document(rectangle(4)));
    expect(f.sent[2]!.options.busy).toEqual({ kind: "open" });
    f.ok(2);
    await flush();
    void sync.setPreview({ build: (d) => d, features: [] });
    expect(f.sent[3]!.command.purpose).toBe("preview");
    expect(f.sent[3]!.options.busy).toBeUndefined();
    sync.dispose();
  });

  it("takes a cancelled change back with one undo, tells it, and sends the state before", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    const events: ModelEngineEvent[] = [];
    sync.onEngineEvent((e) => events.push(e));
    f.ok(0);
    await flush();
    const before = store.getSnapshot();
    store.commit(renamed("A"));
    const changed = store.getSnapshot();
    f.sent[1]!.reject(new EngineUserCancelledError(2));
    await flush();
    expect(store.getSnapshot()).toBe(before);
    expect(store.canRedo).toBe(true);
    expect(events).toEqual([{ kind: "userCancelled", context: "model", document: changed, restarted: false }]);
    expect(f.sent).toHaveLength(3);
    expect(f.sent[2]!.command.document).toBe(before);
    expect(sync.getView().error).toBeUndefined();
    sync.dispose();
  });

  it("tells a state the engine cannot read once, and again after another state was computed", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    const told: ModelUnreadableEvent[] = [];
    sync.onUnreadable((e) => told.push(e));
    f.ok(0);
    await flush();
    store.commit(renamed("A"));
    const error = new EngineCommandError({ type: "error", replyTo: 2, code: "bad_message", message: "The engine received a message header that is not valid JSON.", detail: "at byte 5" }, 2);
    f.sent[1]!.reject(error);
    await flush();
    expect(told).toEqual([{ error }]);
    void sync.sync();
    f.sent[2]!.reject(error);
    await flush();
    expect(told).toHaveLength(1);
    store.commit(renamed("B"));
    f.ok(3);
    await flush();
    store.commit(renamed("C"));
    f.sent[4]!.reject(error);
    await flush();
    expect(told).toHaveLength(2);
    sync.dispose();
  });

  it("tells a state that is too large for a message once, keeps the document, and tells it again after another state was computed", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    const told: ModelTooLargeEvent[] = [];
    sync.onTooLarge((e) => told.push(e));
    f.ok(0);
    await flush();
    store.commit(renamed("A"));
    const changed = store.getSnapshot();
    const error = new EngineCommandError(
      { type: "error", replyTo: 2, code: "answer_too_large", message: "too large", command: "model.sync", answer: { part: "header", bytes: 300, allowed: 200 } },
      2,
    );
    f.sent[1]!.reject(error);
    await flush();
    expect(told).toEqual([{ direction: "answer", bytes: 300, allowed: 200, error }]);
    expect(store.getSnapshot()).toBe(changed);
    expect(sync.getView().error).toBe(error);
    void sync.sync();
    f.sent[2]!.reject(error);
    await flush();
    expect(told).toHaveLength(1);
    store.commit(renamed("B"));
    f.ok(3);
    await flush();
    store.commit(renamed("C"));
    f.sent[4]!.reject(error);
    await flush();
    expect(told).toHaveLength(2);
    sync.dispose();
  });

  it("takes a cancelled undo back with a redo", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    f.ok(0);
    await flush();
    store.commit(renamed("A"));
    f.ok(1);
    await flush();
    const changed = store.getSnapshot();
    store.undo();
    f.sent[2]!.reject(new EngineUserCancelledError(3));
    await flush();
    expect(store.getSnapshot()).toBe(changed);
    sync.dispose();
  });

  it("does not take anything back when the document changed meanwhile, and never resends a cancelled state by itself", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    const events: ModelEngineEvent[] = [];
    sync.onEngineEvent((e) => events.push(e));
    f.sent[0]!.reject(new EngineUserCancelledError(1, { kind: "hang", message: "stopped" }));
    await flush();
    // The loaded document: the file flow decides; ModelSync shows no bodies and does not send it again.
    expect(events).toMatchObject([{ kind: "userCancelled", context: "open", restarted: true }]);
    expect(sync.getView().bodies).toEqual([]);
    expect(f.sent).toHaveLength(1);
    expect(await sync.sync()).toEqual({ kind: "superseded" });
    expect(f.sent).toHaveLength(1);
    // A new state goes out as usual.
    store.commit(renamed("B"));
    expect(f.sent).toHaveLength(2);
    sync.dispose();
  });

  it("tells a refusal once per content and keeps the state from being sent again on its own", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    const events: ModelEngineEvent[] = [];
    sync.onEngineEvent((e) => events.push(e));
    f.ok(0);
    await flush();
    store.commit(renamed("A"));
    const error = refusedError(f.sent[1]!.command);
    f.sent[1]!.reject(error);
    await flush();
    expect(events).toEqual([{ kind: "refused", context: "model", document: store.getSnapshot(), error }]);
    expect(sync.getView().error).toBe(error);
    expect(await sync.sync()).toEqual({ kind: "superseded" });
    // Forced again (a settings change, a preview closing): refused again, but not told again.
    const again = sync.sync(true);
    f.sent.at(-1)!.reject(refusedError(f.sent.at(-1)!.command));
    await again;
    await flush();
    expect(events).toHaveLength(1);
    sync.dispose();
  });

  it("tells a refused state again when it comes back after another state was computed (undo, redo): the user always gets the message", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    const events: ModelEngineEvent[] = [];
    sync.onEngineEvent((e) => events.push(e));
    f.ok(0);
    await flush();
    store.commit(renamed("A"));
    f.sent[1]!.reject(refusedError(f.sent[1]!.command));
    await flush();
    expect(events).toHaveLength(1);
    // The state before is computed fine ...
    store.undo();
    await flush();
    expect(f.sent).toHaveLength(3);
    f.ok(2);
    await flush();
    // ... and the refused change once more: refused again, and told again (before, this came without any message).
    store.redo();
    await flush();
    expect(f.sent).toHaveLength(4);
    f.sent[3]!.reject(refusedError(f.sent[3]!.command));
    await flush();
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({ kind: "refused", context: "model" });
    sync.dispose();
  });

  it("refusalFor names a locked document before it is put into the window", () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    const doc = document(rectangle(5));
    expect(sync.refusalFor(doc)).toBeNull();
    const fp = fingerprint({ type: "model.sync", revision: 9, document: doc, purpose: "commit" });
    f.guard.strike(fp, "model.sync", { kind: "hang", userCancelled: false, message: "1" });
    expect(sync.refusalFor(doc)).toBeNull();
    f.guard.strike(fp, "model.sync", { kind: "exit", userCancelled: false, message: "2" });
    expect(sync.refusalFor(doc)).toBeInstanceOf(EngineRefusedError);
    expect(sync.refusalFor(renamed("Other")(doc))).toBeNull();
    sync.dispose();
  });
  // ---- Finding 2: no ping-pong between a state and the one before it ----------------------------------------------------------

  it("keeps the state it took back when that one is cancelled too: no redo, no ping-pong", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    f.ok(0);
    await flush();
    const d1 = store.getSnapshot();
    store.commit(renamed("D2"));
    const d2 = store.getSnapshot();
    f.sent[1]!.reject(cancelled(2)); // the user cancels D2: ModelSync takes it back with one undo
    await flush();
    expect(store.getSnapshot()).toBe(d1);
    expect(f.sent).toHaveLength(3);
    expect(f.sent[2]!.command.document).toBe(d1);
    // The notice must say what Abbrechen does now: the state taken back is not undone again, it stands.
    expect(f.sent[2]!.options.busy).toEqual({ kind: "restored" });
    f.sent[2]!.reject(cancelled(3));
    await flush();
    expect(store.getSnapshot()).toBe(d1);
    expect(store.canRedo).toBe(true);
    expect(f.sent).toHaveLength(3);
    // Neither state is sent again by itself, not even to a restarted engine.
    f.restart();
    await flush();
    expect(f.sent).toHaveLength(3);
    // The user's own redo onto a cancelled state is not sent by itself either.
    expect(store.redo()).toBe(true);
    expect(store.getSnapshot()).toBe(d2);
    expect(f.sent).toHaveLength(3);
    sync.dispose();
  });

  it("does not send a cancelled backup again when the undo of a cancelled change comes back to it", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    const backup = store.getSnapshot();
    f.sent[0]!.reject(cancelledRestarted(1)); // the backup's own computation was cancelled; it stays open without bodies
    await flush();
    expect(f.sent).toHaveLength(1);
    store.commit(renamed("X"));
    expect(f.sent).toHaveLength(2);
    f.sent[1]!.reject(cancelled(2)); // the change is cancelled and taken back: an undo onto the backup
    await flush();
    expect(store.getSnapshot()).toBe(backup);
    expect(f.sent, "the cancelled backup is not sent again by itself").toHaveLength(2);
    sync.dispose();
  });

  it("brings a user's undo back with a redo, and keeps the state of that redo when it is cancelled as well", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    f.ok(0);
    await flush();
    const d0 = store.getSnapshot();
    store.commit(renamed("D1"));
    f.ok(1);
    await flush();
    const d1 = store.getSnapshot();
    store.undo(); // the user's own undo: D0 is sent as a change
    expect(f.sent[2]!.command.document).toBe(d0);
    expect(f.sent[2]!.options.busy).toEqual({ kind: "model" });
    f.sent[2]!.reject(cancelled(3));
    await flush();
    expect(store.getSnapshot()).toBe(d1); // ModelSync's redo
    expect(f.sent[3]!.command.document).toBe(d1);
    expect(f.sent[3]!.options.busy).toEqual({ kind: "restored" });
    f.sent[3]!.reject(cancelled(4));
    await flush();
    expect(store.getSnapshot()).toBe(d1); // it stands: no undo back to D0
    expect(f.sent).toHaveLength(4);
    sync.dispose();
  });

  it("sends a cancelled state no more however often undo and redo go through it", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    f.ok(0);
    await flush();
    store.commit(renamed("D2"));
    f.sent[1]!.reject(cancelled(2));
    await flush();
    f.sent[2]!.reject(cancelled(3));
    await flush();
    const count = f.sent.length;
    for (let i = 0; i < 4; i++) {
      store.redo();
      store.undo();
    }
    expect(f.sent.length).toBe(count);
    sync.dispose();
  });

  it("recognises a cancelled state by its content: the same content in a new snapshot is not sent", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    f.ok(0);
    await flush();
    store.commit(renamed("D2"));
    f.sent[1]!.reject(cancelled(2));
    await flush();
    f.ok(2); // the state taken back is computed
    await flush();
    const count = f.sent.length;
    store.commit(renamed("D2")); // the same content as the cancelled change, written again
    expect(f.sent).toHaveLength(count);
    store.commit(withView); // and a camera view on top of it
    expect(f.sent).toHaveLength(count);
    store.commit(renamed("D3")); // another content goes out
    expect(f.sent).toHaveLength(count + 1);
    sync.dispose();
  });

  it("treats a load as a new attempt: opening a cancelled content again sends it, an undo of a cancelled change still does not", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    f.sent[0]!.reject(cancelledRestarted(1)); // the opened file's computation is cancelled
    await flush();
    expect(f.sent).toHaveLength(1);
    store.load(document(rectangle(3))); // the same file opened again (same content, new snapshot)
    expect(f.sent, "a load is a new attempt").toHaveLength(2);
    expect(f.sent[1]!.options.busy).toEqual({ kind: "open" });
    f.ok(1);
    await flush();
    expect(sync.getView().pending).toBe(false);
    // Cancelled states from before the load are forgotten, but a new cancel counts again.
    store.commit(renamed("A"));
    f.sent[2]!.reject(cancelled(3));
    await flush();
    const count = f.sent.length;
    store.redo();
    expect(f.sent, "the redo onto the cancelled state is not sent").toHaveLength(count);
    sync.dispose();
  });

  // ---- Finding 3: a commit the model does not read changes nothing about what a cancel means ----------------------------------

  it("still counts the document as just opened after a commit the engine does not read, and does not send it again after a restart", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    const events: ModelEngineEvent[] = [];
    sync.onEngineEvent((e) => events.push(e));
    expect(f.sent[0]!.options.busy).toEqual({ kind: "open" });
    store.commit(withView); // Ctrl + digit while the document computes
    expect(f.sent, "a saved view needs no model.sync").toHaveLength(1);
    f.sent[0]!.reject(cancelledRestarted(1));
    await flush();
    // The file flow compares the event's document with the store's snapshot, so it is the snapshot as it stands now.
    expect(events).toEqual([{ kind: "userCancelled", context: "open", document: store.getSnapshot(), restarted: true }]);
    expect(sync.getView().bodies).toEqual([]);
    // The engine was restarted: its ready listener sends the state again, but this one was cancelled.
    f.restart();
    await flush();
    expect(f.sent).toHaveLength(1);
    // Another saved view changes nothing either.
    store.commit(withView);
    expect(f.sent).toHaveLength(1);
    // A change of the model is a new state and goes out.
    store.commit(renamed("B"));
    expect(f.sent).toHaveLength(2);
    expect(f.sent[1]!.options.busy).toEqual({ kind: "model" });
    sync.dispose();
  });

  it("tells a refusal of the document just opened as such after a commit the engine does not read", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    const events: ModelEngineEvent[] = [];
    sync.onEngineEvent((e) => events.push(e));
    store.commit(withView);
    const error = refusedError(f.sent[0]!.command);
    f.sent[0]!.reject(error);
    await flush();
    expect(events).toEqual([{ kind: "refused", context: "open", document: store.getSnapshot(), error }]);
    sync.dispose();
  });

  it("counts the loaded document's state reached again by undo as a change, not as \"open\"", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    f.ok(0);
    await flush();
    store.commit(renamed("A"));
    f.ok(1);
    await flush();
    store.undo();
    expect(f.sent[2]!.options.busy).toEqual({ kind: "model" });
    sync.dispose();
  });

  // ---- Finding 5: a forced send does not get around the protection ------------------------------------------------------------

  it("does not send a cancelled state on a forced sync, a closing preview, a refresh, a plane request or a change of the accuracy", async () => {
    let level: "normal" | "fine" = "normal";
    const listeners = new Set<() => void>();
    const accuracy: DisplayAccuracySource = {
      get: () => level,
      subscribe: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store, { displayAccuracy: accuracy });
    f.sent[0]!.reject(cancelledRestarted(1)); // a restored backup, cancelled: open, no bodies
    await flush();
    expect(f.sent).toHaveLength(1);
    expect(await sync.sync(true)).toEqual({ kind: "superseded" });
    expect(await sync.refresh()).toEqual({ kind: "superseded" });
    expect(await sync.clearPreview()).toEqual({ kind: "superseded" });
    expect(f.sent).toHaveLength(1);
    // The dialog's own preview is the user at work: it goes out (another content). Closing it sends nothing of the cancelled state.
    void sync.setPreview({ build: renamed("P"), features: [] });
    expect(f.sent).toHaveLength(2);
    expect(f.sent[1]!.command.purpose).toBe("preview");
    f.ok(1);
    await flush();
    expect(await sync.clearPreview()).toEqual({ kind: "superseded" });
    expect(f.sent).toHaveLength(2);
    level = "fine";
    listeners.forEach((l) => l());
    await flush();
    expect(f.sent, "the accuracy changes, the cancelled document still stays").toHaveLength(2);
    await expect(sync.waitPlaneSteps("s1")).resolves.toBeNull();
    expect(f.sent).toHaveLength(2);
    sync.dispose();
  });
  it("drops a dialog's preview that is still on its way when it closes on a cancelled state, and tells the engine to stop it", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    f.sent[0]!.reject(cancelledRestarted(1));
    await flush();
    const preview = sync.setPreview({ build: renamed("P"), features: [] });
    expect(f.sent).toHaveLength(2);
    expect(await sync.clearPreview()).toEqual({ kind: "superseded" });
    expect(await preview).toEqual({ kind: "superseded" });
    expect(f.cancels).toEqual([2]);
    f.ok(1); // the answer comes late: nobody shows it
    await flush();
    expect(sync.getView().revision).toBe(0);
    expect(sync.getView().pending).toBe(false);
    sync.dispose();
  });
  it("remembers only a bounded number of cancelled states: the oldest one is forgotten first", async () => {
    const f = watchLink();
    const store = new DocumentStore(document(rectangle(3)));
    const sync = new ModelSync(f.link, store);
    f.ok(0);
    await flush();
    const cancelNext = async (name: string) => {
      store.commit(renamed(name));
      f.sent.at(-1)!.reject(cancelled(f.sent.length));
      await flush();
      f.ok(f.sent.length - 1); // the state taken back is computed, so the next change is not queued behind it
      await flush();
    };
    await cancelNext("n0");
    for (let i = 1; i <= 33; i++) await cancelNext(`n${i}`);
    const before = f.sent.length;
    store.commit(renamed("n33")); // a recent one is still remembered
    expect(f.sent).toHaveLength(before);
    store.commit(renamed("n0")); // the first one fell out of the memory
    expect(f.sent).toHaveLength(before + 1);
    sync.dispose();
  });
});
