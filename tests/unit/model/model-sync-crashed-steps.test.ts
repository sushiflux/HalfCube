// ModelSync and a step that ends the engine: the crash note names the step, the next model.sync lists it in crashedSteps, a
// changed, suppressed or deleted step leaves the list, a load empties it, and a state without such a step is sent exactly as before.
// A scripted link plays the engine client; tests/unit/model/crash-step-engine.test.ts runs the real engine.
import { describe, expect, it } from "vitest";
import type { CommandInput, Reply, RequestOptions } from "../../../app/src/engine/client.ts";
import { EngineCrashedError, EngineRefusedError } from "../../../app/src/engine/errors.ts";
import { fingerprint, HangGuard } from "../../../app/src/engine/hang-guard.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { CrashedStep } from "../../../app/src/engine/transport.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { ModelSync } from "../../../app/src/model/model-sync.ts";
import { document, mmQ, rectangle } from "../../fixtures/engine/cases.ts";
import { twoBodies } from "./crash-fixture.ts";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface Sent {
  command: CommandInput & { revision: number; document: HalfCubeDocument; purpose: string; crashedSteps?: string[] };
  resolve: (r: Reply<"model.sync">) => void;
  reject: (e: Error) => void;
}

function link() {
  const sent: Sent[] = [];
  const readyListeners = new Set<() => void>();
  const guard = new HangGuard();
  const l: EngineLink = {
    isReady: () => true,
    onReady: (listener) => {
      readyListeners.add(listener);
      return () => readyListeners.delete(listener);
    },
    request: ((command: Sent["command"], _options: RequestOptions = {}) => {
      let resolve!: Sent["resolve"];
      let reject!: Sent["reject"];
      const reply = new Promise<Reply<"model.sync">>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      sent.push({ command, resolve, reject });
      return { id: sent.length, reply };
    }) as unknown as EngineLink["request"],
    cancel: () => undefined,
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
  return { link: l, sent, ok, guard, restart: () => readyListeners.forEach((x) => x()) };
}

const crashOn = (step: string, body: string | null = null): EngineCrashedError => {
  const crashedStep: CrashedStep = { id: step, body };
  return new EngineCrashedError({ kind: "exit", message: "The engine process ended with exit code 3221225477.", code: 0xc0000005, crashedStep });
};
/** The engine ended on a step while it worked for the request `culprit` (EngineClient.fail: every pending request gets this error). */
const crashWhileServing = (step: string, culprit: number): EngineCrashedError => {
  const crashedStep: CrashedStep = { id: step, body: null };
  return new EngineCrashedError({
    kind: "exit",
    message: "The engine process ended with exit code 3221225477.",
    code: 0xc0000005,
    crashedStep,
    culprit: { id: culprit, type: "model.maxValue", fingerprint: "x", strikes: 1, userCancelled: false },
  });
};
/** The engine ended without a note. */
const crashPlain = (): EngineCrashedError => new EngineCrashedError({ kind: "exit", message: "The engine process ended with exit code 3221225477.", code: 0xc0000005 });

const editStep = (id: string, patch: Record<string, unknown>) => (d: HalfCubeDocument): HalfCubeDocument => ({
  ...d,
  timeline: d.timeline.map((f) => (f.id === id ? { ...f, ...patch } : f)),
});
const without = (id: string) => (d: HalfCubeDocument): HalfCubeDocument => ({ ...d, timeline: d.timeline.filter((f) => f.id !== id) });

/** The sync of the loaded document went out and the engine ended on f4; the next state (after the restart) is the one to look at. */
async function crashedOnF4(note = true) {
  const f = link();
  const store = new DocumentStore(twoBodies());
  const sync = new ModelSync(f.link, store);
  expect(f.sent).toHaveLength(1);
  expect(f.sent[0]!.command.crashedSteps, "nothing crashed yet: no field").toBeUndefined();
  f.sent[0]!.reject(note ? crashOn("f4") : crashPlain());
  await flush();
  return { f, store, sync };
}

describe("ModelSync and a step that ends the engine", () => {
  it("lists the step of the crash note in the next model.sync, and leaves the rest of the command as it was", async () => {
    const { f, store, sync } = await crashedOnF4();
    f.restart();
    await flush();
    expect(f.sent).toHaveLength(2);
    expect(f.sent[1]!.command.crashedSteps).toEqual(["f4"]);
    expect(f.sent[1]!.command.document).toBe(store.getSnapshot());
    expect(f.sent[1]!.command.purpose).toBe("commit");
    f.ok(1);
    await flush();
    expect(sync.getView().error).toBeUndefined();
    sync.dispose();
  });

  it("does not list a step that a search of the largest value crashed on: the culprit is another request than the sync", async () => {
    const f = link();
    const sync = new ModelSync(f.link, new DocumentStore(twoBodies()));
    expect(f.sent).toHaveLength(1);
    // The sync (request 1) was pending behind a model.maxValue (request 50) that tried f4 at another value and crashed.
    f.sent[0]!.reject(crashWhileServing("f4", 50));
    await flush();
    f.restart();
    await flush();
    expect(f.sent).toHaveLength(2);
    expect("crashedSteps" in f.sent[1]!.command, "the committed state builds f4 at its own value: not locked").toBe(false);
    f.sent[1]!.reject(crashWhileServing("f4", 50));
    await flush();
    f.restart();
    await flush();
    expect("crashedSteps" in f.sent[2]!.command).toBe(false);
    sync.dispose();

    // The same crash with the sync itself as the culprit lists the step.
    const g = link();
    const own = new ModelSync(g.link, new DocumentStore(twoBodies()));
    g.sent[0]!.reject(crashWhileServing("f4", 1));
    await flush();
    g.restart();
    await flush();
    expect(g.sent[1]!.command.crashedSteps).toEqual(["f4"]);
    own.dispose();
  });

  it("lists nothing when the crash names no step (the old behaviour), or a step the document does not have", async () => {
    const plain = await crashedOnF4(false);
    plain.f.restart();
    await flush();
    expect(plain.f.sent[1]!.command.crashedSteps).toBeUndefined();
    expect("crashedSteps" in plain.f.sent[1]!.command).toBe(false);
    plain.sync.dispose();

    const f = link();
    const sync = new ModelSync(f.link, new DocumentStore(twoBodies()));
    f.sent[0]!.reject(crashOn("f99"));
    await flush();
    f.restart();
    await flush();
    expect("crashedSteps" in f.sent[1]!.command).toBe(false);
    sync.dispose();
  });

  it("takes a changed step off the list: it is built again, and listed again when it crashes again", async () => {
    const { f, store, sync } = await crashedOnF4();
    f.restart();
    await flush();
    expect(f.sent[1]!.command.crashedSteps).toEqual(["f4"]);
    f.ok(1);
    await flush();
    // The user repairs the step: the next state is sent without the list.
    store.commit(editStep("f4", { distance: mmQ(6) }));
    expect(f.sent).toHaveLength(3);
    expect(f.sent[2]!.command.crashedSteps).toBeUndefined();
    // It crashes again: the engine restarts, the same state goes out with the step listed.
    f.sent[2]!.reject(crashOn("f4"));
    await flush();
    f.restart();
    await flush();
    expect(f.sent).toHaveLength(4);
    expect(f.sent[3]!.command.crashedSteps).toEqual(["f4"]);
    expect(f.sent[3]!.command.document).toBe(store.getSnapshot());
    f.ok(3);
    await flush();
    // Undo back to the first content: that was repaired and changed back, so it is built once more.
    store.undo();
    expect(f.sent).toHaveLength(5);
    expect(f.sent[4]!.command.crashedSteps).toBeUndefined();
    sync.dispose();
  });

  it("keeps the step listed when only another step changes, when it is renamed, and when a formula text changes but not its number", async () => {
    const { f, store, sync } = await crashedOnF4();
    f.restart();
    await flush();
    f.ok(1);
    await flush();
    store.commit(editStep("f2", { distance: mmQ(12) }));
    expect(f.sent[2]!.command.crashedSteps).toEqual(["f4"]);
    f.ok(2);
    await flush();
    store.commit(editStep("f4", { name: "Eine andere Bezeichnung" }));
    expect(f.sent[3]!.command.crashedSteps, "a rename is no repair").toEqual(["f4"]);
    f.ok(3);
    await flush();
    store.commit(editStep("f4", { distance: { ...mmQ(5), expression: "5" } }));
    expect(f.sent[4]!.command.crashedSteps, "the engine reads the number only").toEqual(["f4"]);
    sync.dispose();
  });

  it("takes a suppressed or deleted step off the list", async () => {
    for (const change of [editStep("f4", { suppressed: true }), without("f4")]) {
      const { f, store, sync } = await crashedOnF4();
      f.restart();
      await flush();
      f.ok(1);
      await flush();
      store.commit(change);
      expect(f.sent[2]!.command.crashedSteps).toBeUndefined();
      sync.dispose();
    }
    // Switched on again: it is built once more.
    const { f, store, sync } = await crashedOnF4();
    f.restart();
    await flush();
    f.ok(1);
    await flush();
    store.commit(editStep("f4", { suppressed: true }));
    f.ok(2);
    await flush();
    store.commit(editStep("f4", { suppressed: undefined }));
    expect(f.sent[3]!.command.crashedSteps).toBeUndefined();
    sync.dispose();
  });

  it("lists a step again that crashed twice in a row without anyone changing it (the engine ended in another step too)", async () => {
    const { f, sync } = await crashedOnF4();
    f.restart();
    await flush();
    // The first listing did not suffice: another step crashes in the rebuild, and both are listed in timeline order.
    f.sent[1]!.reject(crashOn("f2"));
    await flush();
    f.restart();
    await flush();
    expect(f.sent[2]!.command.crashedSteps).toEqual(["f2", "f4"]);
    sync.dispose();
  });

  it("empties the list on a load: another document may have other steps under the same ids", async () => {
    const { f, store, sync } = await crashedOnF4();
    f.restart();
    await flush();
    f.ok(1);
    await flush();
    store.load(twoBodies());
    expect(f.sent).toHaveLength(3);
    expect(f.sent[2]!.command.crashedSteps).toBeUndefined();
    sync.dispose();
  });

  it("notes the crash of a request that a newer state replaced, so the state that goes out next already leaves the step out", async () => {
    const f = link();
    const store = new DocumentStore(twoBodies());
    const sync = new ModelSync(f.link, store);
    // A change waits behind the loaded document (one request is in flight at a time).
    store.commit(editStep("f2", { distance: mmQ(12) }));
    expect(f.sent).toHaveLength(1);
    f.sent[0]!.reject(crashOn("f4"));
    await flush();
    // The in-flight state is stale; the waiting one is sent at once, and it lists f4 (f4 is unchanged in it).
    expect(f.sent).toHaveLength(2);
    expect(f.sent[1]!.command.crashedSteps).toEqual(["f4"]);
    sync.dispose();
  });

  it("is not told by a crash of the engine while it worked on another document that is not in the window any more", async () => {
    const f = link();
    const store = new DocumentStore(twoBodies());
    const sync = new ModelSync(f.link, store);
    store.load(document(rectangle(3)));
    f.sent[0]!.reject(crashOn("f4"));
    await flush();
    f.restart();
    await flush();
    expect(f.sent.at(-1)!.command.crashedSteps).toBeUndefined();
    sync.dispose();
  });
});

describe("ModelSync, previews and crashed steps", () => {
  const preview = (patch: Record<string, unknown>) => ({ build: editStep("f4", patch), features: ["f4"] });

  it("keeps a preview's crash across the restart and gives the committed step back its own entry when the preview closes", async () => {
    const { f, store, sync } = await crashedOnF4();
    f.restart();
    await flush();
    f.ok(1);
    await flush();
    // The dialog previews other values of f4: they are not the committed ones, so f4 is built.
    void sync.setPreview(preview({ distance: mmQ(9) }));
    expect(f.sent.at(-1)!.command.purpose).toBe("preview");
    expect(f.sent.at(-1)!.command.crashedSteps).toBeUndefined();
    const previewIndex = f.sent.length - 1;
    f.sent[previewIndex]!.reject(crashOn("f4"));
    await flush();
    f.restart();
    await flush();
    // The preview is sent again with its own step listed; the committed state is not what decides while the dialog is open.
    const again = f.sent.at(-1)!;
    expect(again.command.purpose).toBe("preview");
    expect(again.command.crashedSteps).toEqual(["f4"]);
    f.ok(f.sent.length - 1);
    await flush();
    // The dialog closes: the committed f4 is still the one that crashed first, still listed, no new crash needed.
    void sync.clearPreview();
    const closing = f.sent.at(-1)!;
    expect(closing.command.purpose).toBe("commit");
    expect(closing.command.document).toBe(store.getSnapshot());
    expect(closing.command.crashedSteps).toEqual(["f4"]);
    sync.dispose();
  });

  it("forgets what a preview crashed on as soon as the committed state is the reference again, but not the committed step's own entry", async () => {
    const { f, store, sync } = await crashedOnF4();
    f.restart();
    await flush();
    f.ok(1);
    await flush();
    void sync.setPreview(preview({ distance: mmQ(9) }));
    f.sent.at(-1)!.reject(crashOn("f4"));
    await flush();
    void sync.clearPreview();
    f.ok(f.sent.length - 1);
    await flush();
    // Now the preview's values again, as a committed change: they crashed before, but they are a changed step, and the committed state
    // is the reference. The step is built (not listed) and would be listed again by a new crash.
    store.commit(editStep("f4", { distance: mmQ(9) }));
    expect(f.sent.at(-1)!.command.purpose).toBe("commit");
    expect(f.sent.at(-1)!.command.crashedSteps).toBeUndefined();
    sync.dispose();
  });
});

describe("ModelSync and the lock", () => {
  it("refusalFor asks about the command the load will send: without a list of crashed steps", async () => {
    const f = link();
    const doc = twoBodies();
    const store = new DocumentStore(doc);
    const sync = new ModelSync(f.link, store);
    f.sent[0]!.reject(crashOn("f4"));
    await flush();
    f.guard.strike(fingerprint({ type: "model.sync", revision: 9, document: doc, purpose: "commit" }), "model.sync", { kind: "hang", userCancelled: false, message: "1" });
    f.guard.strike(fingerprint({ type: "model.sync", revision: 9, document: doc, purpose: "commit" }), "model.sync", { kind: "hang", userCancelled: false, message: "2" });
    // The crashed step is on the list of the window now, yet a file with exactly this content is the locked one.
    expect(sync.refusalFor(doc)).toBeInstanceOf(EngineRefusedError);
    sync.dispose();
  });

  it("does not lock the state however often the engine ends on a new step: the list grows, never the strikes", async () => {
    const { f, sync } = await crashedOnF4();
    f.restart();
    await flush();
    for (const step of ["f2", "f3"]) {
      f.sent.at(-1)!.reject(crashOn(step));
      await flush();
      f.restart();
      await flush();
    }
    expect(f.sent.at(-1)!.command.crashedSteps).toEqual(["f2", "f3", "f4"]);
    expect(f.guard.empty).toBe(true);
    sync.dispose();
  });
});
