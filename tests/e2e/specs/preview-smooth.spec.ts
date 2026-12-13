// Smooth preview (roadmap 3.4, part D): the view keeps turning smoothly while a dialog's preview is computed again and again, and an old
// preview that a newer value has replaced is dropped instead of computed to the end. In the real program with the real engine: a plate with
// many holes (every new value of the first step rebuilds all of them, so one preview takes noticeable time), turned on a fixed path for a few
// seconds first alone and then while a new value is sent every 30 ms (what dragging a slider or typing a number does).
//
// NOT part of the standing suite, because a time says something only on a quiet machine with a real GPU; the same switch as the other
// performance tests:
//
//   HALFCUBE_PERF=1 node tests/e2e/run.mjs preview-smooth --workers=1
//
// HALFCUBE_PERF_RUN=<name> names the output folder (_build/perf/<name>/preview-smooth.json). Measured: the time between two screen frames
// while turning (the page's animation frames, so a blocked page shows as a long gap), alone and with previews; how many values were sent
// and how many of them the engine got to see at all (the others were replaced while they waited); how long the engine kept working on
// values nobody waited for any more; and the time from the last value to the shown answer. Checked on every machine: the answer shown last
// is the one for the last value (so no stale answer wins), at least one value was dropped before it reached the engine, and nothing took
// longer than a generous bound; the frame budget itself is only reported (and asserted on a real GPU, like viewport-perf.spec.ts).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { cylinderOn, boxOn, documentWith, look, openScene, type V3 } from "../support/inspect.ts";
import { expect, test } from "../support/files.ts";
import { repoRoot } from "../support/paths.ts";

const enabled = process.env.HALFCUBE_PERF === "1";
const run = process.env.HALFCUBE_PERF_RUN ?? new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const outDir = join(repoRoot, "_build", "perf", run);

const FRONT: V3 = [0.45, -0.75, 0.55];
/** Holes per side of the plate (the count is the square of it) and the time of one turn of the camera, in ms. */
const SIDE = Number(process.env.HALFCUBE_PERF_HOLES ?? 12);
const TURN_MS = 3000;
/** The pace of the new values while dragging, in ms. */
const EVERY_MS = 30;

/** A box 400 x 400 x 10 with SIDE x SIDE holes cut one after the other: every change of the box rebuilds all the cuts. */
const holePlate = () => {
  const step = 400 / SIDE;
  const holes = Array.from({ length: SIDE * SIDE }, (_, i) =>
    cylinderOn(`f${i + 2}`, `Hole${i + 1}`, [-200 + step / 2 + step * (i % SIDE), -200 + step / 2 + step * Math.floor(i / SIDE)], step * 0.4, 10, { operation: "cut", body: "b1" }),
  );
  return documentWith([boxOn("f1", "Plate", [0, 0], [400, 400, 10], { body: "b1" }), ...holes], [{ id: "b1", name: "Plate", createdBy: "f1" }]);
};

interface Frames {
  frames: number;
  medianMs: number;
  p95Ms: number;
  p99Ms: number;
  longestMs: number;
  over34Ms: number;
}

interface Hooks {
  __halfcube: {
    viewport: { getCameraPose(): { target: V3; eye: V3; up: V3 }; setCameraPose(pose: unknown, animate?: boolean): void; whenIdle(): Promise<void> };
    model: {
      sync: {
        lastRevision: number;
        setPreview(p: { build: (doc: { timeline: { id: string; height?: unknown }[] }) => unknown; features: string[] }): Promise<{ kind: string }>;
        clearPreview(): Promise<{ kind: string }>;
      };
      getModelView(): { purpose: string | null; pending: boolean; bodies: { preview: boolean; mesh: { positions: Float32Array } }[] };
    };
  };
}

interface Turn {
  frames: Frames;
  /** Values sent, requests that reached the engine, and how the answers came out. */
  submitted: number;
  sentToEngine: number;
  droppedBeforeEngine: number;
  answers: { done: number; superseded: number; failed: number };
  /** From the last value to the answer for it, and the height the last answer shows (null without previews). */
  lastAnswerMs: number | null;
  shownHeight: number | null;
  lastValue: number | null;
}

/** Turns the camera for TURN_MS on a circle around the target; with `previews` a new value of the plate's height goes out every EVERY_MS. */
async function turn(page: Page, previews: boolean): Promise<Turn> {
  return page.evaluate(
    async ([ms, every, withPreviews]) => {
      const h = (window as unknown as Hooks).__halfcube;
      const pose = h.viewport.getCameraPose();
      const offset = [pose.eye[0] - pose.target[0], pose.eye[1] - pose.target[1], pose.eye[2] - pose.target[2]] as const;
      const about = (v: readonly number[], a: number): V3 => [v[0]! * Math.cos(a) - v[1]! * Math.sin(a), v[0]! * Math.sin(a) + v[1]! * Math.cos(a), v[2]!];
      const gaps: number[] = [];
      const answers = { done: 0, superseded: 0, failed: 0 };
      let submitted = 0;
      let lastValue: number | null = null;
      const sent: { at: number; last: Promise<{ kind: string }> | null } = { at: 0, last: null };
      const revisionBefore = h.model.sync.lastRevision;
      const send = () => {
        submitted++;
        // The value wanders between 10 and 30 mm in steps of 0.5, as a slider does.
        const value = 10 + (submitted % 40) * 0.5;
        lastValue = value;
        sent.at = performance.now();
        const asked = h.model.sync.setPreview({
          build: (doc) => ({ ...doc, timeline: doc.timeline.map((f) => (f.id === "f1" ? { ...f, height: { value, unit: "mm" } } : f)) }),
          features: ["f1"],
        });
        sent.last = asked;
        void asked.then((r) => {
          if (r.kind === "done") answers.done++;
          else if (r.kind === "superseded") answers.superseded++;
          else answers.failed++;
        });
      };
      const timer = withPreviews ? setInterval(send, every) : null;
      const start = performance.now();
      let before = start;
      await new Promise<void>((resolve) => {
        const tick = (now: number) => {
          gaps.push(now - before);
          before = now;
          const a = ((now - start) / ms) * 2 * Math.PI;
          const e = about(offset, a);
          const u = about(pose.up, a);
          h.viewport.setCameraPose({ ...pose, eye: [pose.target[0] + e[0], pose.target[1] + e[1], pose.target[2] + e[2]], up: u }, false);
          if (now - start < ms) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
      if (timer !== null) clearInterval(timer);
      let lastAnswerMs: number | null = null;
      let shownHeight: number | null = null;
      if (sent.last !== null) {
        const result = await sent.last;
        lastAnswerMs = performance.now() - sent.at;
        if (result.kind === "done") {
          const body = h.model.getModelView().bodies.find((b) => b.preview) ?? h.model.getModelView().bodies[0];
          if (body) shownHeight = Math.max(...Array.from(body.mesh.positions).filter((_, i) => i % 3 === 2));
        }
        await h.model.sync.clearPreview();
      }
      const sorted = gaps.slice(1).sort((a, b) => a - b);
      const at = (p: number) => Math.round((sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0) * 10) / 10;
      const sentToEngine = h.model.sync.lastRevision - revisionBefore;
      return {
        frames: { frames: sorted.length, medianMs: at(0.5), p95Ms: at(0.95), p99Ms: at(0.99), longestMs: Math.round((sorted.at(-1) ?? 0) * 10) / 10, over34Ms: sorted.filter((g) => g > 34).length },
        submitted,
        sentToEngine,
        droppedBeforeEngine: Math.max(0, submitted - sentToEngine),
        answers,
        lastAnswerMs: lastAnswerMs === null ? null : Math.round(lastAnswerMs),
        shownHeight,
        lastValue,
      } satisfies Turn;
    },
    [TURN_MS, EVERY_MS, previews] as const,
  );
}

test.describe("smooth preview", () => {
  test.skip(!enabled, "only with HALFCUBE_PERF=1");
  test.beforeEach(() => test.setTimeout(600_000));

  test("the view keeps turning while previews are computed again and again, and the answer shown last is the one for the last value", async ({ app }) => {
    const { page } = app;
    await openScene(app, await page.context().newCDPSession(page), holePlate(), 1, { renderer: "auto", scale: 1 });
    await look(page, [0, 0, 5], FRONT, 520);
    const adapter = await page.evaluate(async () => {
      const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ info?: { description?: string; vendor?: string } } | null> } }).gpu;
      const a = gpu ? await gpu.requestAdapter() : null;
      return a?.info ? `${a.info.vendor ?? ""} ${a.info.description ?? ""}`.trim() : null;
    });

    // One full rebuild alone, to know what a preview costs here.
    const rebuildMs = await page.evaluate(async () => {
      const h = (window as unknown as Hooks).__halfcube;
      const t = performance.now();
      await h.model.sync.setPreview({ build: (doc) => ({ ...doc, timeline: doc.timeline.map((f) => (f.id === "f1" ? { ...f, height: { value: 11, unit: "mm" } } : f)) }), features: ["f1"] });
      const took = performance.now() - t;
      await h.model.sync.clearPreview();
      return Math.round(took);
    });
    await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.whenIdle());

    await turn(page, false); // warm-up
    const alone = await turn(page, false);
    const loaded = await turn(page, true);
    const result = { run, adapter, holes: SIDE * SIDE, rebuildMs, turnMs: TURN_MS, everyMs: EVERY_MS, alone, loaded };
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "preview-smooth.json"), JSON.stringify(result, null, 2));
    console.log(`PERF preview-smooth ${JSON.stringify(result)}`);

    // What holds on every machine: the last answer shown is the one for the last value (a stale answer never wins) ...
    expect(loaded.answers.failed).toBe(0);
    expect(loaded.lastValue).not.toBeNull();
    expect(loaded.shownHeight).toBeCloseTo(loaded.lastValue!, 3);
    // ... values that a newer one replaced while they waited never reached the engine, and not every value was computed to the end ...
    expect(loaded.sentToEngine).toBeLessThan(loaded.submitted);
    expect(loaded.answers.superseded).toBeGreaterThan(0);
    // ... the answer for the last value comes in a time of the same order as one rebuild (a pile of old work would multiply it), and the page never stood still ...
    expect(loaded.lastAnswerMs!).toBeLessThan(Math.max(4 * rebuildMs, 2000));
    expect(loaded.frames.longestMs).toBeLessThan(500);
    // ... and on a real GPU the turn stays smooth: no frame over 33 ms more often than in the turn alone plus a few.
    if (adapter && /nvidia|amd|intel|apple/i.test(adapter) && !/swiftshader|basic render/i.test(adapter)) {
      expect(loaded.frames.p95Ms).toBeLessThan(Math.max(alone.frames.p95Ms * 1.5, 20));
      expect(loaded.frames.over34Ms).toBeLessThanOrEqual(alone.frames.over34Ms + Math.ceil(loaded.frames.frames * 0.02));
    }
    expect(app.errors).toEqual([]);
  });
});
