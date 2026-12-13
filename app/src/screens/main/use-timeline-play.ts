// Playing the rollback marker: the buttons at the end of the timeline (to the start, one step back, play and pause, one step on, to the end, the tempo).
// Playing moves the document's own marker one step at a time while the engine builds each step in turn, so the body grows in the view; it stops by
// itself at the end or at a step that fails, and the user can pause it or cancel it with Esc.
//
// Undo (Konzept E149): one run is ONE undo step, set when it stops. The run keeps an undo group of the document store open (every move of the marker
// joins the first one), and a run that ends where it began, or is cancelled with Esc, takes the group back so it leaves no step. A single step by a
// button is its own step (the command timeline.rollTo, like the arrow keys of the marker). Nothing of the playback is stored in the document: not the
// running, not the tempo.
//
// While the group is open the other commands answer "busy" (commands/registry.ts), so the user cannot change the document under the run; a change that
// ends the group (undo, redo, a new document) ends the run too.
import { useCallback, useEffect, useRef, useState } from "react";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { UndoGroup } from "../../document/store.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import type { Translate } from "../../i18n/core.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { markerOf, rollTo } from "../../model/timeline-edit.ts";
import type { PlayProps } from "./step-edit-props.ts";
import { markerPosition } from "./timeline-edit-model.ts";
import { nextSpeed, playCheckShown, playTargets, runLeavesStep, stepDelay, stepSeconds, type PlayEnd, type PlaySpeed } from "./timeline-play-model.ts";
import type { StatusMessage } from "./use-status-line.ts";

/** How long a step may stay without an answer of the engine before the run gives up (it pauses). */
const WAIT_LIMIT_MS = 20000;

export interface TimelinePlayOptions {
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  steps: readonly StepStatus[];
  /** Why the marker cannot move now (an open sketch, a running step) in words, or null. */
  blocked: string | null;
  t: Translate;
  show: (message: StatusMessage) => void;
  /** Moves the marker to a place by the command (one undo step). */
  moveTo: (before: string | null) => void;
}

export interface TimelinePlay {
  props: PlayProps;
  /** Ends a run before something else changes the marker (a drag, a key, a menu entry): pause keeps what it did as one undo step. No-op when nothing runs. */
  stop: () => void;
  running: boolean;
}

interface Run {
  group: UndoGroup;
  /** Where the marker stood when the run began (the step it was in front of, null for the end). */
  from: string | null;
  /** True while the run's own move of the marker is being committed, so the store's listener does not mistake it for somebody else's change. */
  ticking: boolean;
}

export function useTimelinePlay({ model, doc, steps, blocked, t, show, moveTo }: TimelinePlayOptions): TimelinePlay {
  const [on, setOn] = useState(false);
  const [speed, setSpeed] = useState<PlaySpeed>(1);
  const run = useRef<Run | null>(null);
  const ids = doc.timeline.map((f) => f.id);
  const position = markerPosition(ids, markerOf(doc));
  const latest = useRef({ doc, t, show });
  useEffect(() => {
    latest.current = { doc, t, show };
  });

  const endText = useCallback(
    (end: PlayEnd, failedId: string | undefined, from: string | null): StatusMessage => {
      const { doc: now, t: tr } = latest.current;
      const list = now.timeline;
      const at = markerPosition(list.map((f) => f.id), markerOf(now));
      const nameOf = (id: string): string => list.find((f) => f.id === id)?.name ?? id;
      switch (end) {
        case "end":
          return { text: tr("steps.timeline.playEnded", { total: list.length }), tone: "info" };
        case "fail":
          return { text: tr("steps.timeline.playFailed", { name: failedId === undefined ? "" : nameOf(failedId) }), tone: "warning" };
        case "cancel":
          return { text: from === null ? tr("steps.timeline.playCancelledEnd") : tr("steps.timeline.playCancelledAt", { name: nameOf(from) }), tone: "info" };
        case "pause": {
          const next = list[at];
          if (!next) return { text: tr("steps.timeline.playEnded", { total: list.length }), tone: "info" };
          return { text: tr("steps.timeline.playPaused", { name: next.name, built: at, total: list.length }), tone: "info" };
        }
      }
    },
    [],
  );

  /** Ends the run: its moves are one undo step when the marker stands elsewhere than where it began, and none when it does not or Esc cancelled it. */
  const finish = useCallback(
    (end: PlayEnd, failedId?: string) => {
      const r = run.current;
      if (!r) return;
      run.current = null;
      setOn(false);
      const now = markerOf(model.document.getSnapshot());
      if (runLeavesStep(end, r.from, now)) r.group.close();
      else r.group.cancel();
      latest.current.show(endText(end, failedId, r.from));
    },
    [model, endText],
  );

  const moveStore = useCallback(
    (before: string | null) => {
      const r = run.current;
      if (!r) return;
      r.ticking = true;
      try {
        rollTo(model.document, before);
      } finally {
        r.ticking = false;
      }
    },
    [model],
  );

  // The run: after each step has built (the engine's answer for it), wait one step's time and move the marker on; stop at the end or at a failed step.
  useEffect(() => {
    if (!on || !run.current) return;
    const list = doc.timeline;
    const ids = list.map((f) => f.id);
    const at = markerPosition(ids, markerOf(doc));
    // Only the answer for this place of the marker counts: right after a jump the one shown is still the one of the place before (answerIsForMarker).
    const check = playCheckShown(ids, at, (id) => steps.find((s) => s.featureId === id));
    if (check.kind === "failed") {
      finish("fail", check.id);
      return;
    }
    if (check.kind === "waiting") {
      const giveUp = setTimeout(() => finish("pause"), WAIT_LIMIT_MS);
      return () => clearTimeout(giveUp);
    }
    if (at >= ids.length) {
      finish("end");
      return;
    }
    const { t: tr, show: say } = latest.current;
    const built = list[at - 1];
    say({
      text: built === undefined ? tr("steps.timeline.playRunStart", { total: ids.length }) : tr("steps.timeline.playRun", { built: at, total: ids.length, name: built.name }),
      tone: "info",
    });
    const timer = setTimeout(() => moveStore(ids[at + 1] ?? null), stepDelay(speed));
    return () => clearTimeout(timer);
  }, [on, doc, steps, speed, finish, moveStore]);

  // A change that ends the undo group (undo, redo, a new document) ends the run. A change made by the run itself is none of that.
  useEffect(() => {
    if (!on) return;
    return model.document.subscribe(() => {
      const r = run.current;
      if (!r || r.ticking) return;
      if (!r.group.open) {
        run.current = null;
        setOn(false);
      }
    });
  }, [on, model]);

  // Esc cancels the run wherever the focus is, and nothing else reacts to that Esc.
  useEffect(() => {
    if (!on) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      finish("cancel");
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [on, finish]);

  // A sketch that opens or a step that starts ends the run (the buttons are off then, and the document is about to change under it).
  useEffect(() => {
    if (on && blocked !== null) finish("pause");
  }, [on, blocked, finish]);

  // Leaving the window with a run open must not leave its undo group open.
  useEffect(
    () => () => {
      run.current?.group.close();
      run.current = null;
    },
    [],
  );

  const stop = useCallback(() => finish("pause"), [finish]);

  const start = useCallback(() => {
    const { doc: now, t: tr, show: say } = latest.current;
    if (blocked !== null) {
      say({ text: blocked, tone: "warning" });
      return;
    }
    if (now.timeline.length === 0) {
      say({ text: tr("steps.timeline.playNoSteps"), tone: "warning" });
      return;
    }
    if (model.document.grouping) {
      say({ text: tr("steps.timeline.busy"), tone: "warning" });
      return;
    }
    run.current = { group: model.document.beginGroup(), from: markerOf(now), ticking: false };
    setOn(true);
    // From the end the run begins at the start of the timeline.
    if (markerPosition(now.timeline.map((f) => f.id), markerOf(now)) >= now.timeline.length) moveStore(now.timeline[0]?.id ?? null);
  }, [blocked, model, moveStore]);

  const targets = playTargets(ids, position);
  // A button of the bar during a run first ends the run (its moves are one undo step), then does its own single move.
  const single = (fn: () => void) => () => {
    if (run.current) finish("pause");
    fn();
  };
  const props: PlayProps = {
    on,
    speed,
    blocked,
    seconds: stepSeconds(speed),
    canFirst: targets.first !== undefined,
    canBack: targets.back !== undefined,
    canForward: targets.forward !== undefined,
    canLast: targets.last !== undefined,
    onFirst: single(() => {
      if (targets.first !== undefined) moveTo(targets.first);
    }),
    onBack: single(() => {
      if (targets.back !== undefined) moveTo(targets.back);
    }),
    onForward: single(() => {
      if (targets.forward !== undefined) moveTo(targets.forward);
    }),
    onLast: single(() => {
      if (targets.last !== undefined) moveTo(null);
    }),
    onToggle: () => (on ? finish("pause") : start()),
    onSpeed: () => setSpeed((s) => nextSpeed(s)),
  };
  return { props, stop, running: on };
}
