// Plays an animation in the 3D view: outside React, so a moving picture draws the view and the play head and not the window. For every frame the clock says which
// time it is and the picture of that time is worked out (motion.ts, picture.ts); when the computer is too slow, pictures are left out and the time still runs
// true. The player never writes into the document: it is given one to read, moves only what the view has already, and puts everything back when it leaves.
//
// The camera is with the user until something is played or the play head is set, and again from the moment the user turns the view.
import { animationById, MAX_ANIMATION_END_MS } from "../document/animations.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import type { EngineLink } from "../model/engine-link.ts";
import { computeLoop, LoopCourse, loopTasksOf, marksWith, type LoopTask } from "./loops.ts";
import { frameAt, motionOf, type MoveMarks, type Motion } from "./motion.ts";
import { pictureOf, type Picture } from "./picture.ts";
import { stageOf, type Stage, type StageInput } from "./stage.ts";

/** What it does with the 3D view; target.ts has the real one. */
export interface AnimationTarget {
  /** Draws the bodies at these places and this faint; null: all as the model has them. */
  show(picture: Pick<Picture, "places" | "fades"> | null): void;
  /** Sets the camera at once. Must not be told to onTurned. */
  look(pose: NonNullable<Picture["camera"]>): void;
  /** Something else than look() moved the camera. Returns the function that ends it. */
  onTurned(listener: () => void): () => void;
}

/** What is played and where, given again whenever something of it changes, also after the view got new bodies. */
export interface AnimationInput extends StageInput {
  /** The id of the animation; null: none, everything is where the model has it. */
  readonly animation: string | null;
  readonly target: AnimationTarget | null;
  /** The engine, for joints that form a loop; null while there is none. */
  readonly link: Pick<EngineLink, "request" | "onReady"> | null;
}

/** What the window shows of it. The time is not in it, it changes with every frame (onTime). */
export interface AnimationState {
  readonly animation: string | null;
  /** When the last move ends, ms. */
  readonly end: number;
  readonly playing: boolean;
  /** Play was asked for and starts when the loops are computed. */
  readonly waiting: boolean;
  readonly repeat: boolean;
  /** How much of the loops is computed, 0 to 1; null: nothing is being computed. */
  readonly computing: number | null;
  /** The engine gave no answer for a loop: its parts stay where the last answer has them. */
  readonly failed: boolean;
  /** The camera is with the user. */
  readonly cameraFree: boolean;
  readonly marks: MoveMarks;
}

/** Time and frames, so a test needs no window. */
export interface AnimationClock {
  now: () => number;
  frame: (run: () => void) => number;
  cancel: (id: number) => void;
}

const windowClock: AnimationClock = {
  now: () => performance.now(),
  frame: (run) => requestAnimationFrame(run),
  cancel: (id) => cancelAnimationFrame(id),
};

const NO_MARKS: MoveMarks = new Map();
const IDLE: AnimationState = { animation: null, end: 0, playing: false, waiting: false, repeat: false, computing: null, failed: false, cameraFree: true, marks: NO_MARKS };

/** The state shows the progress of the loops in steps of this size, so the window is not drawn for every sample. */
const PROGRESS_STEP = 0.05;

/** The fields of a document a picture is not made of, besides the animations and views themselves, which are read anew each time. */
const NOT_STAGED: ReadonlySet<string> = new Set(["animations", "views", "lamps", "lightGroups", "nextId", "format"]);

function sameStage(a: StageInput, b: StageInput): boolean {
  if (a.frames !== b.frames || a.boxOf !== b.boxOf) return false;
  if (a.doc === b.doc) return true;
  const keys = new Set([...Object.keys(a.doc), ...Object.keys(b.doc)] as (keyof HalfCubeDocument)[]);
  return [...keys].every((k) => NOT_STAGED.has(k) || a.doc[k] === b.doc[k]);
}

export class AnimationPlayer {
  private state: AnimationState = IDLE;
  private readonly listeners = new Set<() => void>();
  private readonly timeListeners = new Set<(picture: Picture | null, time: number) => void>();
  private input: AnimationInput | null = null;
  private stage: Stage | null = null;
  private motion: Motion | null = null;
  private at = 0;
  /** The moment of the clock at which the time was 0, while playing. */
  private origin = 0;
  /** While playing only a stretch: where it stops. */
  private until: number | null = null;
  private pending: number | null = null;
  private shown: AnimationTarget | null = null;
  private endTurned: (() => void) | null = null;
  /** What is shown of the loops, by space. */
  private courses = new Map<string, LoopCourse>();
  /** Counts up when the loops are computed anew: an older computation sees that it is not wanted any more. */
  private computation = 0;
  /** What the last computation was asked for: the keys of its loops. */
  private wanted: ReadonlySet<string> = new Set();
  private endReady: (() => void) | null = null;

  private readonly clock: AnimationClock;

  constructor(clock: AnimationClock = windowClock) {
    this.clock = clock;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly get = (): AnimationState => this.state;

  /** Told of every picture that is drawn, for the play head, the clock and the text; null: no animation is shown. */
  onTime(listener: (picture: Picture | null, time: number) => void): () => void {
    this.timeListeners.add(listener);
    return () => this.timeListeners.delete(listener);
  }

  /** Where the play head stands, ms. */
  time(): number {
    return this.at;
  }

  /** The picture of any time, for what looks ahead (a trail, a video); null without an animation. */
  pictureAt(time: number): Picture | null {
    return this.motion && pictureOf(this.motion, frameAt(this.motion, time), this.courses);
  }

  /** The motion of the animation that is shown: what its moves start from, which parts are free. */
  current(): Motion | null {
    return this.motion;
  }

  update(input: AnimationInput): void {
    const { input: old } = this;
    this.input = input;
    if (old?.target !== input.target) this.release();
    if (old?.link !== input.link) {
      this.endReady?.();
      // An engine that starts again answers what the last one did not.
      this.endReady = input.link?.onReady(() => this.motion && this.state.failed && this.compute(true)) ?? null;
    }
    if (!this.stage || !old || !sameStage(old, input)) this.stage = null;
    const animation = input.animation === null ? undefined : animationById(input.doc, input.animation);
    if (!animation) return this.leave();
    this.stage ??= stageOf(input);
    this.motion = motionOf(this.stage, animation, input.doc);
    const other = this.state.animation !== animation.id;
    if (other) {
      this.halt();
      this.at = 0;
    }
    if (input.target && !this.endTurned) this.endTurned = input.target.onTurned(() => this.freeCamera());
    this.set({ animation: animation.id, end: this.motion.end, ...(other ? { playing: false, waiting: false, cameraFree: true } : {}) });
    this.compute(old?.link !== input.link);
    this.draw();
  }

  /**
   * Plays from the play head on, from the beginning when it stands at the end or behind it. `until`: it stops there, also when repeating is on (to show what was
   * just put into the animation).
   */
  play(until?: number): void {
    if (!this.motion || this.motion.end === 0 || this.state.playing) return;
    if (this.at >= this.motion.end) this.at = 0;
    this.until = until ?? null;
    this.set({ cameraFree: false });
    if (this.state.computing !== null) return this.set({ waiting: true });
    this.origin = this.clock.now() - this.at;
    this.set({ playing: true, waiting: false });
    this.draw();
    this.next();
  }

  pause(): void {
    this.halt();
    this.until = null;
    if (this.state.playing || this.state.waiting) this.set({ playing: false, waiting: false });
  }

  toggle(): void {
    if (this.state.playing || this.state.waiting) this.pause();
    else this.play();
  }

  /**
   * Sets the play head, also behind the end; what is being played goes on from there. `keepCamera`: the camera is not taken back for the animation (the play head
   * moves because something was changed, not to look at that moment).
   */
  seek(time: number, options: { keepCamera?: boolean } = {}): void {
    if (!this.motion || Number.isNaN(time)) return;
    this.at = Math.min(MAX_ANIMATION_END_MS, Math.max(0, time));
    this.until = null;
    this.origin = this.clock.now() - this.at;
    if (this.state.cameraFree && !options.keepCamera) this.set({ cameraFree: false });
    this.draw();
  }

  /** The camera is with the user from now on, as after turning the view. */
  releaseCamera(): void {
    this.freeCamera();
  }

  toStart(): void {
    this.seek(0);
  }

  toEnd(): void {
    this.seek(this.motion?.end ?? 0);
  }

  setRepeat(repeat: boolean): void {
    this.set({ repeat });
  }

  /** The window goes away. */
  dispose(): void {
    this.leave();
    this.release();
    this.endReady?.();
    this.endReady = null;
    this.input = null;
    this.stage = null;
    this.listeners.clear();
    this.timeListeners.clear();
  }

  private set(change: Partial<AnimationState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of [...this.listeners]) listener();
  }

  /** No animation is shown: everything goes back to where the model has it. The camera stays where it is. */
  private leave(): void {
    this.halt();
    this.computation++;
    this.motion = null;
    this.courses = new Map();
    this.wanted = new Set();
    this.at = 0;
    this.shown?.show(null);
    this.shown = null;
    if (this.state.animation !== null) this.set({ ...IDLE, repeat: this.state.repeat });
    for (const listener of [...this.timeListeners]) listener(null, 0);
  }

  /** Lets go of the view. */
  private release(): void {
    this.endTurned?.();
    this.endTurned = null;
    this.shown?.show(null);
    this.shown = null;
  }

  private halt(): void {
    if (this.pending !== null) this.clock.cancel(this.pending);
    this.pending = null;
  }

  private freeCamera(): void {
    if (!this.state.cameraFree) this.set({ cameraFree: true });
  }

  private next(): void {
    this.halt();
    this.pending = this.clock.frame(() => this.tick());
  }

  private tick(): void {
    this.pending = null;
    const { motion } = this;
    if (!motion || !this.state.playing) return;
    const time = this.clock.now() - this.origin;
    const stop = this.until === null ? null : Math.min(this.until, motion.end);
    // An animation whose last move was deleted while it played has no length to repeat.
    if (stop !== null && time >= stop) {
      this.at = stop;
      this.until = null;
      this.draw();
      return this.set({ playing: false });
    } else if (stop === null && time >= motion.end && this.state.repeat && motion.end > 0) {
      this.at = time % motion.end;
      this.origin = this.clock.now() - this.at;
    } else if (time >= motion.end) {
      this.at = motion.end;
      this.draw();
      return this.set({ playing: false });
    } else {
      this.at = Math.max(0, time);
    }
    this.next();
    this.draw();
  }

  private draw(): void {
    const picture = this.pictureAt(this.at);
    if (!picture) return;
    const target = this.input?.target ?? null;
    if (target) {
      this.shown = target;
      target.show(picture);
      if (picture.camera && !this.state.cameraFree) target.look(picture.camera);
    }
    for (const listener of [...this.timeListeners]) listener(picture, this.at);
  }

  /** Has the loops computed that are not yet. What was computed for the same moves stays; `again`: also what failed. */
  private compute(again: boolean): void {
    const tasks = loopTasksOf(this.motion!);
    const asked = this.wanted;
    this.wanted = new Set(tasks.map((t) => t.key));
    // The same loops with the same moves are computed already, or are being computed.
    if (tasks.length === asked.size && tasks.every((t) => asked.has(t.key)) && !(again && this.state.failed)) return this.set({ marks: this.allMarks() });

    const mine = ++this.computation;
    // Until the new answer reaches the time that is shown, the old one of the same loop stays, so nothing jumps back in between.
    this.courses = new Map(tasks.flatMap((t) => {
      const before = this.courses.get(t.loop.space);
      return before?.task.shape === t.shape ? [[t.loop.space, before] as const] : [];
    }));
    const open = tasks.filter((t) => {
      const course = this.courses.get(t.loop.space);
      return course?.task.key !== t.key || !course.done;
    });
    const { link } = this.input!;
    this.set({ marks: this.allMarks(), computing: open.length > 0 && link ? 0 : null, failed: open.length > 0 && !link });
    if (open.length > 0 && link) void this.run(open, link, () => this.computation !== mine);
    else if (this.state.waiting) this.play(this.until ?? undefined);
  }

  /** The marks of the moves, with those of the loops that are computed as they are now. */
  private allMarks(): MoveMarks {
    return marksWith(this.motion!.marks, [...this.courses.values()].filter((c) => c.done && this.wanted.has(c.task.key)));
  }

  private async run(tasks: readonly LoopTask[], link: Pick<EngineLink, "request">, stopped: () => boolean): Promise<void> {
    const total = tasks.reduce((n, t) => n + t.samples, 0);
    let count = 0;
    let failed = false;
    for (const task of tasks) {
      const course = new LoopCourse(task);
      const onSample = (): void => {
        count++;
        if (this.courses.get(task.loop.space) !== course && course.through >= this.at) this.take(course);
        const part = Math.floor(count / total / PROGRESS_STEP) * PROGRESS_STEP;
        if (part > (this.state.computing ?? 0)) this.set({ computing: Math.min(1, part) });
      };
      try {
        if (!(await computeLoop(course, link, { stopped, onSample }))) return;
      } catch {
        // The engine stopped or refused. The window tells about that itself; here the loop only stays where the answers end, until there is an engine again.
        if (stopped()) return;
        failed = true;
      }
      this.take(course);
    }
    this.set({ computing: null, failed, marks: this.allMarks() });
    if (this.state.waiting) this.play(this.until ?? undefined);
  }

  private take(course: LoopCourse): void {
    this.courses.set(course.task.loop.space, course);
    this.draw();
  }
}
