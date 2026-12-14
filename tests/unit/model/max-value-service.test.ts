// The service of the largest value (model/max-value.ts): one search at a time, answers kept per choice with the value itself left out of the
// key, an interrupted search going on from what it knew after a pause, the time budget over all its pieces, and a search nobody watches cancelled.
import { describe, expect, it } from "vitest";
import type { Reply } from "../../../app/src/engine/client.ts";
import { EngineCommandError } from "../../../app/src/engine/errors.ts";
import type { ErrorMessage } from "../../../app/src/engine/generated/protocol.ts";
import type { MaxValueResult } from "../../../app/src/engine/generated/protocol.ts";
import type { WatchdogClock } from "../../../app/src/engine/watchdog.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { readFileSync } from "node:fs";
import {
  MAX_REQUEST_RESERVE_MS,
  MAX_REQUEST_TIMEOUT_MS,
  MAX_RESUME_DELAY_MS,
  MAX_TIME_BUDGET_MS,
  MAX_TIME_LIMIT_MS,
  MaxValueService,
  searchBudgetMs,
  valueAtPath,
  type MaxRequest,
  type MaxResult,
} from "../../../app/src/model/max-value.ts";

interface Pending {
  command: Record<string, unknown>;
  options: { timeoutMs?: number } | undefined;
  resolve: (m: MaxValueResult) => void;
  reject: (e: Error) => void;
}

function rig() {
  const pending: Pending[] = [];
  const cancelled: number[] = [];
  let timers: { at: number; fn: () => void }[] = [];
  let now = 0;
  const clock: WatchdogClock = {
    now: () => now,
    setTimer: (fn, ms) => {
      const t = { at: now + ms, fn };
      timers.push(t);
      return t;
    },
    clearTimer: (h) => {
      timers = timers.filter((t) => t !== h);
    },
  };
  const link: EngineLink = {
    isReady: () => true,
    onReady: () => () => undefined,
    request: (command: Record<string, unknown>, options?: { timeoutMs?: number }) => {
      let resolve!: (m: MaxValueResult) => void;
      let reject!: (e: Error) => void;
      const reply = new Promise<Reply>((res, rej) => {
        resolve = (m) => res({ message: m } as unknown as Reply);
        reject = rej;
      });
      pending.push({ command, options, resolve, reject });
      return { id: pending.length, reply };
    },
    cancel: (id: number) => {
      cancelled.push(id);
      pending[id - 1]?.reject(new Error("cancelled"));
    },
  };
  const service = new MaxValueService(link, { document: () => null, accuracy: () => "normal" }, clock);
  const advance = async (ms: number) => {
    now += ms;
    const due = timers.filter((t) => t.at <= now);
    timers = timers.filter((t) => t.at > now);
    for (const t of due) t.fn();
    await Promise.resolve();
  };
  return { service, pending, cancelled, advance };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function documentWith(radius: number, edges: string[] = ["f2:end:l1"]): HalfCubeDocument {
  return {
    format: 3,
    settings: { lengthUnit: "mm" },
    parameters: [],
    components: [{ id: "root", name: "Teil", bodies: [{ id: "b1", name: "Körper1", createdBy: "f2" }] }],
    timeline: [
      { id: "f2", type: "extrude" },
      { id: "f3", type: "fillet", sets: [{ edges: edges.map((edge) => ({ body: "b1", edge })), radius: { value: radius, unit: "mm" } }] },
    ],
  } as unknown as HalfCubeDocument;
}

const request = (doc: HalfCubeDocument, extra: Partial<MaxRequest> = {}): MaxRequest => ({
  document: doc,
  accuracy: "normal",
  step: "f3",
  field: "sets[0].radius",
  isolate: "sets[0].edges",
  direction: "up",
  tolerance: 0.0025,
  ...extra,
});

const answer = (m: Partial<MaxValueResult>): MaxValueResult => ({
  type: "maxValueResult",
  replyTo: 1,
  step: "f3",
  field: "sets[0].radius",
  direction: "up",
  state: "found",
  valid: 9.999,
  invalid: 10.001,
  bound: 72.8,
  tries: 14,
  timeMs: 120,
  ...m,
});

describe("valueAtPath", () => {
  it("follows field names and indexes like the engine, and finds nothing on a wrong path", () => {
    const step = valueAtPath(documentWith(3), "timeline[1]");
    expect(valueAtPath(step, "sets[0].radius")).toEqual({ value: 3, unit: "mm" });
    expect(valueAtPath(step, "sets[1].radius")).toBeUndefined();
    expect(valueAtPath(step, "sets.radius")).toBeUndefined();
    expect(valueAtPath(step, "sets[0]..radius")).toBeUndefined();
  });
});

describe("the service of the largest value", () => {
  it("leaves the value out of the key: another radius is the same search, other edges are another", () => {
    const { service } = rig();
    expect(service.keyOf(request(documentWith(3)))).toBe(service.keyOf(request(documentWith(17.5))));
    expect(service.keyOf(request(documentWith(3)))).not.toBe(service.keyOf(request(documentWith(3, ["f2:end:l2"]))));
    expect(service.keyOf(request(documentWith(3)))).not.toBe(service.keyOf(request(documentWith(3), { direction: "down" })));
  });

  it("sends the search with the value the preview built as known, and keeps the answer for the next watch", async () => {
    const { service, pending } = rig();
    const seen: MaxResult[] = [];
    const off = service.watch(request(documentWith(3), { knownValid: 3 }), (r) => seen.push(r));
    expect(seen).toEqual([{ state: "calc" }]);
    expect(pending).toHaveLength(1);
    expect(pending[0]!.command).toMatchObject({ type: "model.maxValue", step: "f3", field: "sets[0].radius", isolate: "sets[0].edges", direction: "up", knownValid: 3, timeLimitMs: 2000 });
    expect(pending[0]!.command).not.toHaveProperty("displayAccuracy");
    pending[0]!.resolve(answer({ limit: { problem: "fillet_failed", element: 0, body: "b1", kind: "edge", name: "f2:end:l1" } }));
    await flush();
    expect(seen.at(-1)).toMatchObject({ state: "found", valid: 9.999, invalid: 10.001, limit: { element: 0 } });
    off();
    // Typing another radius: the same choice, answered at once without asking again.
    const again: MaxResult[] = [];
    service.watch(request(documentWith(8)), (r) => again.push(r));
    expect(again).toEqual([expect.objectContaining({ state: "found", valid: 9.999 })]);
    expect(pending).toHaveLength(1);
  });

  it("goes on after a pause from what an interrupted search knew, and stops at the time budget over all pieces", async () => {
    const { service, pending, advance } = rig();
    const seen: MaxResult[] = [];
    service.watch(request(documentWith(3)), (r) => seen.push(r));
    pending[0]!.resolve(answer({ state: "interrupted", valid: 5, invalid: 20, tries: 3, timeMs: 900 }));
    await flush();
    expect(pending).toHaveLength(1);
    await advance(MAX_RESUME_DELAY_MS);
    expect(pending).toHaveLength(2);
    expect(pending[1]!.command).toMatchObject({ knownValid: 5, knownInvalid: 20, timeLimitMs: 1100 });
    pending[1]!.resolve(answer({ state: "interrupted", valid: 8, invalid: 12, tries: 3, timeMs: 1200 }));
    await flush();
    // 2.1 s spent in all: not determined, no further piece.
    expect(seen.at(-1)).toEqual({ state: "unknown", reason: "time" });
    await advance(MAX_RESUME_DELAY_MS);
    expect(pending).toHaveLength(2);
  });

  it("takes the budget of the request when it has one (a test of the search itself), and still keeps it out of the key", async () => {
    const { service, pending, advance } = rig();
    expect(service.keyOf(request(documentWith(3), { budgetMs: 20_000 }))).toBe(service.keyOf(request(documentWith(3))));
    const seen: MaxResult[] = [];
    service.watch(request(documentWith(3), { budgetMs: 5000 }), (r) => seen.push(r));
    expect(pending[0]!.command).toMatchObject({ timeLimitMs: 5000 });
    pending[0]!.resolve(answer({ state: "interrupted", valid: 5, invalid: 20, tries: 3, timeMs: 2500 }));
    await flush();
    await advance(MAX_RESUME_DELAY_MS);
    // 2.5 s of 5 s spent: the next piece gets the rest, and 2.5 s more is not yet "not determined" (it is after the default 2 s budget).
    expect(pending[1]!.command).toMatchObject({ knownValid: 5, knownInvalid: 20, timeLimitMs: 2500 });
    expect(seen.at(-1)).toEqual({ state: "calc" });
    pending[1]!.resolve(answer({ state: "interrupted", valid: 8, invalid: 12, tries: 3, timeMs: 2500 }));
    await flush();
    expect(seen.at(-1)).toEqual({ state: "unknown", reason: "time" });
  });

  it("never lets a search outlast its request: a larger budget is cut below the request timeout and within the protocol's time limit", async () => {
    const protocolMax = (JSON.parse(readFileSync("protocol/parts/model/max-value.json", "utf8")) as { commands: Record<string, { fields: { timeLimitMs: { maximum: number } } }> }).commands["model.maxValue"]!.fields.timeLimitMs.maximum;
    expect(MAX_TIME_LIMIT_MS).toBeLessThanOrEqual(protocolMax);
    expect(searchBudgetMs(undefined)).toBe(MAX_TIME_BUDGET_MS);
    expect(searchBudgetMs(5000)).toBe(5000);
    for (const asked of [30_000, 60_000, 600_000, Number.MAX_SAFE_INTEGER, Infinity]) {
      const budget = searchBudgetMs(asked);
      expect(budget).toBeLessThanOrEqual(MAX_REQUEST_TIMEOUT_MS - MAX_REQUEST_RESERVE_MS);
      expect(budget).toBeLessThanOrEqual(protocolMax);
    }
    expect(searchBudgetMs(Number.NaN)).toBe(MAX_TIME_BUDGET_MS);
    expect(searchBudgetMs(-5)).toBe(1);
    // Through the service: the limit of the first piece the engine gets is the cut budget, below the timeout of that very request.
    const { service, pending } = rig();
    service.watch(request(documentWith(3), { budgetMs: 120_000 }), () => undefined);
    const limit = pending[0]!.command.timeLimitMs as number;
    expect(limit).toBe(MAX_REQUEST_TIMEOUT_MS - MAX_REQUEST_RESERVE_MS);
    expect(limit).toBeLessThan(pending[0]!.options!.timeoutMs!);
    expect(limit).toBeLessThanOrEqual(protocolMax);
  });

  it("says the time limit and a failure as not determined, and asks again where the steps before were not cached", async () => {
    const { service, pending } = rig();
    const seen: MaxResult[] = [];
    service.watch(request(documentWith(3)), (r) => seen.push(r));
    pending[0]!.resolve(answer({ state: "none", valid: 0, invalid: undefined, tries: 0, timeMs: 0 }));
    await flush();
    expect(seen.at(-1)).toEqual({ state: "unknown", reason: "failed" });
    expect(service.known(request(documentWith(3)))).toBeNull();
    const other: MaxResult[] = [];
    service.watch(request(documentWith(3, ["f2:end:l3"])), (r) => other.push(r));
    pending[1]!.resolve(answer({ state: "timeLimit", valid: 4, invalid: 30, tries: 16, timeMs: 2000 }));
    await flush();
    expect(other.at(-1)).toEqual({ state: "unknown", reason: "time" });
  });

  it("runs one search at a time and cancels in the engine the one nobody watches any more", async () => {
    const { service, pending, cancelled } = rig();
    const offA = service.watch(request(documentWith(3)), () => undefined);
    service.watch(request(documentWith(3, ["f2:end:l2"])), () => undefined);
    expect(pending).toHaveLength(1);
    offA();
    expect(cancelled).toEqual([1]);
    await flush();
    expect(pending).toHaveLength(2);
    expect((pending[1]!.command["document"] as HalfCubeDocument).timeline[1]).toMatchObject({ sets: [{ edges: [{ edge: "f2:end:l2" }] }] });
  });

  it("asks again for a search whose choice is watched again before its cancel took effect, and keeps no failure for a cancel", async () => {
    const { service, pending, cancelled } = rig();
    const seen: MaxResult[] = [];
    const off = service.watch(request(documentWith(3)), () => undefined);
    // The dialog closes and opens again in the same tick: the cancel of the first request is still in flight.
    off();
    service.watch(request(documentWith(3)), (r) => seen.push(r));
    expect(cancelled).toEqual([1]);
    await flush();
    expect(seen).toEqual([{ state: "calc" }]);
    expect(pending, "sent again").toHaveLength(2);
    expect(service.known(request(documentWith(3))), "the cancel is not the answer").toBeNull();
    pending[1]!.resolve(answer({}));
    await flush();
    expect(seen.at(-1)).toMatchObject({ state: "found", valid: 9.999 });
  });

  it("takes the engine's own cancelled answer as no answer too, and a failure of another kind still ends the search", async () => {
    const { service, pending } = rig();
    const seen: MaxResult[] = [];
    service.watch(request(documentWith(3)), (r) => seen.push(r));
    // Cancelled by somebody else (not by this service) while it is watched: asked again.
    const message = { type: "error", code: "cancelled", message: "Command was cancelled." } as unknown as ErrorMessage;
    pending[0]!.reject(new EngineCommandError(message, 1));
    await flush();
    expect(seen).toEqual([{ state: "calc" }]);
    expect(pending).toHaveLength(2);
    pending[1]!.reject(new Error("The engine process ended."));
    await flush();
    expect(seen.at(-1)).toEqual({ state: "unknown", reason: "failed" });
    expect(pending).toHaveLength(2);
  });

  it("sends nothing after it is disposed, also when the cancel of the running search comes back later", async () => {
    const { service, pending } = rig();
    service.watch(request(documentWith(3)), () => undefined);
    service.dispose();
    await flush();
    expect(pending).toHaveLength(1);
  });
});
