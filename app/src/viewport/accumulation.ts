// The rest image (E91): while the camera and the scene stand still, the view renders the same picture again with the projection
// shifted by a fraction of a pixel and averages the frames with equal weights in an accumulation buffer (Haeberli and Akeley,
// SIGGRAPH 1990). Every frame is a complete picture at the full render resolution with the same sampling (MSAA 4x); the image is
// never split into buffers of lower resolution or different sampling rates. After the last sample the view stops drawing.
// Pure functions and a small state machine, tested in Node; three-viewport.ts and three-quality.ts apply them.

/** Rest-image sample counts the graphics option offers; 0 = off (MSAA 4x only, also at rest). */
export const REST_SAMPLE_CHOICES = [0, 16, 32, 64] as const;

/**
 * How far a sample is shifted, in render pixels, at most in each direction. MSAA 4x already places four samples in the pixel on a
 * rotated grid (W3C WebGPU standard pattern, offsets ±1/8 and ±3/8): seen across any edge they lie 1/4 px apart, so a shift of
 * ±1/8 px fills the gaps between them and the staircase of an edge becomes a smooth ramp. The filter stays one pixel wide, so thin
 * lines keep the colour of their core. (Measured 2026-11-28: ±1/4 px gave the same smooth edges but took 14 to 44 levels off the cores
 * of edge and grid lines in the light themes.)
 */
export const JITTER_RADIUS_PX = 0.125;

/**
 * Rest frames drawn without any shift when the rest-image samples are off but ambient occlusion or reflections are on: their noise
 * is averaged by the same equal-weight accumulation.
 */
export const EFFECT_ONLY_FRAMES = 8;

/** How many rest frames the picture fades from the last moving frame to the rest image (ambient occlusion and reflections appear softly). */
export const FADE_FRAMES = 6;

/** The camera has to stand still this long after the last move before the rest frames start (a short pause in a drag is no rest). */
export const REST_DELAY_MS = 150;

/** The radical inverse of `index` in `base` (Halton sequence), in [0, 1). */
export function radicalInverse(index: number, base: number): number {
  let f = 1;
  let r = 0;
  let i = Math.floor(index);
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}

/**
 * The shift of rest sample `k` in render pixels, x to the right and y up. Sample 0 is unshifted (it is the picture of a moving
 * frame); the others follow the Halton sequence in bases 2 and 3, rotated by half its range (Cranley-Patterson) so that index 0 lands
 * on the centre, and scaled into [-JITTER_RADIUS_PX, JITTER_RADIUS_PX).
 */
export function jitterOf(k: number): [number, number] {
  if (k <= 0) return [0, 0];
  const u = (radicalInverse(k, 2) + 0.5) % 1;
  const v = (radicalInverse(k, 3) + 0.5) % 1;
  return [(u - 0.5) * 2 * JITTER_RADIUS_PX, (v - 0.5) * 2 * JITTER_RADIUS_PX];
}

/**
 * The shift as an offset in normalised device coordinates (-1 .. 1 across the render target). Added to clip x and y times clip w
 * (a translation applied after the projection), it moves the whole picture by the same sub-pixel amount in both projections, wide
 * lines and screen-space sizes included.
 */
export function jitterNdc(jitterPx: readonly [number, number], widthPx: number, heightPx: number): [number, number] {
  return [(2 * jitterPx[0]) / Math.max(1, widthPx), (2 * jitterPx[1]) / Math.max(1, heightPx)];
}

/**
 * The blend weight of rest sample `k` into the running average: acc = mix(acc, frame, 1 / (k + 1)). After n samples every sample
 * has contributed exactly 1 / n (see sampleContributions): the equal-weight mean of an accumulation buffer, computed without a sum
 * that would need more precision than the buffer has.
 */
export function accumulationWeight(k: number): number {
  return 1 / (Math.max(0, k) + 1);
}

/** What each of the first `n` samples contributes to the running average after `n` steps (all 1 / n). */
export function sampleContributions(n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    let c = accumulationWeight(i);
    for (let j = i + 1; j < n; j++) c *= 1 - accumulationWeight(j);
    out.push(c);
  }
  return out;
}

/**
 * How much of the rest image is shown at rest sample `k` when the rest frames follow moving frames: from the last moving frame to
 * the rest image over FADE_FRAMES (never more than the number of samples), 1 from then on. Only the display blends; the
 * accumulation itself keeps equal weights, and the last frame shows the rest image alone.
 */
export function fadeOf(k: number, samples: number): number {
  const frames = Math.max(1, Math.min(FADE_FRAMES, samples));
  return Math.min(1, (k + 1) / frames);
}

/** Number of rest frames for the options: the rest-image samples, or EFFECT_ONLY_FRAMES for effects alone, 0 = no rest frames. */
export function restFrameCount(restSamples: number, effects: boolean): number {
  if (restSamples > 0) return restSamples;
  return effects ? EFFECT_ONLY_FRAMES : 0;
}

/** Shift of rest frame `k` for the options: none when the rest-image samples are off (frames that only average effect noise). */
export function restJitter(k: number, restSamples: number): [number, number] {
  return restSamples > 0 ? jitterOf(k) : [0, 0];
}

/** What the next frame draws. */
export type FramePlan =
  /**
   * The camera moves (or a drag is held), or it stopped less than REST_DELAY_MS ago: MSAA 4x straight to the screen, no shift, no
   * effects; the accumulation starts again. `moved` is false for a frame drawn only while waiting for rest (a hover, a capture): it
   * does not push the start of the rest frames back.
   */
  | { kind: "motion"; moved: boolean }
  /** One more sample of the rest image. */
  | { kind: "rest"; sample: number; jitter: [number, number]; weight: number; fade: number; last: boolean; fromMotion: boolean }
  /** Nothing changed and the rest image is complete: show it again without drawing a new sample (a capture, a wait for idle). */
  | { kind: "present" };

export interface PlanInput {
  /** The camera, the lens or the render size differ from the last drawn frame. */
  cameraMoved: boolean;
  /** A drag or a host-run orbit is in progress (the camera may move any moment). */
  gesture: boolean;
  now: number;
}

/**
 * When the rest image restarts, continues and stops. A camera move (or a held drag) draws moving frames; once the camera has stood
 * still for REST_DELAY_MS the rest frames run up to the sample count and then the view draws nothing until something changes. Any
 * other change (content, display style, highlight, theme, size, options) starts the rest image again at sample 0 straight away,
 * without moving frames, so the effects stay on.
 */
export class RestAccumulator {
  private frames = 0;
  private restSamples = 0;
  private phase: "motion" | "rest" = "rest";
  private next = 0;
  private lastMotionAt = -Infinity;
  /** The rest frames follow moving frames: the display fades from the last moving frame. */
  private fadeFromMotion = false;
  private invalidated = true;

  /** Sets the options; a change starts the rest image again. */
  configure(restSamples: number, effects: boolean): void {
    const frames = restFrameCount(restSamples, effects);
    if (frames === this.frames && restSamples === this.restSamples) return;
    this.frames = frames;
    this.restSamples = restSamples;
    this.invalidate();
  }

  /** Rest frames per rest image (0 = the view draws no rest frames). */
  get frameCount(): number {
    return this.frames;
  }

  /** Something visible changed: the next frame starts the rest image again. */
  invalidate(): void {
    this.invalidated = true;
  }

  /** Samples of the current rest image drawn so far. */
  get samplesDone(): number {
    return this.phase === "motion" ? 0 : this.next;
  }

  /** True while the last frame was a moving one. */
  get moving(): boolean {
    return this.phase === "motion";
  }

  /** The plan of the frame about to be drawn; commit it once it is drawn. */
  plan(input: PlanInput): FramePlan {
    if (input.cameraMoved || input.gesture) return { kind: "motion", moved: true };
    if (this.phase === "motion" && input.now - this.lastMotionAt < REST_DELAY_MS) return { kind: "motion", moved: false };
    if (this.frames === 0) return { kind: "present" };
    let sample = this.next;
    let fadeFromMotion = this.fadeFromMotion;
    if (this.phase === "motion") {
      sample = 0;
      fadeFromMotion = true;
    } else if (this.invalidated) {
      // A change at rest: the old picture must not show through a fade.
      sample = 0;
      fadeFromMotion = false;
    }
    if (sample >= this.frames) return { kind: "present" };
    return {
      kind: "rest",
      sample,
      jitter: restJitter(sample, this.restSamples),
      weight: accumulationWeight(sample),
      fade: fadeFromMotion ? fadeOf(sample, this.frames) : 1,
      last: sample === this.frames - 1,
      fromMotion: fadeFromMotion,
    };
  }

  /** The planned frame was drawn. */
  commit(plan: FramePlan, now: number): void {
    if (plan.kind === "motion") {
      this.phase = "motion";
      if (plan.moved) this.lastMotionAt = now;
      this.next = 0;
      this.invalidated = false;
      return;
    }
    if (plan.kind === "rest") {
      this.fadeFromMotion = plan.fromMotion;
      this.phase = "rest";
      this.next = plan.sample + 1;
      this.invalidated = false;
    }
  }

  /** True when another rest frame is due without any new change. */
  get wantsMore(): boolean {
    return this.phase === "rest" && !this.invalidated && this.next < this.frames;
  }

  /** True while moving frames wait for the camera to stand still (the rest frames start when REST_DELAY_MS has passed). */
  get waitingForRest(): boolean {
    return this.phase === "motion" && this.frames > 0;
  }

  /** When the rest frames may start (ms, same clock as `now`). */
  get restAt(): number {
    return this.lastMotionAt + REST_DELAY_MS;
  }
}
