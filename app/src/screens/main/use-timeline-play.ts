// Playing the rollback marker: the buttons at the end of the timeline (to the start, one step back, play and pause, one step on, to the end, the tempo).
// Playing moves the document's own marker one step at a time while the engine builds each step in turn, so the body grows in the view; it stops by
// itself at the end or at a step that fails, and the user can pause it or cancel it with Esc.
//
// Undo: one run is ONE undo step, set when it stops. The run keeps an undo group of the document store open (every move of the marker
// joins the first one), and a run that ends where it began, or is cancelled with Esc, takes the group back so it leaves no step. A single step by a
// button is its own step (the command timeline.rollTo, like the arrow keys of the marker). Nothing of the playback is stored in the document: not the
// running, not the tempo.
//
// Display during the run: while it runs (and after a step by the buttons first, back, forward) the view also draws the sketches and construction steps the
// marker has passed and no built step has used yet (playbackShown in timeline-play-model.ts), whatever their eyes say. That is display only: the eyes, the
// document and the undo steps stay as they are, and the display ends with the run (pause, end, Esc), with Esc or any other change of the marker after a single
// step, or when a sketch or a command opens.
//
// While the group is open the other commands answer "busy" (commands/registry.ts), so the user cannot change the document under the run; a change that
// ends the group (undo, redo, a new document) ends the run too.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { UndoGroup } from "../../document/store.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import type { Translate } from "../../i18n/core.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { markerOf, needsOf, rollTo } from "../../model/timeline-edit.ts";
import { isConstructionFeature } from "../../document/construction-visible.ts";
import type { PlayProps } from "./step-edit-props.ts";
import { markerPosition } from "./timeline-edit-model.ts";
import { shownMarker, stepNameIn, type StepFilter } from "./timeline-filter.ts";
import { nextSpeed, playbackShown, playCheckPassed, playTargets, runLeavesStep, stepDelay, stepSeconds, type PlayEnd, type PlaySpeed } from "./timeline-play-model.ts";
import type { StatusMessage } from "./use-status-line.ts";

/** Where the marker stands in the row of the shown steps (how many of them are in front of it), and whether it stands at the end of the document. */
function placeInRow(doc: HalfCubeDocument, filter: StepFilter): { at: number; atEnd: boolean } {
  const before = markerOf(doc);
  return { at: markerPosition(filter.ids, shownMarker(doc.timeline.map((f) => f.id), filter.visible, before)), atEnd: before === null };
}

/** How long a step may stay without an answer of the engine before the run gives up (it pauses). */
const WAIT_LIMIT_MS = 20000;

export interface TimelinePlayOptions {
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  /** The steps the timeline shows (those of the active component): the marker goes from one of them to the next, the ones between run along. */
  filter: StepFilter;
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
  /**
   * The sketches and construction steps the view draws now in addition to the ones whose eye is open (display only, empty when nothing is played or
   * stepped). The same set object as long as it holds the same steps.
   */
  shown: ReadonlySet<string>;
}

const NOTHING_SHOWN: ReadonlySet<string> = new Set();

interface Run {
  group: UndoGroup;
  /** Where the marker stood when the run began (the step it was in front of, null for the end). */
  from: string | null;
  /** True while the run's own move of the marker is being committed, so the store's listener does not mistake it for somebody else's change. */
  ticking: boolean;
}

export function useTimelinePlay({ model, doc, filter, steps, blocked, t, show, moveTo }: TimelinePlayOptions): TimelinePlay {
  const [on, setOn] = useState(false);
  const [speed, setSpeed] = useState<PlaySpeed>(1);
  // After a step by a button: the step the marker was put before (null: the end). It keeps the display until the marker goes anywhere else, or Esc.
  // `seen`: the marker has reached the place the button sent it to (the move is asked of the model first, so it is elsewhere for a moment).
  const [stepped, setStepped] = useState<{ before: string | null; seen: boolean } | undefined>(undefined);
  const run = useRef<Run | null>(null);
  const position = markerPosition(doc.timeline.map((f) => f.id), markerOf(doc));
  const row = placeInRow(doc, filter);
  const latest = useRef({ doc, filter, t, show });
  useEffect(() => {
    latest.current = { doc, filter, t, show };
  });

  const endText = useCallback(
    (end: PlayEnd, failedId: string | undefined, from: string | null): StatusMessage => {
      const { doc: now, filter: shown, t: tr } = latest.current;
      const total = shown.ids.length;
      const { at } = placeInRow(now, shown);
      // A step that is not in the row (it ran along with the one before it) is named with its component.
      const nameOf = (id: string): string => stepNameIn(now, shown.visible, id);
      switch (end) {
        case "end":
          return { text: tr("steps.timeline.playEnded", { total }), tone: "info" };
        case "fail":
          return { text: tr("steps.timeline.playFailed", { name: failedId === undefined ? "" : nameOf(failedId) }), tone: "warning" };
        case "cancel":
          return { text: from === null ? tr("steps.timeline.playCancelledEnd") : tr("steps.timeline.playCancelledAt", { name: nameOf(from) }), tone: "info" };
        case "pause": {
          const next = shown.ids[at];
          if (next === undefined) return { text: tr("steps.timeline.playEnded", { total }), tone: "info" };
          return { text: tr("steps.timeline.playPaused", { name: nameOf(next), built: at, total }), tone: "info" };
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
      setStepped(undefined);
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
    const order = doc.timeline.map((f) => f.id);
    const { ids } = filter;
    const { at, atEnd } = placeInRow(doc, filter);
    // Only the answer for this place of the marker counts: right after a jump the one shown is still the one of the place before (answerIsForMarker).
    const check = playCheckPassed(order, markerPosition(order, markerOf(doc)), ids, at, (id) => steps.find((s) => s.featureId === id));
    if (check.kind === "failed") {
      finish("fail", check.id);
      return;
    }
    if (check.kind === "waiting") {
      const giveUp = setTimeout(() => finish("pause"), WAIT_LIMIT_MS);
      return () => clearTimeout(giveUp);
    }
    if (atEnd) {
      finish("end");
      return;
    }
    const { t: tr, show: say } = latest.current;
    const built = ids[at - 1];
    say({
      text: built === undefined ? tr("steps.timeline.playRunStart", { total: ids.length }) : tr("steps.timeline.playRun", { built: at, total: ids.length, name: stepNameIn(doc, null, built) }),
      tone: "info",
    });
    const timer = setTimeout(() => moveStore(ids[at + 1] ?? null), stepDelay(speed));
    return () => clearTimeout(timer);
  }, [on, doc, filter, steps, speed, finish, moveStore]);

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

  // Esc cancels the run wherever the focus is, and nothing else reacts to that Esc; a dialog on top keeps its own Esc.
  useEffect(() => {
    if (!on) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (document.getElementById("root")?.hasAttribute("inert")) return;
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

  // The display after a single step ends when the marker is anywhere else than where the step put it, at Esc, and when a sketch or a command opens.
  const marker = markerOf(doc);
  // (The state is adjusted while drawing, React's way to derive it from the marker, which the model moves a moment after the button was pressed.)
  if (stepped !== undefined) {
    if (blocked !== null) setStepped(undefined);
    else if (marker === stepped.before) {
      if (!stepped.seen) setStepped({ before: stepped.before, seen: true });
    } else if (stepped.seen) setStepped(undefined);
  }
  useEffect(() => {
    if (stepped === undefined) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setStepped(undefined);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [stepped]);

  // What the view draws in addition: only while a run goes on or after a single step; the set keeps its identity while it holds the same steps.
  const active = on || stepped !== undefined;
  const timeline = doc.timeline;
  const shownIds = useMemo(() => {
    if (!active) return [];
    const list = timeline.map((f) => ({ id: f.id, shows: filter.visible.has(f.id) && (f.type === "sketch" || isConstructionFeature(f)), needs: needsOf(doc, f) }));
    return [...playbackShown(list, position)];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- needsOf reads the document's components, which only change together with its timeline.
  }, [active, timeline, position, filter]);
  const shownKey = shownIds.join("\u0000");
  const shown = useMemo(() => (shownKey === "" ? NOTHING_SHOWN : new Set(shownKey.split("\u0000"))), [shownKey]);

  const stop = useCallback(() => finish("pause"), [finish]);

  const start = useCallback(() => {
    const { doc: now, filter: shown, t: tr, show: say } = latest.current;
    if (blocked !== null) {
      say({ text: blocked, tone: "warning" });
      return;
    }
    if (shown.ids.length === 0) {
      say({ text: tr("steps.timeline.playNoSteps"), tone: "warning" });
      return;
    }
    if (model.document.grouping) {
      say({ text: tr("steps.timeline.busy"), tone: "warning" });
      return;
    }
    run.current = { group: model.document.beginGroup(), from: markerOf(now), ticking: false };
    setStepped(undefined);
    setOn(true);
    // From the end the run begins at the start of the timeline.
    if (markerOf(now) === null) moveStore(shown.ids[0] ?? null);
  }, [blocked, model, moveStore]);

  const targets = playTargets(filter.ids, row.at, row.atEnd);
  /** A single step by a button: the marker goes there, and the view shows what the place of the marker brings (the end brings nothing). */
  const stepTo = (before: string | null) => {
    setStepped(before === null ? undefined : { before, seen: false });
    moveTo(before);
  };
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
      if (targets.first !== undefined) stepTo(targets.first);
    }),
    onBack: single(() => {
      if (targets.back !== undefined) stepTo(targets.back);
    }),
    onForward: single(() => {
      if (targets.forward !== undefined) stepTo(targets.forward);
    }),
    onLast: single(() => {
      if (targets.last !== undefined) {
        setStepped(undefined);
        moveTo(null);
      }
    }),
    onToggle: () => (on ? finish("pause") : start()),
    onSpeed: () => setSpeed((s) => nextSpeed(s)),
  };
  return { props, stop, running: on, shown };
}
