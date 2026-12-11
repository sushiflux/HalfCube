// The requests behind the analysis entries (analyses/requests.ts): a request belongs to what is asked and not to one entry, what nobody needs any more is
// stopped and its late answer dropped, going back to the settings before asks again, and only a stop by the user is shown as one, until he asks again.
import { describe, expect, it } from "vitest";
import { AnalysisRequests, STOPPED } from "../../../app/src/analyses/requests.ts";
import type { AnalysisOf } from "../../../app/src/analyses/types.ts";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { CommandInput, RequestOptions } from "../../../app/src/engine/client.ts";
import { EngineCommandError, EngineUserCancelledError } from "../../../app/src/engine/errors.ts";
import { AnalysisService } from "../../../app/src/model/analysis-service.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import { AnalysisStore, buildAnalysisContent, planRequests } from "../../../app/src/screens/main/analysis-content.ts";

type Entry = AnalysisOf<"interference">;
const entry = (id: string, over: Partial<Entry> = {}): Entry => ({ id, kind: "interference", name: id, visible: true, target: { kind: "allBodies" }, showTouching: false, ...over });

const BODIES = ["b1", "b2"];
function docOf(entries: Entry[], hidden: readonly string[] = []): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Part" });
  return { ...base, components: [{ ...base.components[0]!, bodies: BODIES.map((id) => ({ id, name: id, createdBy: "f1", visible: !hidden.includes(id) })) }], analyses: entries };
}
const viewOf = (revision = 1): ModelView =>
  ({ revision, purpose: "commit", outcome: "ok", steps: [], timings: null, pending: false, bodies: BODIES.map((id) => ({ id, meshKey: `k-${id}`, preview: false, faces: [], edges: [] })) }) as unknown as ModelView;

interface Sent {
  id: number;
  touching: boolean;
  options: RequestOptions | undefined;
  answer: () => void;
  reject: (error: Error) => void;
}

/** The window without React: the plan of a document goes to the requests, and the status of an entry is read from the answers. An engine that answers on demand and ends a cancelled request with the error "cancelled". */
function setup() {
  const sent: Sent[] = [];
  const cancelled: number[] = [];
  const link: EngineLink = {
    isReady: () => true,
    onReady: () => () => undefined,
    request: ((command: CommandInput, options?: RequestOptions) => {
      const id = sent.length + 1;
      const reply = new Promise((resolve, reject) => {
        const message = { type: "interferenceResult", bodies: BODIES.map((b) => ({ body: b, meshKey: `k-${b}` })), candidates: 1, pairs: [], touching: [], failed: [], timeMs: 1 };
        sent.push({ id, touching: "touching" in command, options, answer: () => resolve({ message, payload: null }), reject });
      });
      return { id, reply };
    }) as unknown as EngineLink["request"],
    cancel: (id) => {
      cancelled.push(id);
      sent[id - 1]!.reject(new EngineCommandError({ type: "error", replyTo: id, code: "cancelled", message: "stopped" }, id));
    },
  };
  const store = new AnalysisStore();
  let changes = 0;
  const requests = new AnalysisRequests(new AnalysisService(link), store, () => (changes += 1));
  const show = (entries: Entry[], { revision = 1, hidden = [] as string[] } = {}) => requests.update(planRequests(docOf(entries, hidden), viewOf(revision)), revision);
  const status = (entries: Entry[], id: string) => buildAnalysisContent(docOf(entries), viewOf(), store, { shaded: true }).statuses.get(id)!;
  return { sent, cancelled, store, requests, show, status, changes: () => changes };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("a setting that is switched and switched back while the engine computes", () => {
  it("is asked again and never says that the check was cancelled", async () => {
    const w = setup();
    const plain = [entry("a1")];
    const touching = [entry("a1", { showTouching: true })];
    w.show(plain);
    w.show(touching);
    await settle();
    expect(w.cancelled).toEqual([1]);
    w.show(plain);
    await settle();
    expect(w.cancelled).toEqual([1, 2]);
    expect(w.sent.map((s) => s.touching)).toEqual([false, true, false]);
    expect(w.status(plain, "a1").state).toBe("loading");
    w.sent[2]!.answer();
    await settle();
    expect(w.status(plain, "a1").state).toBe("ready");
  });

  it("drops the late answer of the first request also when the second one for the same thing is already under way", async () => {
    const w = setup();
    const plain = [entry("a1")];
    w.show(plain);
    w.show([]);
    w.show(plain);
    await settle();
    expect(w.status(plain, "a1").state).toBe("loading");
    expect(w.sent).toHaveLength(2);
  });

  it("the same for a body that is hidden and shown again, and for an entry whose eye is off and on", async () => {
    const w = setup();
    const plain = [entry("a1")];
    w.show(plain);
    w.show(plain, { hidden: ["b2"] });
    await settle();
    w.show(plain);
    await settle();
    expect(w.status(plain, "a1").state).toBe("loading");
    w.show([entry("a1", { visible: false })]);
    await settle();
    w.show(plain);
    await settle();
    expect(w.status(plain, "a1").state).toBe("loading");
    expect(w.cancelled).toEqual([1, 2]);
  });
});

describe("two entries that need the same answer", () => {
  it("share one request, and changing one of them does not stop it for the other", async () => {
    const w = setup();
    w.show([entry("a1"), entry("a2")]);
    expect(w.sent).toHaveLength(1);
    const changed = [entry("a1"), entry("a2", { showTouching: true })];
    w.show(changed);
    await settle();
    expect(w.cancelled).toEqual([]);
    w.sent[0]!.answer();
    await settle();
    expect(w.status(changed, "a1").state).toBe("ready");
    expect(w.status(changed, "a2").state).toBe("loading");
  });
});

describe("a check the user cancelled", () => {
  it("says so until it is asked for again, also when the engine had to be restarted for it", async () => {
    const w = setup();
    const plain = [entry("a1"), entry("a2")];
    w.show(plain);
    expect(w.sent[0]!.options?.busy).toEqual({ kind: "other" });
    w.sent[0]!.reject(new EngineUserCancelledError(1));
    await settle();
    for (const id of ["a1", "a2"]) expect(w.status(plain, id)).toMatchObject({ state: "failed", code: STOPPED, facts: { stopped: true } });
    // The restarted engine builds the same model again: the check that was too long does not start by itself.
    w.show(plain, { revision: 2 });
    expect(w.sent).toHaveLength(1);
    const before = w.changes();
    w.requests.recompute();
    expect(w.changes()).toBe(before + 1);
    expect(w.sent).toHaveLength(2);
    expect(w.status(plain, "a1").state).toBe("loading");
    w.sent[1]!.answer();
    await settle();
    expect(w.status(plain, "a1").state).toBe("ready");
    expect(w.status(plain, "a2").state).toBe("ready");
    // Nothing is stopped any more: the button has nothing to do.
    w.requests.recompute();
    expect(w.sent).toHaveLength(2);
  });
});

describe("a request that failed", () => {
  it("is asked again with the next model, not before", async () => {
    const w = setup();
    const plain = [entry("a1")];
    w.show(plain);
    w.sent[0]!.reject(new EngineCommandError({ type: "error", replyTo: 1, code: "unknown_body", message: "unknown" }, 1));
    await settle();
    expect(w.status(plain, "a1")).toMatchObject({ state: "failed", code: "unknown_body" });
    w.show(plain);
    w.requests.recompute();
    expect(w.sent).toHaveLength(1);
    w.show(plain, { revision: 2 });
    expect(w.sent).toHaveLength(2);
  });
});
