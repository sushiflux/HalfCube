// The silhouette candidates of large bodies come from a worker, small ones at once, and every result is kept per mesh (silhouette-jobs.ts).
import { describe, expect, it, vi } from "vitest";
import { SilhouetteJobs, type SilhouetteAnswer, type SilhouetteRequest } from "../../../app/src/viewport/silhouette-jobs.ts";
import { silhouetteCandidates, type SilhouetteCandidates } from "../../../app/src/viewport/silhouette.ts";
import { cylinderBody, torusBody } from "../../../app/src/dev/viewport-sample.ts";

// A mesh whose positions carry the marker `boom` makes the search throw (a badly broken mesh).
vi.mock("../../../app/src/viewport/silhouette.ts", async (importOriginal) => {
  const real = await importOriginal<{ silhouetteCandidates: typeof silhouetteCandidates }>();
  return { ...real, silhouetteCandidates: (m: Parameters<typeof silhouetteCandidates>[0]) => { if ((m.positions as unknown as { boom?: boolean }).boom) throw new Error("broken mesh"); return real.silhouetteCandidates(m); } };
});

/** A stand-in for the worker: answers every request in a later task, the way the real one does, and counts them. */
class FakeWorker extends EventTarget {
  requests = 0;
  terminated = false;
  failNext = false;
  postMessage(request: SilhouetteRequest): void {
    this.requests++;
    const fail = this.failNext;
    setTimeout(() => {
      if (fail) {
        this.dispatchEvent(Object.assign(new Event("error", { cancelable: true }), { message: "blocked" }));
        return;
      }
      const answer: SilhouetteAnswer = { id: request.id, candidates: silhouetteCandidates(request.mesh) };
      this.dispatchEvent(new MessageEvent("message", { data: answer }));
    }, 0);
  }
  terminate(): void {
    this.terminated = true;
  }
}

const broken = (body: ReturnType<typeof torusBody>): ReturnType<typeof torusBody> => {
  const positions = body.positions.slice();
  (positions as unknown as { boom: boolean }).boom = true;
  return { ...body, positions };
};
const quiet = async (run: () => Promise<void>): Promise<void> => {
  const warn = console.warn;
  console.warn = () => {};
  try { await run(); } finally { console.warn = warn; }
};
const tick = () => new Promise((r) => setTimeout(r, 10));

const later = (jobs: SilhouetteJobs, mesh: Parameters<SilhouetteJobs["get"]>[0]): { now: SilhouetteCandidates | null; arrived: Promise<SilhouetteCandidates> } => {
  let now: SilhouetteCandidates | null = null;
  const arrived = new Promise<SilhouetteCandidates>((resolve) => {
    now = jobs.get(mesh, resolve);
    if (now) resolve(now);
  });
  return { now, arrived };
};

describe("silhouette candidates off the main thread", () => {
  const large = torusBody("large", [0, 0, 0], 30, 10, 120, 60); // 14 400 triangles
  const small = cylinderBody("small", [0, 0], 5, 0, 10, 32);

  it("gives a small body its candidates at once, without the worker", () => {
    const worker = new FakeWorker();
    const jobs = new SilhouetteJobs({ start: () => worker as unknown as Worker });
    const now = jobs.get(small, () => { throw new Error("must not be called"); });
    expect(now?.count).toBe(silhouetteCandidates(small).count);
    expect(worker.requests).toBe(0);
  });

  it("sends a large body to the worker and calls back with exactly what the search finds", async () => {
    const worker = new FakeWorker();
    const jobs = new SilhouetteJobs({ start: () => worker as unknown as Worker });
    const { now, arrived } = later(jobs, large);
    expect(now).toBeNull();
    expect(jobs.pending).toBe(1);
    const c = await arrived;
    expect(worker.requests).toBe(1);
    expect(jobs.pending).toBe(0);
    expect(Array.from(c.positions)).toEqual(Array.from(silhouetteCandidates(large).positions));
  });

  it("keeps the result per mesh: the same mesh again (a new colour) is answered at once, a waiting second asker shares the request", async () => {
    const worker = new FakeWorker();
    const jobs = new SilhouetteJobs({ start: () => worker as unknown as Worker });
    const first = later(jobs, large);
    const second = later(jobs, { ...large });
    expect(second.now).toBeNull();
    const [a, b] = await Promise.all([first.arrived, second.arrived]);
    expect(a).toBe(b);
    expect(worker.requests).toBe(1);
    expect(jobs.get({ ...large, color: "#ff0000" } as typeof large, () => {})).toBe(a);
    // New arrays of the same numbers (a rebuild) are another mesh.
    const rebuilt = { ...large, positions: large.positions.slice() };
    expect(jobs.get(rebuilt, () => {})).toBeNull();
    expect(worker.requests).toBe(2);
  });

  it("searches on the main thread, one body per task, when there is no worker", async () => {
    const jobs = new SilhouetteJobs({ start: () => null });
    const { now, arrived } = later(jobs, large);
    expect(now).toBeNull();
    expect((await arrived).count).toBe(silhouetteCandidates(large).count);
  });

  it("falls back to the main thread when the worker fails, also for what it had already been sent", async () => {
    const worker = new FakeWorker();
    worker.failNext = true;
    const jobs = new SilhouetteJobs({ start: () => worker as unknown as Worker });
    const warn = console.warn;
    console.warn = () => {};
    try {
      const { arrived } = later(jobs, large);
      expect((await arrived).count).toBe(silhouetteCandidates(large).count);
      expect(worker.terminated).toBe(true);
      const next = later(jobs, torusBody("next", [0, 0, 0], 20, 5, 100, 50));
      expect((await next.arrived).count).toBeGreaterThan(0);
      expect(worker.requests).toBe(1);
    } finally {
      console.warn = warn;
    }
  });

  it("drops the outline of a body whose search throws on the main thread and goes on with the queue", async () => {
    await quiet(async () => {
      const jobs = new SilhouetteJobs({ start: () => null });
      const bad = later(jobs, broken(large));
      const good = later(jobs, torusBody("next", [0, 0, 0], 20, 5, 100, 50));
      expect((await bad.arrived).count).toBe(0);
      expect((await good.arrived).count).toBeGreaterThan(0);
      expect(jobs.pending).toBe(0);
      const again = later(jobs, torusBody("again", [0, 0, 0], 22, 5, 100, 50)); // the queue is not stuck
      expect((await again.arrived).count).toBeGreaterThan(0);
    });
  });

  it("gives a small body whose search throws no outline instead of throwing", async () => {
    await quiet(async () => {
      const jobs = new SilhouetteJobs({ start: () => null });
      expect(jobs.get(broken(small), () => {})?.count).toBe(0);
    });
  });

  it("logs a failing body once", async () => {
    const warn = console.warn;
    const calls: unknown[] = [];
    console.warn = (...a: unknown[]) => { calls.push(a); };
    try {
      const jobs = new SilhouetteJobs({ start: () => null });
      const bad = broken(large);
      await later(jobs, bad).arrived;
      await later(jobs, { ...bad }).arrived;
      expect(calls.length).toBe(1);
    } finally { console.warn = warn; }
  });

  it("drops only the body the worker could not search and keeps using the worker", async () => {
    await quiet(async () => {
      const worker = new FakeWorker();
      const original = worker.postMessage.bind(worker);
      worker.postMessage = (request) => {
        if ((request.mesh.positions as unknown as { boom?: boolean }).boom) {
          setTimeout(() => worker.dispatchEvent(new MessageEvent("message", { data: { id: request.id, failed: true } })), 0);
          return;
        }
        original(request);
      };
      const jobs = new SilhouetteJobs({ start: () => worker as unknown as Worker });
      expect((await later(jobs, broken(large)).arrived).count).toBe(0);
      expect((await later(jobs, large).arrived).count).toBeGreaterThan(0);
      expect(worker.terminated).toBe(false);
    });
  });

  it("falls back when the worker reports a message error or the hand-over throws", async () => {
    await quiet(async () => {
      const worker = new FakeWorker();
      worker.postMessage = () => { setTimeout(() => worker.dispatchEvent(Object.assign(new Event("messageerror", { cancelable: true }), { message: "x" })), 0); };
      const jobs = new SilhouetteJobs({ start: () => worker as unknown as Worker });
      expect((await later(jobs, large).arrived).count).toBeGreaterThan(0);
      const thrower = new FakeWorker();
      thrower.postMessage = () => { throw new Error("detached"); };
      const jobs2 = new SilhouetteJobs({ start: () => thrower as unknown as Worker });
      expect((await later(jobs2, large).arrived).count).toBeGreaterThan(0);
    });
  });

  it("ignores unknown and malformed replies, and drops a body whose reply is malformed", async () => {
    await quiet(async () => {
      const worker = new FakeWorker();
      worker.postMessage = (request) => {
        setTimeout(() => {
          for (const data of [null, "x", 5, {}, { id: 999, candidates: silhouetteCandidates(small) }, { id: "1" }]) worker.dispatchEvent(new MessageEvent("message", { data }));
          expect(jobs.pending).toBe(1);
          worker.dispatchEvent(new MessageEvent("message", { data: { id: request.id, candidates: { count: 3 } } }));
        }, 0);
      };
      const jobs = new SilhouetteJobs({ start: () => worker as unknown as Worker });
      expect((await later(jobs, large).arrived).count).toBe(0);
      expect(jobs.pending).toBe(0);
    });
  });

  it("keeps waiting when the worker is only slow (no reply is not an error)", async () => {
    const worker = new FakeWorker();
    worker.postMessage = () => {};
    const jobs = new SilhouetteJobs({ start: () => worker as unknown as Worker });
    expect(later(jobs, large).now).toBeNull();
    await tick();
    expect(jobs.pending).toBe(1);
  });
});
