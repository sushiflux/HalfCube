// The bar of a chosen joint in the animation workspace: the same bar as in the design workspace, at the values of the play head. Dragging shows the movement as it
// will be; letting go writes a movement of the timeline instead of moving the model (one undo step). "Ruhelage" goes back to where the model has the part, with
// every value at once. While the animation plays the bar is away; it comes back when it stops. Arrow keys on a slider: a run of them is one movement, fine-tuned.
import { useRef, useState } from "react";
import { valueKindsOf } from "../../../assembly/joint-drive.ts";
import { animationById, moveTargetKey } from "../../../document/animations.ts";
import type { HalfCubeDocument, LengthUnit } from "../../../document/types.ts";
import type { Translate } from "../../../i18n/core.ts";
import { JointBar } from "../JointBar.tsx";
import { valueText } from "../joint-motion-text.ts";
import type { StatusMessage } from "../use-status-line.ts";
import type { JointMotion } from "../use-joint-motion.ts";
import type { AnimationController, CommitOutcome } from "./controller.ts";
import { moveUnderHead } from "./edit-model.ts";
import { moveTitle, type ValueFormat } from "./move-words.ts";
import { secondsText } from "./timeline-model.ts";
import { useAnimationState, usePlayerState } from "./use-animation.ts";

/** What the status line says after a movement was made by moving a part. */
export function sayOutcome(t: Translate, doc: HalfCubeDocument, controller: AnimationController, format: ValueFormat, outcome: CommitOutcome, show: (message: StatusMessage) => void): void {
  if (outcome.kind === "added" || outcome.kind === "changed") {
    const what = moveTitle(t, doc, outcome.move, controller.names, format);
    show({ text: t(outcome.kind === "added" ? "main.animationTimeline.recorded" : "main.animationTimeline.changed", { what }), tone: "info" });
  } else if (outcome.kind === "full") {
    show({ text: t("main.animationTimeline.noRoom"), tone: "warning" });
  } else if (outcome.kind === "failed") {
    console.warn("The movement could not be saved:", outcome.message);
    show({ text: t("main.animationTimeline.notSaved"), tone: "warning" });
  }
}

export interface AnimationJointBarProps {
  t: Translate;
  controller: AnimationController;
  /** The document the view draws. */
  doc: HalfCubeDocument;
  /** The bar's joint and the stretch of its values. */
  motion: JointMotion;
  unit: LengthUnit;
  unitLabel: string;
  decimalComma: boolean;
  show: (message: StatusMessage) => void;
}

export function AnimationJointBar({ t, controller, doc, motion, unit, unitLabel, decimalComma, show }: AnimationJointBarProps) {
  const state = useAnimationState(controller);
  const player = usePlayerState(controller);
  const joint = motion.joint;
  const [message, setMessage] = useState<JointMotion["message"]>(null);
  /** The movement the arrow keys made or changed last; the next key press goes on with it while it is still the marked one. */
  const stepped = useRef<string | null>(null);
  const writing = useRef(false);
  if (!joint || player.playing || player.waiting) return null;

  const format: ValueFormat = { unit, unitLabel, decimalComma };
  const kinds = valueKindsOf(joint);
  const values = controller.picture()?.joints.get(joint.id) ?? joint.values;
  const clamp = (value: number, index: number): number => {
    const range = motion.reachable[index];
    const to = range ? Math.min(range.max, Math.max(range.min, value)) : value;
    setMessage(to === value ? null : { text: t("main.animationTimeline.limit", { value: valueText(to, kinds[index] ?? "length", unit, unitLabel, decimalComma) }), tone: "warning" });
    return to;
  };
  const edit = (index: number, value: number) => ({ kind: "joint", joint: joint.id, index, value: clamp(value, index) }) as const;

  // The bar says which of its values is meant: it is never guessed from what differs, because a drag moves the play head and with it the other values.
  const drag = (index: number, value: number) => {
    stepped.current = null;
    const outcome = controller.preview(edit(index, value));
    if ("kind" in outcome && outcome.kind === "full") show({ text: t("main.animationTimeline.noRoom"), tone: "warning" });
  };
  const set = async (index: number, value: number) => {
    stepped.current = null;
    const outcome = await controller.commit(edit(index, value));
    sayOutcome(t, doc, controller, format, outcome, show);
  };
  const step = async (index: number, value: number) => {
    // A key that is held repeats faster than a change is written.
    if (writing.current) return;
    writing.current = true;
    const again = stepped.current !== null && stepped.current === controller.get().selected;
    const outcome = await controller.commit(edit(index, value), again);
    writing.current = false;
    if (outcome.kind === "added" || outcome.kind === "changed") stepped.current = outcome.move.id;
    sayOutcome(t, doc, controller, format, outcome, show);
  };

  // Which movement a change of this value now would be.
  const animation = state.animation === null ? undefined : animationById(doc, state.animation);
  const shown = state.pending ?? animation;
  const note = (index: number): string => {
    const key = moveTargetKey(doc, { id: "", kind: "joint", joint: joint.id, index, unit: "mm", to: 0, start: 0, duration: 0 });
    const under = state.pendingMove !== null ? shown?.moves.find((m) => m.id === state.pendingMove) : shown && moveUnderHead(doc, shown, key, state.head, state.picked ? state.selected : null);
    return under
      ? t("main.animationTimeline.jointSpan", { from: secondsText(under.start, decimalComma), to: secondsText(under.start + under.duration, decimalComma) })
      : t("main.animationTimeline.jointNew", { from: secondsText(state.head, decimalComma) });
  };

  const adapted: JointMotion = {
    ...motion,
    joint: { ...joint, values: [...values] },
    values,
    run: null,
    message,
    // Nothing here may move the model: the bar writes through `animation` below.
    drag: () => undefined,
    commit: async () => undefined,
    cancel: () => {
      setMessage(null);
      controller.cancel();
    },
    toRest: async () => {
      stepped.current = null;
      sayOutcome(t, doc, controller, format, await controller.rest(joint.id, joint.values), show);
    },
  };
  return (
    <JointBar
      t={t}
      doc={doc}
      motion={adapted}
      unit={unit}
      unitLabel={unitLabel}
      decimalComma={decimalComma}
      animation={{ rest: joint.values, note, drag, set: (index, value) => void set(index, value), step: (index, value) => void step(index, value) }}
    />
  );
}
