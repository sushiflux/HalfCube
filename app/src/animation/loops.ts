// Joints that form a loop, over the time of an animation. Only the engine can say where their parts lie, and its answer depends on where they lay just before; so
// it is asked in advance, from the beginning on, a sample after the other, each one from the answer before. What is shown is read from the samples: the same
// time gives the same picture, forwards, backwards and in a video, and no frame waits for the engine.
//
// Samples are taken only while a joint of the loop is moved by the animation, RATE per second and at every beginning and end of a move, so a kink in the movement
// lies on a sample. A part of the loop that is moved freely takes the whole loop along as it is and needs none (StageLoop.anchorOf, picture.ts).
import { valuesForDocument, valuesForSolving } from "../assembly/apply-joints.ts";
import { cut } from "../assembly/joint-drive.ts";
import type { Placement } from "../assembly/placement.ts";
import { answeredPlacement, askAssembly, type Drive } from "../assembly/solve-request.ts";
import type { AssemblyResult } from "../engine/generated/protocol.ts";
import type { Joint } from "../document/types.ts";
import type { EngineLink } from "../model/engine-link.ts";
import { quatSlerp } from "../viewport/rotation.ts";
import type { JointDrive, MoveMark, MoveMarks, Motion } from "./motion.ts";
import type { StageLoop } from "./stage.ts";
import { endOf, mixNumbers, wayAt, type TimedMove } from "./track.ts";

/** Samples per second. */
export const LOOP_RATE = 30;

/** The value of a drive a joint of the loop has. */
interface LoopDrive {
  readonly drive: JointDrive;
  readonly joint: Joint;
  readonly ratio: number;
}

/** A stretch of time without a beginning or an end of a move of the loop in between. */
interface Stretch {
  readonly from: number;
  readonly to: number;
}

export interface LoopTask {
  readonly loop: StageLoop;
  readonly drives: readonly LoopDrive[];
  readonly stretches: readonly Stretch[];
  readonly samples: number;
  /** The same key: the same loop. */
  readonly shape: string;
  /** The same key: the same answers, so what was computed can be used again. */
  readonly key: string;
}

/** The loops the animation moves, with what the engine has to be asked. */
export function loopTasksOf(motion: Motion): LoopTask[] {
  return motion.stage.assemblies.flatMap(({ loop }) => {
    if (!loop) return [];
    const inside = new Set(loop.joints.map((j) => j.id));
    const drives = motion.drives.flatMap((drive): LoopDrive[] => {
      const member = drive.group.members.find((m) => inside.has(m.joint.id));
      return member ? [{ drive, joint: member.joint, ratio: member.ratio }] : [];
    });
    if (drives.length === 0) return [];
    const moves = drives.flatMap((d) => d.drive.track.steps.map((s) => s.move));
    const cuts = [...new Set(moves.flatMap((m) => [m.start, endOf(m)]))].sort((a, b) => a - b);
    const stretches = cuts.slice(1).flatMap((to, i): Stretch[] => {
      const from = cuts[i]!;
      return moves.some((m) => m.start <= from && endOf(m) >= to) ? [{ from, to }] : [];
    });
    const shape = JSON.stringify([loop.parts, loop.joints]);
    const key = JSON.stringify([
      shape,
      drives.map(({ drive, joint, ratio }) => [joint.id, drive.index, ratio, drive.track.base, String(drive.group.range.min), String(drive.group.range.max), drive.track.steps.map(({ move: m, to }) => [m.id, m.start, m.duration, m.even === true, to])]),
    ]);
    return [{ loop, drives, stretches, samples: stretches.reduce((n, s) => n + ticks(s), 0), shape, key }];
  });
}

const ticks = (s: Stretch): number => Math.max(1, Math.ceil(((s.to - s.from) * LOOP_RATE) / 1000));

/** Where a loop is at a moment. */
export interface LoopState {
  /** By part, in the space of the loop. */
  readonly parts: ReadonlyMap<string, Placement>;
  /** By joint, as the document stores them. */
  readonly joints: ReadonlyMap<string, readonly number[]>;
}

interface Sample {
  readonly time: number;
  /** The parts one after the other (way, turn), then the values of the joints as the engine has them. */
  readonly numbers: Float64Array;
}

/** What was computed for a loop, also while more of it is still being computed. */
export class LoopCourse {
  readonly task: LoopTask;
  private readonly samples: Sample[] = [];
  private readonly parts: readonly string[];
  private readonly found = new Map<string, MoveMark[]>();
  private complete = false;

  constructor(task: LoopTask) {
    this.task = task;
    this.parts = task.loop.parts.filter((p) => !p.fixed).map((p) => p.id);
  }

  /** Everything there is to compute is there. */
  get done(): boolean { return this.complete; }
  /** Up to when it is right, ms. */
  get through(): number { return this.complete ? Infinity : (this.samples.at(-1)?.time ?? this.task.stretches[0]?.from ?? 0); }
  get count(): number { return this.samples.length; }
  /** The moves the loop did not let go all the way. */
  get marks(): MoveMarks { return this.found; }

  /** Null before the loop is moved for the first time: it is as the model has it. After the last sample it stays there. */
  at(time: number): LoopState | null {
    const { samples } = this;
    const first = samples[0];
    if (!first || time <= first.time) return null;
    let low = 0;
    let high = samples.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (samples[middle]!.time <= time) low = middle;
      else high = middle - 1;
    }
    const a = samples[low]!;
    const b = samples[low + 1];
    const way = b ? (time - a.time) / (b.time - a.time) : 0;
    const mix = (i: number): number => (b && way > 0 ? mixNumbers(a.numbers[i]!, b.numbers[i]!, way) : a.numbers[i]!);
    const parts = new Map<string, Placement>();
    let at = 0;
    for (const id of this.parts) {
      const turnAt = (n: Float64Array, i: number) => [n[i]!, n[i + 1]!, n[i + 2]!, n[i + 3]!] as const;
      const turn = turnAt(a.numbers, at + 3);
      parts.set(id, { move: [mix(at), mix(at + 1), mix(at + 2)], turn: b && way > 0 ? quatSlerp([...turn], [...turnAt(b.numbers, at + 3)], way) : [...turn] });
      at += 7;
    }
    const joints = new Map<string, readonly number[]>();
    for (const j of this.task.loop.joints) {
      const values = j.values.map((_, i) => mix(at + i));
      joints.set(j.id, valuesForDocument(j.spec.type, values));
      at += values.length;
    }
    return { parts, joints };
  }

  /** Only for the one that computes it. */
  add(time: number, placements: ReadonlyMap<string, Placement>, values: ReadonlyMap<string, readonly number[]>): void {
    const numbers = this.parts.flatMap((id) => {
      const p = placements.get(id)!;
      return [...p.move, ...p.turn];
    });
    this.samples.push({ time, numbers: Float64Array.from([...numbers, ...this.task.loop.joints.flatMap((j) => values.get(j.id)!)]) });
  }
  mark(id: string, mark: MoveMark): void { this.found.set(id, [mark]); }
  finish(): void { this.complete = true; }
}

/** A value this near to what was asked for has reached it (mm, degrees). */
const REACHED = 1e-3;

export interface LoopRun {
  /** True: stop, the answer is not wanted any more. */
  readonly stopped: () => boolean;
  /** After every sample. */
  readonly onSample?: () => void;
}

/** Where a drive stands while its loop is computed. */
interface Hand {
  readonly drive: LoopDrive;
  step: { readonly move: TimedMove; readonly from: number; readonly to: number } | null;
}

/**
 * Asks the engine for a whole loop and fills the course. False when it was stopped. Rejects with the errors of an engine request; what was computed until then
 * stays in the course.
 *
 * Joints that were moved before and stand still now are held where they came to, as long as the loop allows it. When it does not (a loop with one free movement
 * is moved at one joint and then at another one), only what moves now leads, and the others follow the loop.
 */
export async function computeLoop(course: LoopCourse, link: Pick<EngineLink, "request">, run: LoopRun): Promise<boolean> {
  const { loop, drives, stretches } = course.task;
  const placements = new Map(loop.parts.map((p) => [p.id, p.placement]));
  const values = new Map(loop.joints.map((j) => [j.id, j.values]));
  const hands = drives.map((drive): Hand => ({ drive, step: null }));

  const ask = (wanted: ReadonlyMap<string, Drive>): Promise<AssemblyResult> =>
    askAssembly(link, {
      parts: loop.parts.map((p) => ({ ...p, placement: placements.get(p.id)! })),
      joints: loop.joints.map((j) => ({ ...j, values: values.get(j.id)! })),
      drive: wanted,
      diagnose: false,
    });
  /** The value of a drive as the loop has it, in the unit of the joint the others follow. */
  const actual = ({ joint, ratio, drive }: LoopDrive): number => valuesForDocument(joint.kind, values.get(joint.id)!)[drive.index]! / ratio;

  let last = -1;
  for (const { from, to } of stretches) {
    if (last < from) course.add(from, placements, values);
    for (const hand of hands) {
      const next = hand.drive.drive.track.steps.findLast((s) => s.move.start <= from);
      if (next && next.move !== hand.step?.move) hand.step = { move: next.move, from: actual(hand.drive), to: next.to };
    }
    const begun = hands.filter((h) => h.step);
    const running = begun.filter((h) => endOf(h.step!.move) >= to);
    // Where the others stand, they stay for this stretch.
    const held = new Map(begun.filter((h) => !running.includes(h)).map((h) => [h, actual(h.drive)]));
    let holding = held.size > 0;

    const wantedOf = (time: number, whom: readonly Hand[]): Map<string, Drive> => {
      const out = new Map<string, (number | null)[]>();
      for (const h of whom) {
        const { drive, joint, ratio } = h.drive;
        const { move, from: start, to: end } = h.step!;
        const lead = held.get(h) ?? cut(mixNumbers(start, end, wayAt(move, time)), drive.group.range);
        const doc = [...valuesForDocument(joint.kind, values.get(joint.id)!)];
        doc[drive.index] = lead * ratio;
        const solving = valuesForSolving(joint.kind, doc);
        const entry = out.get(joint.id) ?? solving.map(() => null);
        // The three values of a ball joint say one turn together.
        if (joint.kind === "ball") solving.forEach((v, i) => (entry[i] = i === drive.index || entry[i] === null ? v : entry[i]!));
        else entry[drive.index] = solving[drive.index]!;
        out.set(joint.id, entry);
      }
      return out;
    };

    const steps = ticks({ from, to });
    for (let i = 1; i <= steps; i++) {
      const time = i === steps ? to : from + ((to - from) * i) / steps;
      let answer = await ask(wantedOf(time, holding ? begun : running));
      if (run.stopped()) return false;
      if (holding && answer.status !== "solved" && answer.status !== "redundant") {
        holding = false;
        answer = await ask(wantedOf(time, running));
        if (run.stopped()) return false;
      }
      // Joints that contradict each other, or no answer within the engine's limit: the loop stays where it was.
      if (answer.status !== "contradictory" && answer.status !== "unfinished") {
        for (const p of answer.parts) placements.set(p.id, answeredPlacement(p.place, placements.get(p.id)));
        for (const j of answer.joints) values.set(j.id, j.values);
      }
      course.add(time, placements, values);
      run.onSample?.();
    }
    last = to;
    for (const h of running) {
      const { move, to: end } = h.step!;
      if (endOf(move) !== to) continue;
      const { drive, ratio } = h.drive;
      const reached = actual(h.drive);
      const own = drive.ratios.get(move.id) ?? 1;
      if (Math.abs(reached - cut(end, drive.group.range)) * Math.abs(ratio) > REACHED) course.mark(move.id, { kind: "reached", value: reached * own });
    }
  }
  course.finish();
  return true;
}

/** The marks of the animation and what the loops add to them. */
export function marksWith(marks: MoveMarks, courses: Iterable<LoopCourse>): MoveMarks {
  const out = new Map(marks);
  for (const course of courses) for (const [id, more] of course.marks) out.set(id, [...(out.get(id) ?? []), ...more]);
  return out;
}
