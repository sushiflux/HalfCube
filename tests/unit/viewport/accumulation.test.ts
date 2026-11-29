import { describe, expect, it } from "vitest";
import {
  accumulationWeight, EFFECT_ONLY_FRAMES, FADE_FRAMES, fadeOf, JITTER_RADIUS_PX, jitterNdc, jitterOf, radicalInverse, REST_DELAY_MS,
  REST_SAMPLE_CHOICES, RestAccumulator, restFrameCount, restJitter, sampleContributions, type FramePlan,
} from "../../../app/src/viewport/accumulation.ts";

describe("Halton sequence and sub-pixel shifts", () => {
  it("computes the radical inverse in base 2 and 3", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((i) => radicalInverse(i, 2))).toEqual([0, 0.5, 0.25, 0.75, 0.125, 0.625, 0.375, 0.875]);
    const base3 = [0, 1, 2, 3, 4, 5].map((i) => radicalInverse(i, 3));
    [0, 1 / 3, 2 / 3, 1 / 9, 4 / 9, 7 / 9].forEach((v, i) => expect(base3[i]).toBeCloseTo(v, 12));
  });

  it("stays in [0, 1) for every index", () => {
    for (let i = 0; i < 2000; i++) {
      for (const b of [2, 3]) {
        const r = radicalInverse(i, b);
        expect(r).toBeGreaterThanOrEqual(0);
        expect(r).toBeLessThan(1);
      }
    }
  });

  it("leaves sample 0 unshifted (it is the picture of a moving frame)", () => {
    expect(jitterOf(0)).toEqual([0, 0]);
    expect(jitterOf(-3)).toEqual([0, 0]);
  });

  it("shifts every other sample by less than JITTER_RADIUS_PX in each direction, each shift different", () => {
    const seen = new Set<string>();
    for (let k = 1; k < 64; k++) {
      const [x, y] = jitterOf(k);
      expect(Math.abs(x)).toBeLessThanOrEqual(JITTER_RADIUS_PX);
      expect(Math.abs(y)).toBeLessThanOrEqual(JITTER_RADIUS_PX);
      seen.add(`${x},${y}`);
    }
    expect(seen.size).toBe(63);
  });

  it("covers the shift square evenly: the mean shift of 16, 32 and 64 samples is close to the centre", () => {
    for (const n of [16, 32, 64]) {
      let sx = 0, sy = 0;
      for (let k = 0; k < n; k++) {
        const [x, y] = jitterOf(k);
        sx += x;
        sy += y;
      }
      expect(Math.abs(sx / n)).toBeLessThan(JITTER_RADIUS_PX * 0.15);
      expect(Math.abs(sy / n)).toBeLessThan(JITTER_RADIUS_PX * 0.15);
    }
  });

  it("puts samples into every quarter of the shift square within the first 16", () => {
    const quarters = new Set<string>();
    for (let k = 1; k < 16; k++) {
      const [x, y] = jitterOf(k);
      quarters.add(`${x >= 0 ? "+" : "-"}${y >= 0 ? "+" : "-"}`);
    }
    expect(quarters.size).toBe(4);
  });

  it("turns a shift in pixels into normalised device coordinates over the render size", () => {
    expect(jitterNdc([0.125, -0.0625], 1000, 500)).toEqual([0.00025, -0.00025]);
    // A full pixel is 2 / size in NDC (the range -1..1 spans the target).
    expect(jitterNdc([1, 1], 200, 100)).toEqual([0.01, 0.02]);
    // No division by zero for an empty target.
    expect(jitterNdc([1, 1], 0, 0)).toEqual([2, 2]);
  });

  it("shifts only when rest-image samples are on (effect-only frames are unshifted)", () => {
    expect(restJitter(5, 0)).toEqual([0, 0]);
    expect(restJitter(5, 16)).toEqual(jitterOf(5));
  });
});

describe("equal weights", () => {
  it("blends sample k with 1 / (k + 1); the first sample replaces what was there", () => {
    expect(accumulationWeight(0)).toBe(1);
    expect(accumulationWeight(1)).toBe(0.5);
    expect(accumulationWeight(3)).toBe(0.25);
    expect(accumulationWeight(-1)).toBe(1);
  });

  for (const n of [1, 8, 16, 32, 64]) {
    it(`gives each of ${n} samples the same share, together exactly 1`, () => {
      const c = sampleContributions(n);
      expect(c).toHaveLength(n);
      for (const share of c) expect(share).toBeCloseTo(1 / n, 12);
      expect(c.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 12);
    });
  }

  it("matches the arithmetic mean when the running blend is applied", () => {
    const values = Array.from({ length: 32 }, (_, i) => Math.sin(i * 1.7) * 100);
    let acc = 0;
    values.forEach((v, k) => (acc = acc + (v - acc) * accumulationWeight(k)));
    expect(acc).toBeCloseTo(values.reduce((s, v) => s + v, 0) / values.length, 10);
  });
});

describe("fade from the moving frame", () => {
  it("rises evenly over FADE_FRAMES and stays at 1", () => {
    const f = Array.from({ length: 10 }, (_, k) => fadeOf(k, 16));
    for (let k = 0; k < FADE_FRAMES; k++) expect(f[k]).toBeCloseTo((k + 1) / FADE_FRAMES, 12);
    for (let k = FADE_FRAMES - 1; k < 10; k++) expect(f[k]).toBe(1);
    for (let k = 1; k < 10; k++) expect(f[k]!).toBeGreaterThanOrEqual(f[k - 1]!);
  });

  it("is done by the last frame when there are fewer frames than FADE_FRAMES", () => {
    expect(fadeOf(2, 3)).toBe(1);
    expect(fadeOf(0, 1)).toBe(1);
  });
});

describe("number of rest frames", () => {
  it("is the sample count, EFFECT_ONLY_FRAMES for effects alone, 0 for nothing", () => {
    for (const n of REST_SAMPLE_CHOICES.filter((c) => c > 0)) {
      expect(restFrameCount(n, false)).toBe(n);
      expect(restFrameCount(n, true)).toBe(n);
    }
    expect(restFrameCount(0, true)).toBe(EFFECT_ONLY_FRAMES);
    expect(restFrameCount(0, false)).toBe(0);
  });
});

/** Runs plan + commit like the viewport does and returns the plans. */
function drive(acc: RestAccumulator, steps: { cameraMoved?: boolean; gesture?: boolean; now: number }[]): FramePlan[] {
  return steps.map((s) => {
    const plan = acc.plan({ cameraMoved: s.cameraMoved ?? false, gesture: s.gesture ?? false, now: s.now });
    acc.commit(plan, s.now);
    return plan;
  });
}

const restSamplesOf = (plans: FramePlan[]) => plans.filter((p) => p.kind === "rest").map((p) => (p.kind === "rest" ? p.sample : -1));

describe("RestAccumulator", () => {
  it("draws nothing extra without rest frames", () => {
    const acc = new RestAccumulator();
    acc.configure(0, false);
    expect(acc.frameCount).toBe(0);
    expect(acc.plan({ cameraMoved: false, gesture: false, now: 0 })).toEqual({ kind: "present" });
    expect(acc.wantsMore).toBe(false);
  });

  it("starts the first rest image at sample 0 without a fade, runs to the sample count, then stops", () => {
    const acc = new RestAccumulator();
    acc.configure(16, false);
    const plans = drive(acc, Array.from({ length: 20 }, (_, i) => ({ now: i * 8 })));
    expect(restSamplesOf(plans)).toEqual(Array.from({ length: 16 }, (_, i) => i));
    const first = plans[0]!;
    expect(first).toMatchObject({ kind: "rest", sample: 0, weight: 1, fade: 1, fromMotion: false, last: false, jitter: [0, 0] });
    expect(plans[15]).toMatchObject({ kind: "rest", sample: 15, last: true, weight: 1 / 16 });
    expect(plans.slice(16).every((p) => p.kind === "present")).toBe(true);
    expect(acc.wantsMore).toBe(false);
    expect(acc.samplesDone).toBe(16);
  });

  it("wants more frames until the rest image is complete", () => {
    const acc = new RestAccumulator();
    acc.configure(16, false);
    drive(acc, [{ now: 0 }]);
    expect(acc.wantsMore).toBe(true);
    drive(acc, Array.from({ length: 15 }, (_, i) => ({ now: 10 + i })));
    expect(acc.wantsMore).toBe(false);
  });

  it("draws moving frames while the camera moves or a drag is held, and restarts after REST_DELAY_MS with a fade", () => {
    const acc = new RestAccumulator();
    acc.configure(16, true);
    drive(acc, Array.from({ length: 16 }, (_, i) => ({ now: i })));
    const moving = drive(acc, [{ cameraMoved: true, now: 100 }, { gesture: true, now: 110 }]);
    expect(moving).toEqual([{ kind: "motion", moved: true }, { kind: "motion", moved: true }]);
    expect(acc.moving).toBe(true);
    expect(acc.samplesDone).toBe(0);
    expect(acc.waitingForRest).toBe(true);
    expect(acc.restAt).toBe(110 + REST_DELAY_MS);
    // Still too early: a frame drawn while waiting (a hover) is a moving frame that does not push the start back.
    expect(drive(acc, [{ now: 110 + REST_DELAY_MS - 1 }])).toEqual([{ kind: "motion", moved: false }]);
    expect(acc.restAt).toBe(110 + REST_DELAY_MS);
    const rest = drive(acc, Array.from({ length: 18 }, (_, i) => ({ now: 110 + REST_DELAY_MS + i })));
    expect(restSamplesOf(rest)).toEqual(Array.from({ length: 16 }, (_, i) => i));
    expect(rest[0]).toMatchObject({ kind: "rest", sample: 0, fromMotion: true, fade: fadeOf(0, 16) });
    expect(rest[FADE_FRAMES - 1]).toMatchObject({ fade: 1, fromMotion: true });
    expect(rest[15]).toMatchObject({ last: true, fade: 1 });
    expect(rest.slice(16).every((p) => p.kind === "present")).toBe(true);
  });

  it("a camera move in the middle of the rest image starts it again", () => {
    const acc = new RestAccumulator();
    acc.configure(32, false);
    drive(acc, Array.from({ length: 10 }, (_, i) => ({ now: i })));
    expect(acc.samplesDone).toBe(10);
    drive(acc, [{ cameraMoved: true, now: 50 }]);
    const after = drive(acc, Array.from({ length: 40 }, (_, i) => ({ now: 50 + REST_DELAY_MS + i })));
    expect(restSamplesOf(after)).toEqual(Array.from({ length: 32 }, (_, i) => i));
  });

  it("any other change restarts at sample 0 straight away, without moving frames and without a fade", () => {
    const acc = new RestAccumulator();
    acc.configure(16, false);
    drive(acc, Array.from({ length: 8 }, (_, i) => ({ now: i })));
    acc.invalidate();
    expect(acc.wantsMore).toBe(false);
    const again = drive(acc, Array.from({ length: 17 }, (_, i) => ({ now: 20 + i })));
    expect(again[0]).toMatchObject({ kind: "rest", sample: 0, fade: 1, fromMotion: false });
    expect(restSamplesOf(again)).toEqual(Array.from({ length: 16 }, (_, i) => i));
  });

  it("a change at rest right after motion does not show the old picture through a fade", () => {
    const acc = new RestAccumulator();
    acc.configure(16, false);
    drive(acc, [{ cameraMoved: true, now: 0 }]);
    drive(acc, [{ now: REST_DELAY_MS }, { now: REST_DELAY_MS + 1 }]);
    acc.invalidate();
    expect(acc.plan({ cameraMoved: false, gesture: false, now: REST_DELAY_MS + 2 })).toMatchObject({ kind: "rest", sample: 0, fade: 1, fromMotion: false });
  });

  it("a change of the options restarts the rest image; setting the same options again does not", () => {
    const acc = new RestAccumulator();
    acc.configure(16, false);
    drive(acc, Array.from({ length: 16 }, (_, i) => ({ now: i })));
    acc.configure(16, false);
    expect(acc.plan({ cameraMoved: false, gesture: false, now: 20 })).toEqual({ kind: "present" });
    acc.configure(32, false);
    expect(acc.frameCount).toBe(32);
    expect(acc.plan({ cameraMoved: false, gesture: false, now: 21 })).toMatchObject({ kind: "rest", sample: 0 });
    // Effects on top of samples keep the frame count; the viewport starts the picture again itself (invalidate) for that change.
    drive(acc, Array.from({ length: 32 }, (_, i) => ({ now: 30 + i })));
    acc.configure(32, true);
    expect(acc.plan({ cameraMoved: false, gesture: false, now: 70 })).toEqual({ kind: "present" });
    acc.configure(0, true);
    expect(acc.frameCount).toBe(EFFECT_ONLY_FRAMES);
    const effects = drive(acc, Array.from({ length: 10 }, (_, i) => ({ now: 100 + i })));
    expect(restSamplesOf(effects)).toEqual(Array.from({ length: EFFECT_ONLY_FRAMES }, (_, i) => i));
    expect(effects.every((p) => p.kind !== "rest" || (p.jitter[0] === 0 && p.jitter[1] === 0))).toBe(true);
  });

  it("is never waiting for rest without rest frames", () => {
    const acc = new RestAccumulator();
    acc.configure(0, false);
    drive(acc, [{ cameraMoved: true, now: 0 }]);
    expect(acc.waitingForRest).toBe(false);
  });
});
