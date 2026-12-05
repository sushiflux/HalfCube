// ModelSync.recomputeAll ("Alle berechnen"): the committed state is sent again with noCache, what was held back is let go (the steps that
// ended the engine are no longer listed), and every other request stays as it was. A scripted link plays the engine client.
import { describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { CommandInput, Reply, RequestOptions } from "../../../app/src/engine/client.ts";
import { EngineCrashedError } from "../../../app/src/engine/errors.ts";
import type { CrashedStep } from "../../../app/src/engine/transport.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { ModelSync } from "../../../app/src/model/model-sync.ts";
import { mmQ } from "../../fixtures/engine/cases.ts";
import { twoBodies } from "./crash-fixture.ts";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface Sent {
  command: CommandInput & { revision: number; document: HalfCubeDocument; purpose: string; crashedSteps?: string[]; noCache?: boolean };
  resolve: (r: Reply<"model.sync">) => void;
  reject: (e: Error) => void;
}

function link() {
  const sent: Sent[] = [];
  const readyListeners = new Set<() => void>();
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
  };
  const ok = (i: number) =>
    sent[i]!.resolve({
      message: { type: "modelResult", replyTo: i + 1, revision: sent[i]!.command.revision, purpose: "commit", outcome: "ok", steps: [], bodies: [], timings: { rebuildMs: 0, meshMs: 0, encodeMs: 0, totalMs: 0 } },
      payload: null,
    });
  return { link: l, sent, ok, restart: () => readyListeners.forEach((x) => x()) };
}

const crashOn = (step: string): EngineCrashedError => {
  const crashedStep: CrashedStep = { id: step, body: null };
  return new EngineCrashedError({ kind: "exit", message: "The engine process ended with exit code 3221225477.", code: 0xc0000005, crashedStep });
};

describe("ModelSync.recomputeAll", () => {
  it("sends the committed document again with noCache, although this state was sent already", async () => {
    const f = link();
    const store = new DocumentStore(twoBodies());
    const sync = new ModelSync(f.link, store);
    expect(f.sent).toHaveLength(1);
    expect("noCache" in f.sent[0]!.command).toBe(false);
    f.ok(0);
    await flush();

    const answer = sync.recomputeAll();
    expect(f.sent).toHaveLength(2);
    expect(f.sent[1]!.command.noCache).toBe(true);
    expect(f.sent[1]!.command.purpose).toBe("commit");
    expect(f.sent[1]!.command.document).toBe(store.getSnapshot());
    f.ok(1);
    expect((await answer).kind).toBe("done");
    sync.dispose();
  });

  it("is a one-time request: the next change is sent without noCache, and so is the state after an engine restart", async () => {
    const f = link();
    const store = new DocumentStore(twoBodies());
    const sync = new ModelSync(f.link, store);
    f.ok(0);
    await flush();
    const answer = sync.recomputeAll();
    f.ok(1);
    await answer;

    store.commit({ ...store.getSnapshot(), timeline: store.getSnapshot().timeline.map((s) => (s.id === "f4" ? { ...s, distance: mmQ(7) } : s)) });
    await flush();
    expect(f.sent).toHaveLength(3);
    expect("noCache" in f.sent[2]!.command).toBe(false);
    f.ok(2);
    await flush();

    f.restart();
    await flush();
    expect(f.sent).toHaveLength(4);
    expect("noCache" in f.sent[3]!.command).toBe(false);
    sync.dispose();
  });

  it("lets go of the steps that ended the engine, so a random crash is repeatable; a step that really crashes is listed again", async () => {
    const f = link();
    const store = new DocumentStore(twoBodies());
    const sync = new ModelSync(f.link, store);
    f.sent[0]!.reject(crashOn("f4"));
    await flush();
    f.restart();
    await flush();
    expect(f.sent[1]!.command.crashedSteps, "after the crash the step is left out").toEqual(["f4"]);
    f.ok(1);
    await flush();

    const answer = sync.recomputeAll();
    expect(f.sent).toHaveLength(3);
    expect(f.sent[2]!.command.noCache).toBe(true);
    expect("crashedSteps" in f.sent[2]!.command, "the list is empty: f4 is built again").toBe(false);

    // It crashes again: the note puts it back on the list for the state that follows.
    f.sent[2]!.reject(crashOn("f4"));
    await answer;
    await flush();
    f.restart();
    await flush();
    expect(f.sent).toHaveLength(4);
    expect(f.sent[3]!.command.crashedSteps).toEqual(["f4"]);
    expect("noCache" in f.sent[3]!.command).toBe(false);
    sync.dispose();
  });

  it("sends nothing and answers superseded while a sketch holds the model", async () => {
    const f = link();
    const sync = new ModelSync(f.link, new DocumentStore(twoBodies()));
    f.ok(0);
    await flush();
    const release = sync.hold();
    const answer = await sync.recomputeAll();
    expect(answer.kind).toBe("superseded");
    expect(f.sent).toHaveLength(1);
    release();
    sync.dispose();
  });
});
