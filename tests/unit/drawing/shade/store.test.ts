// What the filled views of a sheet are made from, the worker they are calculated in, and the store that keeps the pictures.
import { describe, expect, it, vi } from "vitest";
import { shadeInWorker } from "../../../../app/src/drawing/shade/job.ts";
import { planShades, shadeRequest, type ShadePlan, type ShadeViewInput } from "../../../../app/src/drawing/shade/plan.ts";
import { shadePicture } from "../../../../app/src/drawing/shade/raster.ts";
import { ShadeStore, type ShadeStoreOptions } from "../../../../app/src/drawing/shade/store.ts";
import type { ShadePicture, ShadeRequest } from "../../../../app/src/drawing/types.ts";
import { basisOf } from "../../../../app/src/drawing/viewspace.ts";
import { boxView, docWith } from "../../render/helpers.ts";

const bodies = [boxView("b1", [0, 0, 0], [10, 10, 10]), boxView("b2", [20, 0, 0], [10, 10, 10])];
const doc = docWith([{ id: "b1" }, { id: "b2" }]);
const entries = [{ body: "b1", path: [], name: "A" }, { body: "b2", path: [], name: "B" }];
const input = (over: Partial<ShadeViewInput> = {}): ShadeViewInput => ({ basis: basisOf("pictorial"), box: { minU: -5, maxU: 25, minV: -5, maxV: 20 }, factor: 1, entries, ...over });
const planOf = (over: Partial<ShadeViewInput> = {}, of = doc, shown = bodies): ShadePlan => {
  const plan = planShades(of, shown, new Map([["v", input(over)]])).get("v")!;
  if ("refused" in plan) throw new Error(plan.refused);
  return plan;
};

describe("the plan of a filled view", () => {
  it("names the same picture for the same input", () => {
    expect(planOf().key).toBe(planOf().key);
  });

  it("names another picture for another colour, place, scale, body left out or way of looking", () => {
    const appearance = { id: "a1", name: "Rot", baseColor: "#c00000", metalness: 0, roughness: 0.5, source: "custom" } as const;
    const red = docWith([{ id: "b1", appearance: "a1" }, { id: "b2" }], { appearances: [appearance] });
    const redFace = docWith([{ id: "b1", faceAppearances: [{ face: "f1:side0", appearance: "a1" }] }, { id: "b2" }], { appearances: [appearance] });
    const moved = [{ ...entries[0]!, place: { move: { x: 0, y: 0, z: 5 }, turn: { x: 0, y: 0, z: 0, w: 1 } } }, entries[1]!];
    const keys = [planOf(), planOf({}, red), planOf({}, redFace), planOf({ factor: 2 }), planOf({ skip: new Set([1]) }), planOf({ entries: moved }), planOf({ basis: basisOf("front") })].map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(planOf({}, red).parts[0]!.color).toBe("#c00000");
    expect([...planOf({}, redFace).parts[0]!.faceColors!]).toEqual([[0, "#c00000"]]);
  });

  it("leaves out what the view leaves out, and mesh bodies", () => {
    expect(planOf({ skip: new Set([0]) }).parts.map((p) => p.body.id)).toEqual(["b2"]);
    const mesh = [bodies[0]!, { ...bodies[1]!, kind: "mesh" as const }];
    expect(planOf({}, doc, mesh).parts.map((p) => p.body.id)).toEqual(["b1"]);
  });

  it("takes the very fine meshes only above four to one", () => {
    expect(planOf({ factor: 4 }).fine).toBe(false);
    expect(planOf({ factor: 5 }).fine).toBe(true);
  });

  it("refuses a view with too many triangles, and one without an outline", () => {
    const many = [{ ...bodies[0]!, mesh: { ...bodies[0]!.mesh, indices: new Uint32Array(3 * 6_000_000) } }];
    expect(planShades(doc, many, new Map([["v", input({ entries: [entries[0]!, entries[0]!] })]])).get("v")).toEqual({ refused: "tooMany" });
    expect(planShades(doc, bodies, new Map([["v", input({ box: { minU: 0, maxU: Infinity, minV: 0, maxV: 1 } })]])).get("v")).toEqual({ refused: "failed" });
  });

  it("makes one mesh of a body however often it is there, in arrays of its own", () => {
    const twice = planOf({ entries: [entries[0]!, { ...entries[0]!, place: { move: { x: 15, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } } }] });
    const request = shadeRequest(twice);
    expect(request.bodies).toHaveLength(2);
    expect(request.bodies[0]!.mesh).toBe(request.bodies[1]!.mesh);
    expect(request.bodies[0]!.mesh.indices.buffer).not.toBe(bodies[0]!.mesh.indices.buffer);
    expect(shadePicture(request).rgb.some((v) => v !== 255)).toBe(true);
  });
});

/** A worker that answers like shade.worker.ts, or not at all. */
function fakeWorker(answer: boolean) {
  const listeners = new Map<string, (event: unknown) => void>();
  const worker = {
    terminated: false,
    transferred: 0,
    addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
    postMessage(request: ShadeRequest, transfer: Transferable[]) {
      worker.transferred = transfer.length;
      if (answer) queueMicrotask(() => listeners.get("message")!({ data: { ok: true, picture: shadePicture(request) } }));
    },
    terminate: () => void (worker.terminated = true),
  };
  return worker;
}

describe("the worker job", () => {
  it("hands the arrays over, answers and ends the worker", async () => {
    const worker = fakeWorker(true);
    const picture = await shadeInWorker(shadeRequest(planOf()), new AbortController().signal, () => worker as unknown as Worker);
    expect(picture.rgb.length).toBe(picture.columns * picture.rows * 3);
    expect(worker.transferred).toBe(8);
    expect(worker.terminated).toBe(true);
  });

  it("ends the worker when nobody wants the picture any more", async () => {
    const worker = fakeWorker(false), control = new AbortController();
    const running = shadeInWorker(shadeRequest(planOf()), control.signal, () => worker as unknown as Worker);
    control.abort(new Error("enough"));
    await expect(running).rejects.toThrow("enough");
    expect(worker.terminated).toBe(true);
  });
});

/** A store whose pictures are calculated only when the test says so. */
function scripted(over: Partial<ShadeStoreOptions> = {}) {
  const jobs: { request: ShadeRequest; signal: AbortSignal; finish: () => void; fail: (error: Error) => void }[] = [];
  const changed = vi.fn<() => void>();
  const store = new ShadeStore({
    analysis: { request: () => Promise.reject(new Error("no engine")) },
    changed,
    run: (request, signal) =>
      new Promise<ShadePicture>((resolve, reject) => jobs.push({ request, signal, finish: () => resolve(shadePicture(request)), fail: reject })),
    ...over,
  });
  return { store, jobs, changed };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the store of pictures", () => {
  it("calculates one after the other and keeps what it has", async () => {
    const { store, jobs, changed } = scripted();
    const a = planOf(), b = planOf({ factor: 2 });
    store.want([a, b]);
    await tick();
    expect(jobs).toHaveLength(1);
    expect(store.answer(a)).toEqual({ state: "pending" });
    jobs[0]!.finish();
    await tick();
    expect(store.answer(a)).toEqual({ state: "ok", key: a.key, columns: a.columns, rows: a.rows });
    expect(store.picture(a.key)!.rgb.length).toBe(a.columns * a.rows * 3);
    expect(changed).toHaveBeenCalledTimes(1);
    jobs[1]!.finish();
    await tick();
    store.want([a, b]);
    await tick();
    expect(jobs).toHaveLength(2);
  });

  it("stops a calculation that is not wanted any more, and lets a late end be", async () => {
    const { store, jobs } = scripted();
    const a = planOf(), b = planOf({ factor: 2 });
    store.want([a]);
    await tick();
    store.want([b]);
    await tick();
    expect(jobs[0]!.signal.aborted).toBe(true);
    jobs[0]!.finish();
    jobs[1]!.finish();
    await tick();
    expect(store.answer(a)).toEqual({ state: "pending" });
    expect(store.answer(b).state).toBe("ok");
  });

  it("gives up after the time limit, and tries again on retry", async () => {
    const { store, jobs } = scripted({ timeoutMs: 5 });
    const a = planOf();
    store.want([a]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(store.answer(a)).toEqual({ state: "none", reason: "tooLong" });
    store.retry();
    await tick();
    expect(jobs).toHaveLength(2);
    store.dispose();
  });

  it("does not count how long it waits for a busy engine, only the filling itself", async () => {
    const request = async (command: { body: string }) => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return { message: { meshKey: bodies.find((b) => b.id === command.body)!.meshKey, triangleCount: 0 }, payload: null };
    };
    const { store, jobs } = scripted({ timeoutMs: 200, analysis: { request } as unknown as ShadeStoreOptions["analysis"] });
    const fine = planOf({ factor: 5 });
    expect(fine.fine).toBe(true);
    store.want([fine]);
    await vi.waitFor(() => expect(jobs).toHaveLength(1));
    expect(store.answer(fine)).toEqual({ state: "pending" });
    await vi.waitFor(() => expect(store.answer(fine)).toEqual({ state: "none", reason: "tooLong" }));
    expect(jobs[0]!.signal.aborted).toBe(true);
  });

  it("gives up what the user cancels, and says why a refused one has no picture", async () => {
    const { store, jobs, changed } = scripted();
    const a = planOf();
    store.want([a]);
    await tick();
    store.cancel();
    expect(jobs[0]!.signal.aborted).toBe(true);
    expect(store.answer(a)).toEqual({ state: "none", reason: "failed" });
    expect(changed).toHaveBeenCalled();
    expect(store.answer({ refused: "tooMany" })).toEqual({ state: "none", reason: "tooMany" });
  });

  it("lets an output wait for its picture, also while the screen wants another one, and lets it give up", async () => {
    const { store, jobs } = scripted();
    const screen = planOf(), paper = planOf({ factor: 2 });
    const waiting = store.make(paper);
    await tick();
    store.want([screen]);
    expect(jobs[0]!.signal.aborted).toBe(false);
    jobs[0]!.finish();
    await expect(waiting).resolves.toMatchObject({ state: "ok", picture: { key: paper.key } });

    const control = new AbortController();
    const other = store.make(planOf({ factor: 3 }), control.signal);
    control.abort(new Error("cancelled"));
    await expect(other).rejects.toThrow("cancelled");
  });

  it("keeps the wanted pictures even when they are more than it may hold, and lets go of the others", async () => {
    const { store, jobs } = scripted({ cacheBytes: 1 });
    const a = planOf(), b = planOf({ factor: 2 }), c = planOf({ factor: 3 });
    store.want([a, b]);
    await tick();
    jobs[0]!.finish();
    await tick();
    jobs[1]!.finish();
    await tick();
    expect([store.picture(a.key), store.picture(b.key)].every(Boolean)).toBe(true);
    store.want([c]);
    await tick();
    jobs[2]!.finish();
    await tick();
    expect([store.picture(a.key), store.picture(b.key), store.picture(c.key)].map(Boolean)).toEqual([false, false, true]);
  });

  it("asks the engine for the very fine mesh, and drops the view of a body that is another one by now", async () => {
    const asked: string[] = [];
    const { store, jobs, changed } = scripted({
      analysis: {
        request: ((command: { body: string }) => {
          asked.push(command.body);
          return Promise.resolve({ message: { meshKey: "newer", triangleCount: 1 }, payload: null });
        }) as never,
      },
    });
    const fine = planOf({ factor: 8 });
    const outcome = await store.make(fine);
    expect(asked).toEqual(["b1"]);
    expect(outcome).toEqual({ state: "none", reason: "failed" });
    expect(jobs).toHaveLength(0);
    expect(store.answer(fine)).toEqual({ state: "pending" });
    expect(changed).not.toHaveBeenCalled();
  });
});
