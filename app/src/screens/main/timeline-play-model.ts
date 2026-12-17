// Playing the rollback marker (the bar at the end of the timeline), as pure functions: where each button puts the marker, how fast the marker runs,
// and whether the step the marker just passed built, failed, or is not answered yet. The hook that runs it with a timer is use-timeline-play.ts.
//
// What the marker plays is the document's own rollbackBefore, moved one step at a time; nothing about the playback is stored (no tempo, no state of
// running). The whole run is one undo step (the hook keeps one undo group open while it runs); a run that ends where it began leaves none.
import type { StepStatus } from "../../engine/generated/protocol.ts";

/** The time one step takes at tempo 1: the marker moves on after this long once the step is built. */
export const PLAY_STEP_MS = 800;

export type PlaySpeed = 0.5 | 1 | 2;

/** The tempo after a click on the tempo button: 1 -> 2 -> 0.5 -> 1. */
export const nextSpeed = (speed: PlaySpeed): PlaySpeed => (speed === 1 ? 2 : speed === 2 ? 0.5 : 1);

/** The wait before the marker moves on, in milliseconds. */
export const stepDelay = (speed: PlaySpeed): number => PLAY_STEP_MS / speed;

/** The time one step takes, in seconds as the tooltip says it ("0,8" is written by the text through the number format of the language). */
export const stepSeconds = (speed: PlaySpeed): number => stepDelay(speed) / 1000;

/** The text on the tempo button: "1×", "2×", "0.5×" (the decimal comma of the German text is set by the caller). */
export const speedText = (speed: PlaySpeed): string => String(speed);

/** The step the marker goes before for each button, or undefined for a button that does nothing now (the marker is where the button would put it). */
export interface PlayTargets {
  /** To the start: before the first step. */
  first: string | undefined;
  /** One step back. */
  back: string | undefined;
  /** One step on: the id of the step it goes before, or null for the end. */
  forward: string | null | undefined;
  /** To the end: null (the end), or undefined when it stands there already. */
  last: null | undefined;
}

/**
 * `ids` are the steps the timeline shows and `position` how many of them stand in front of the marker. `atEnd` says whether the marker stands at the end of
 * the document: while the timeline shows only some of the steps it can stand behind the last shown one and still have others behind it.
 */
export function playTargets(ids: readonly string[], position: number, atEnd: boolean = position >= ids.length): PlayTargets {
  const count = ids.length;
  return {
    first: count > 0 && position > 0 ? ids[0] : undefined,
    back: position > 0 ? ids[position - 1] : undefined,
    forward: atEnd ? undefined : (ids[position + 1] ?? null),
    last: atEnd ? undefined : null,
  };
}

/**
 * What the step the marker has just passed did: "ok" (nothing to wait for or built), "waiting" (the engine has not answered for this position yet: the
 * step still shows as behind the marker, or has no answer), or "failed" with the step. At the start (no step in front of the marker) there is nothing to
 * wait for. A step that is switched off is built as far as the run is concerned: there is nothing to wait for.
 */
export type PlayCheck = { kind: "ok" } | { kind: "waiting" } | { kind: "failed"; id: string };

export function playCheck(ids: readonly string[], position: number, statusOf: (id: string) => Pick<StepStatus, "state"> | undefined): PlayCheck {
  if (position <= 0) return { kind: "ok" };
  const id = ids[position - 1];
  if (id === undefined) return { kind: "ok" };
  const state = statusOf(id)?.state;
  if (state === undefined || state === "rolledBack") return { kind: "waiting" };
  return state === "error" ? { kind: "failed", id } : { kind: "ok" };
}

/**
 * Whether the answer the statuses come from was built for this position of the marker. An answer for a marker at p has the steps from p on as "rolledBack"
 * and the steps before it as anything else, so the step in front of the marker is the last one that is not rolledBack and the step behind it the first that is.
 * Right after the marker moved (a jump to the start, one step on) the answer shown is still the one of the place before; reading it would take the old end
 * state for the new one (every step built, a step that failed only there), so the run waits until the answer for this place is in.
 */
export function answerIsForMarker(ids: readonly string[], position: number, statusOf: (id: string) => Pick<StepStatus, "state"> | undefined): boolean {
  if (position > 0) {
    const before = ids[position - 1];
    const state = before === undefined ? undefined : statusOf(before)?.state;
    if (state === undefined || state === "rolledBack") return false;
  }
  if (position < ids.length) return statusOf(ids[position]!)?.state === "rolledBack";
  return true;
}

/** playCheck for the answer that is shown: "waiting" as long as that answer is not the one for the place of the marker (answerIsForMarker). */
export function playCheckShown(ids: readonly string[], position: number, statusOf: (id: string) => Pick<StepStatus, "state"> | undefined): PlayCheck {
  return answerIsForMarker(ids, position, statusOf) ? playCheck(ids, position, statusOf) : { kind: "waiting" };
}

/**
 * The same while the timeline shows only some of the steps: the marker goes from one shown step to the next and the steps between run along, so the first of
 * all the steps it has passed on the way that failed ends the run. `order` are all steps of the document, `position` is the marker's place among them, `ids`
 * the shown ones and `shown` how many of those stand in front of the marker.
 */
export function playCheckPassed(order: readonly string[], position: number, ids: readonly string[], shown: number, statusOf: (id: string) => Pick<StepStatus, "state"> | undefined): PlayCheck {
  if (!answerIsForMarker(order, position, statusOf)) return { kind: "waiting" };
  if (shown <= 0) return { kind: "ok" };
  const from = order.indexOf(ids[shown - 1]!);
  const failed = order.slice(Math.max(0, from), position).find((id) => statusOf(id)?.state === "error");
  return failed === undefined ? { kind: "ok" } : { kind: "failed", id: failed };
}

/** How a run ended: it reached the end, a step failed, the user paused it, or the user cancelled it with Esc. */
export type PlayEnd = "end" | "fail" | "pause" | "cancel";

/**
 * Whether a run that ends leaves an undo step: only when the marker stands somewhere else than where the run began (a run from the end to the end, or a
 * pause on the very place it began at, changes nothing and leaves none), and never after Esc.
 */
export const runLeavesStep = (end: PlayEnd, from: string | null, now: string | null): boolean => end !== "cancel" && from !== now;

// ---------------------------------------------------------------------------------------------------------------------
// What the view shows besides the model while the marker is played

/** A step as the playback display needs it: whether it is something the view can show for a moment (a sketch, a construction step), and the steps it needs. */
export interface PlayShownStep {
  id: string;
  shows: boolean;
  needs: readonly string[];
}

/** How many markers positions a sketch (or a construction step) that no later step uses stays in the view after the step that made it: itself and the next step. */
export const PLAY_UNUSED_POSITIONS = 2;

/**
 * Which sketches and construction steps (planes, axes, points, coordinate systems, 3D curves) the view draws for the place of the marker while the marker is
 * played or stepped, whatever their eyes say. `position` is the number of steps in front of the marker.
 *
 * The rule: a step that shows something appears when the marker has passed it (it is built) and stays until the first step that uses it is built, so the
 * sketch is there while its extrusion is not yet in the model, and gives way when it has been used. A step that no later step uses stays for as long as
 * the marker passes the next step (it goes with the second step after it). Nothing is shown for steps that lie behind the marker. This is display only: the
 * eyes and the document are not touched.
 */
export function playbackShown(steps: readonly PlayShownStep[], position: number): Set<string> {
  const out = new Set<string>();
  const last = Math.min(position, steps.length);
  for (let i = 0; i < last; i++) {
    const step = steps[i]!;
    if (!step.shows) continue;
    const user = steps.findIndex((s, j) => j > i && s.needs.includes(step.id));
    // Built means the marker stands behind it: position > index. Used means position > user's index.
    if (user >= 0 ? position <= user : position < i + 1 + PLAY_UNUSED_POSITIONS) out.add(step.id);
  }
  return out;
}

/** The document with the eye of these steps drawn open (the same object when none changes); only for the view, never given back to the store. */
export function withPlaybackEyes<D extends { timeline: readonly { id: string; type: string }[] }>(doc: D, ids: ReadonlySet<string>): D {
  if (ids.size === 0) return doc;
  let changed = false;
  const timeline = doc.timeline.map((f) => {
    if (!ids.has(f.id) || !("visible" in f) || (f as { visible?: boolean }).visible !== false) return f;
    changed = true;
    return { ...f, visible: true };
  });
  return changed ? { ...doc, timeline } : doc;
}
