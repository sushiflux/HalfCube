// Helpers of the engine soak test (specs/engine-soak.spec.ts): the seeded random numbers that choose the work and the injections (a failing run is
// repeated with its seed), the samples of the memory of the program and the verdict on their growth, and the state of the document as the soak
// compares it before and after an injection. Pure functions apart from `sampleMemory` and `documentState`, which read the running program.
import { spawnSync } from "node:child_process";
import type { ElectronApplication, Page } from "@playwright/test";

/**
 * True while a process with this pid exists AND is an engine (halfcube-engine.exe). Windows reuses pids, so "a process with this pid is alive" would call an
 * unrelated program a leaked engine after a few cycles.
 */
export function engineImageAlive(pid: number): boolean {
  if (process.platform !== "win32") return false;
  const r = spawnSync("tasklist", ["/FI", `PID eq ${pid}`, "/FI", "IMAGENAME eq halfcube-engine.exe", "/NH", "/FO", "CSV"], { encoding: "utf8" });
  return r.stdout.includes(`"${pid}"`);
}

/** A small seeded generator (mulberry32): the same seed gives the same sequence on every machine. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // A small seed (1, 2, 3) gives similar first values: let the generator run in before it is used.
  for (let i = 0; i < 16; i++) next();
  return next;
}

/** One of the items, chosen by weight. */
export function pickWeighted<T>(random: () => number, items: readonly { item: T; weight: number }[]): T {
  const total = items.reduce((sum, i) => sum + i.weight, 0);
  let at = random() * total;
  for (const { item, weight } of items) {
    at -= weight;
    if (at < 0) return item;
  }
  return items[items.length - 1]!.item;
}

/** An integer from `low` to `high`, both included. */
export const between = (random: () => number, low: number, high: number): number => low + Math.floor(random() * (high - low + 1));

// ---- memory ------------------------------------------------------------------------------------------------------------------------

export interface MemorySample {
  cycle: number;
  /** The main process of the program (Node): resident set and V8 heap, in bytes. */
  mainRss: number;
  mainHeapUsed: number;
  /** The page's JavaScript heap (Chromium), in bytes; 0 when the page does not report it. */
  rendererHeap: number;
  /** Working set of every process of the program that Electron lists (renderer, GPU, utility), summed, in bytes. */
  appProcesses: number;
}

export async function sampleMemory(electron: ElectronApplication, page: Page, cycle: number): Promise<MemorySample> {
  const main = await electron.evaluate(({ app }) => {
    const m = process.memoryUsage();
    return { rss: m.rss, heapUsed: m.heapUsed, processes: app.getAppMetrics().reduce((sum, p) => sum + p.memory.workingSetSize * 1024, 0) };
  });
  const rendererHeap = await page.evaluate(() => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0);
  return { cycle, mainRss: main.rss, mainHeapUsed: main.heapUsed, rendererHeap, appProcesses: main.processes };
}

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

export interface Growth {
  /** Median of the first and of the last third of the samples after the warm-up, in bytes. */
  first: number;
  last: number;
  /** Least-squares slope per cycle over the samples after the warm-up, in bytes. */
  slopePerCycle: number;
}

/** How a series grew: the samples of the first cycles (the warm-up: caches, JIT, the first documents) are left out. */
export function growthOf(values: readonly number[], warmUp: number): Growth {
  const rest = values.slice(warmUp);
  const third = Math.max(1, Math.floor(rest.length / 3));
  const first = median(rest.slice(0, third));
  const last = median(rest.slice(rest.length - third));
  const n = rest.length;
  const meanX = (n - 1) / 2;
  const meanY = rest.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  rest.forEach((y, x) => {
    num += (x - meanX) * (y - meanY);
    den += (x - meanX) ** 2;
  });
  return { first, last, slopePerCycle: den === 0 ? 0 : num / den };
}

/**
 * The verdict on a series that must stay bounded: the last third may exceed the first third by `allowance` bytes (plus `relative` of the first
 * third) at most. A leak that adds a fixed amount per cycle shows in the last third; a plateau (a cache that fills once) does not.
 * Returns a sentence when the series grew too much, else null.
 */
export function unboundedGrowth(name: string, values: readonly number[], warmUp: number, allowance: number, relative: number): string | null {
  if (values.length - warmUp < 6) return null;
  const g = growthOf(values, warmUp);
  const limit = g.first * (1 + relative) + allowance;
  if (g.last <= limit) return null;
  const mb = (v: number) => `${(v / 1048576).toFixed(1)} MB`;
  return `${name} grew: median of the first third ${mb(g.first)}, of the last third ${mb(g.last)} (limit ${mb(limit)}), slope ${mb(g.slopePerCycle)} per cycle`;
}

// ---- the document ------------------------------------------------------------------------------------------------------------------

export interface DocumentState {
  /** The steps as stored (ids, types, values), compared as text. */
  timeline: string;
  /** The names of the bodies and components as stored. */
  components: string;
  /** The committed bodies the engine reported: id, volume to six digits, face count. */
  bodies: { id: string; volume: number; faces: number }[];
  /** Ids of the bodies the document lists, sorted: the engine's bodies must be exactly these. */
  documentBodyIds: string[];
  /** Steps shown as failed in the timeline. */
  failedSteps: number;
  dirty: boolean;
}

/** Reads the state of the document and of the model the engine built from it (through the dev hooks of the page). */
export function documentState(page: Page): Promise<DocumentState> {
  return page.evaluate(() => {
    type Model = {
      document: { getSnapshot(): { timeline: Record<string, unknown>[]; components: { id: string; name: string; bodies: { id: string; name: string; visible: boolean }[] }[] }; isDirty: boolean };
      getModelView(): { bodies: { id: string; preview: boolean; volume: number; faces: unknown[] }[] };
    };
    const model = (window as unknown as { __halfcube: { model: Model } }).__halfcube.model;
    const snap = model.document.getSnapshot();
    const six = (v: number) => Number(v.toPrecision(6));
    // The same content gives the same text whatever order the keys were written in (a project read from a file lists them in another order).
    const sort = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(sort);
      if (v !== null && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, x]) => [k, sort(x)]));
      return v;
    };
    return {
      timeline: JSON.stringify(sort(snap.timeline)),
      components: JSON.stringify(sort(snap.components)),
      bodies: model
        .getModelView()
        .bodies.filter((b) => !b.preview)
        .map((b) => ({ id: b.id, volume: six(b.volume), faces: b.faces.length }))
        .sort((a, b) => (a.id < b.id ? -1 : 1)),
      documentBodyIds: snap.components.flatMap((c) => c.bodies.map((b) => b.id)).sort(),
      failedSteps: document.querySelectorAll('[data-testid^="timeline-step-"][data-state="error"]').length,
      dirty: model.document.isDirty,
    };
  });
}
