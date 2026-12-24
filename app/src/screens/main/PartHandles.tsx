// The arrows and rings on the parts that are chosen in the assembly: they are there at once, without a dialog. Letting go of an arrow or a ring moves the parts, as one
// undo step; the thin box stays where they were, and the value on the dimension line can be typed over until something else is done (the move is changed
// then, not made twice). The menu entry "Verschieben…" opens the value with the keyboard: Tab goes through the three directions and the three turns, Enter moves,
// Esc and the right button leave everything as it was. What is built together with other parts is asked about first (use-part-move.tsx).
//
// The view draws and reports (viewport/move-handles.ts), part-move-model.ts does the arithmetic, the command occurrence.place writes. While something moves only the view
// follows, the document does not change. In the animation workspace the same handles make a movement instead (`record`): the model stays as it is, nothing is asked,
// and what the parts show and what is written is the recorder's.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { composePlacements } from "../../assembly/placement.ts";
import { activePlaceOf } from "../../document/active-place.ts";
import { angleNumberText, lengthNumberText, unitLabelOf } from "../../document/display.ts";
import { parseValueInput } from "../../document/expression-input.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { moveNeeds } from "../../model/occurrence-edit.ts";
import type { BodyView } from "../../model/index.ts";
import { HandleTip } from "../../steps/move/HandleLayer.tsx";
import { ValueField } from "../../ui/ValueField.tsx";
import { movedBodies, type DocumentView } from "../../viewport/document-view.ts";
import { add, type Vec3 } from "../../viewport/math.ts";
import { dimensionGeometry, handlePosition } from "../../viewport/move-handles.ts";
import type { ScenePlaces } from "../../viewport/placed-content.ts";
import type { MoveHandleEvent, MoveHandlePart } from "../../viewport/types.ts";
import { gripsOf, handlesOf, isStill, liveParts, movedParts, type PartGrips, type PartMotion } from "./part-move-model.ts";
import type { PartPlaceRef } from "./part-pick.ts";
import type { PrepareMove } from "./use-part-move.tsx";

const AXIS_NAMES = ["X", "Y", "Z"] as const;
const MOVE_LABELS = ["steps.move.dirXLabel", "steps.move.dirYLabel", "steps.move.dirZLabel"] as const;
/** The directions a field stands for, in the order of Tab. */
const FIELDS: readonly PartMotion[] = [
  ...([0, 1, 2] as const).map((axis): PartMotion => ({ kind: "move", axis, offset: [0, 0, 0] })),
  ...([0, 1, 2] as const).map((axis): PartMotion => ({ kind: "turn", axis, degrees: 0 })),
];
/** Where the field stands when there is no dimension line yet: this far from the pivot along the arrow (px), clear of its tip. */
const FIELD_FROM_PIVOT = 128;

/** A drag gives values as fine as the fields show them, so what is stored is what is read. */
const round = (v: number, step: number): number => Math.round(v / step) * step + 0;
const tidy = (m: PartMotion): PartMotion => (m.kind === "move" ? { ...m, offset: m.offset.map((v) => Number(round(v, 0.01).toFixed(2))) as unknown as Vec3 } : { ...m, degrees: Number(round(m.degrees, 0.1).toFixed(1)) });

interface Held {
  grips: PartGrips;
  motion: PartMotion;
  /** drag: an arrow or a ring is held; typing: the field has the keyboard; saving: the command runs; done: the document has it. */
  phase: "drag" | "typing" | "saving" | "done";
  /** The document after the move, and the motion it holds: typing over it changes this one. Null: nothing was moved yet. */
  made: { doc: HalfCubeDocument; motion: PartMotion; at?: number } | null;
  /** The parts this is about, as they are chosen now. */
  key: string;
  /** Where the pointer let go of a ring: the angle stands there. */
  anchor: Vec3 | null;
}

/** Another meaning of the handles: the move is shown and written by someone else (a movement of an animation). */
export interface PartRecorder {
  /** Shows the parts moved, without writing; null: puts them back. `again`: the value of the move made just before is being typed over, not a new one dragged. */
  show: (grips: PartGrips, motion: PartMotion | null, again?: boolean) => void;
  /** Writes it; the moment it stands for, or null when nothing was written. */
  save: (grips: PartGrips, motion: PartMotion, again: boolean) => Promise<number | null>;
}

const NO_PARTS: readonly PartPlaceRef[] = [];
const keyOf = (parts: readonly PartPlaceRef[]): string => parts.map((p) => `${p.component}@${p.path}`).join("|");
const numberOf = (m: PartMotion): number => (m.kind === "move" ? m.offset[m.axis] : m.degrees);
const withNumber = (m: PartMotion, value: number): PartMotion => (m.kind === "move" ? { ...m, offset: m.offset.map((v, i) => (i === m.axis ? value : v)) as unknown as Vec3 } : { ...m, degrees: value });

export interface PartHandlesProps {
  viewport: DocumentView;
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  bodies: readonly BodyView[];
  places: ScenePlaces;
  /** The parts that are chosen. */
  parts: readonly PartPlaceRef[];
  /** The arrows of the exploded view are there instead: no handles, and what the view reports is not for these. */
  paused?: boolean;
  /** Counts up when the field for the keyboard is asked for. */
  typing: number;
  /** Makes these the chosen parts, once the view has them. */
  choose: (parts: readonly PartPlaceRef[]) => void;
  prepareMove: PrepareMove;
  /** Runs a command and says a refusal; null when it was refused. */
  run: (id: string, params: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
  record?: PartRecorder;
  /** With `record`: the moment the parts are shown at. A move that was made belongs to that moment only. */
  moment?: number;
}

export function PartHandles({ viewport, model, doc, bodies, places, parts: chosen, paused = false, typing, choose, prepareMove, run, record, moment }: PartHandlesProps) {
  const { t, decimalComma: comma } = useI18n();
  const layer = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const parts = paused ? NO_PARTS : chosen;
  const key = keyOf(parts);
  const boxes = useMemo(() => new Map(bodies.map((b) => [b.id, b.bbox])), [bodies]);
  const grips = useMemo(() => gripsOf(doc, parts, places, (id) => boxes.get(id)), [doc, parts, places, boxes]);

  // What is being moved, or was moved last. The events of the view come between two renders, so they read and write the ref.
  const heldRef = useRef<Held | null>(null);
  const [held, setState] = useState<Held | null>(null);
  const setHeld = useCallback((next: Held | null) => {
    heldRef.current = next;
    setState(next);
  }, []);
  /** The handles are given to the view again after the question. */
  const [, redraw] = useState(0);
  const [text, setText] = useState("");
  const [hover, setHover] = useState<{ part: MoveHandlePart; x: number; y: number } | null>(null);
  /** The field to open once the chosen parts are the ones it is for. */
  const [open, setOpen] = useState<{ motion: PartMotion; key: string } | null>(null);

  const latest = useRef({ doc, parts, grips, places, key, record });
  useEffect(() => {
    latest.current = { doc, parts, grips, places, key, record };
  });

  // A move that is done is about the document and the choice it was made with: an undo, another step or another choice ends it.
  useEffect(() => {
    const now = heldRef.current;
    if (!now || now.phase === "saving") return;
    const stale = now.made !== null && (now.made.doc !== model.document.getSnapshot() || (now.phase === "done" && now.made.at !== moment));
    if (stale || (key !== "" && key !== now.key)) setHeld(null);
  }, [doc, key, moment, model, setHeld]);

  const active = held && (held.phase === "saving" || key === held.key) ? held : null;
  const data = active ? handlesOf(active.grips, active.motion) : grips ? handlesOf(grips, null) : null;
  const sent = useRef("");
  useLayoutEffect(() => {
    const next = data ? JSON.stringify(data) : "-";
    if (next === sent.current) return;
    sent.current = next;
    viewport.setMoveHandles(data);
  });
  useEffect(
    () => () => {
      sent.current = "";
      viewport.setMoveHandles(null);
    },
    [viewport],
  );

  // ---- the parts follow in the view ------------------------------------------------------------------------------------------------
  const following = useRef(false);
  const shownByRecorder = useRef<PartGrips | null>(null);
  const stop = useCallback(() => {
    if (following.current) viewport.showMoved(null);
    following.current = false;
    const was = shownByRecorder.current;
    shownByRecorder.current = null;
    if (was) latest.current.record?.show(was, null);
  }, [viewport]);
  // With a recorder only the motion says what is shown: what it shows changes the places, which must not ask it again.
  const recording = record !== undefined;
  useLayoutEffect(() => {
    if (!recording) return;
    if (!held || held.phase === "done") return stop();
    if (held.phase === "saving") return;
    shownByRecorder.current = held.grips;
    latest.current.record?.show(held.grips, held.motion, held.made !== null);
  }, [recording, held, stop]);
  useLayoutEffect(() => {
    if (recording) return;
    if (!held || held.phase === "done") return stop();
    const live = liveParts(doc, held.grips, held.motion, places);
    following.current = true;
    const { at } = places.view;
    if (live.bodies.size === 0) viewport.showMoved(new Map([...live.places].map(([path, to]) => [path, at ? composePlacements(at, to) : to])));
    else viewport.scene.setLivePlacements(new Map([...movedBodies(viewport.scene.bodyIds(), places, live.places), ...live.bodies]));
  }, [recording, held, doc, places, viewport, stop]);
  useEffect(() => stop, [stop]);

  // ---- writing ----------------------------------------------------------------------------------------------------------------------
  const save = useCallback(
    async (h: Held): Promise<void> => {
      setHeld({ ...h, phase: "saving" });
      const store = model.document;
      const recorder = latest.current.record;
      if (recorder) {
        // The recorder keeps showing the move until the document has it, or puts the parts back itself.
        shownByRecorder.current = null;
        if (isStill(h.motion) && !h.made) {
          recorder.show(h.grips, null);
          setHeld(null);
          return;
        }
        const at = await recorder.save(h.grips, h.motion, h.made !== null);
        setHeld(at === null ? null : { ...h, phase: "done", made: { doc: store.getSnapshot(), motion: h.motion, at } });
        return;
      }
      const again = h.made !== null && h.made.doc === store.getSnapshot();
      if (again) await model.commands.run("edit.undo", {}, { source: "ui" });
      const old = h.grips.parts.map(({ component, path }) => ({ component, path }));
      const own = h.grips.parts.some((p) => p.occurrence === null);
      if (isStill(h.motion)) {
        setHeld(null);
        if (again && own) choose(old);
        return;
      }
      const moves = movedParts(h.grips, h.motion).map(({ occurrence, component, placement: { move, turn } }) => ({
        ...(occurrence === null ? { component } : { occurrence }),
        move: { x: move[0], y: move[1], z: move[2] },
        turn: { x: turn[0], y: turn[1], z: turn[2], w: turn[3] },
      }));
      const result = await run("occurrence.place", { parts: moves });
      if (!result) {
        if (again) await model.commands.run("edit.redo", {}, { source: "ui" });
        setHeld(null);
        return;
      }
      const ids = result["occurrences"] as string[];
      const now = h.grips.parts.map((p, i): PartPlaceRef => ({ component: p.component, path: p.occurrence !== null ? p.path : p.path === "" ? ids[i]! : `${p.path}/${ids[i]!}` }));
      const chosen = latest.current.parts;
      setHeld({ ...h, phase: "done", made: { doc: store.getSnapshot(), motion: h.motion }, key: keyOf(own ? now : chosen) });
      if (own && latest.current.key === h.key) choose(now);
    },
    [model, run, choose, setHeld],
  );

  /** What has to be asked before these parts move is asked; the parts to move then are the chosen ones. Null: they stay. */
  const ready = useCallback(
    async (asked: readonly PartPlaceRef[]): Promise<readonly PartPlaceRef[] | null> => {
      // A movement never changes the model, so there is nothing to ask.
      if (latest.current.record) return asked;
      const out: PartPlaceRef[] = [];
      for (const part of asked) {
        const now = model.document.getSnapshot();
        const occurrence = now.occurrences?.find((o) => o.id === part.path.split("/").at(-1) && o.component === part.component)?.id;
        const needs = moveNeeds(now, part.component, occurrence);
        if (needs.kind === "ready" || needs.kind === "own") {
          out.push({ component: part.component, path: activePlaceOf(now, part.component, part.path) });
          continue;
        }
        const answer = await prepareMove(part.component, occurrence);
        if (!answer) return null;
        const path = activePlaceOf(model.document.getSnapshot(), answer.component, part.path === "" ? answer.occurrence : `${part.path}/${answer.occurrence}`);
        if (!out.some((p) => p.component === answer.component)) out.push({ component: answer.component, path });
      }
      return out;
    },
    [model, prepareMove],
  );
  const mustAsk = useCallback((of: PartGrips): boolean => {
    const now = latest.current.doc;
    if (latest.current.record) return false;
    return of.parts.some((p) => ["together", "refused"].includes(moveNeeds(now, p.component, p.occurrence ?? undefined).kind));
  }, []);

  // ---- what the view reports ---------------------------------------------------------------------------------------------------------
  const before = useRef<Held | null>(null);
  const asking = useRef(false);
  const onEvent = useCallback(
    (e: MoveHandleEvent) => {
      const now = latest.current;
      const h = heldRef.current;
      const box = layer.current?.getBoundingClientRect();
      switch (e.phase) {
        case "hover":
          return setHover(e.part && box ? { part: e.part, x: e.at.x - box.left, y: e.at.y - box.top } : null);
        case "start": {
          setHover(null);
          if (!now.grips || h?.phase === "saving") {
            sent.current = "";
            viewport.setMoveHandles(null);
            return;
          }
          before.current = h;
          const motion: PartMotion = e.part.kind === "arrow" ? { kind: "move", axis: e.part.axis, offset: [0, 0, 0] } : { kind: "turn", axis: e.part.axis, degrees: 0 };
          // The drag counts from where the parts are now, whatever was moved before.
          const begun = handlesOf(now.grips, motion);
          sent.current = JSON.stringify(begun);
          viewport.setMoveHandles(begun);
          return setHeld({ grips: now.grips, motion, phase: "drag", made: null, key: now.key, anchor: null });
        }
        case "move":
        case "end": {
          if (h?.phase !== "drag" || asking.current) return;
          const { change } = e;
          const motion = tidy(change.kind === "translate" ? { kind: "move", axis: change.axis, offset: change.offset } : { kind: "turn", axis: change.axis, degrees: change.angleDeg });
          const next: Held = { ...h, motion, anchor: change.kind === "rotate" ? change.anchor : null };
          if (isStill(motion)) return setHeld(e.phase === "end" ? before.current : next);
          if (!mustAsk(h.grips)) return e.phase === "end" ? void save(next) : setHeld(next);
          // Asked at the first pull: the drag ends, and the question stands over the view.
          asking.current = true;
          sent.current = "-";
          viewport.setMoveHandles(null);
          setHeld(null);
          void ready(now.parts).then((chosen) => {
            asking.current = false;
            sent.current = "";
            if (chosen) choose(chosen);
            else redraw((n) => n + 1);
          });
          return;
        }
        case "cancel":
          if (h?.phase === "drag") setHeld(before.current);
      }
    },
    [viewport, setHeld, save, mustAsk, ready, choose],
  );
  useEffect(() => (paused ? undefined : viewport.on("moveHandles", onEvent)), [viewport, onEvent, paused]);

  // ---- the field ----------------------------------------------------------------------------------------------------------------------
  const textOf = useCallback((m: PartMotion) => (m.kind === "move" ? lengthNumberText(numberOf(m), doc.settings, comma) : angleNumberText(m.degrees, doc.settings, comma)), [doc.settings, comma]);
  const wantsFocus = useRef(false);
  const openField = useCallback(
    (motion: PartMotion) => {
      const now = latest.current;
      if (!now.grips) return;
      setText(textOf(motion));
      setHeld({ grips: now.grips, motion, phase: "typing", made: null, key: now.key, anchor: null });
      wantsFocus.current = true;
    },
    [setHeld, textOf],
  );
  // The opened field takes the focus once it is on the page, whatever opened it (a menu, a key, the toolbar), and its text is selected
  // before the next key arrives, so a quick entry is not overwritten.
  useLayoutEffect(() => {
    if (!wantsFocus.current || !input.current) return;
    wantsFocus.current = false;
    input.current.focus();
    input.current.select();
  });
  const seenTyping = useRef(typing);
  useEffect(() => {
    if (seenTyping.current === typing) return;
    seenTyping.current = typing;
    const asked = latest.current;
    if (!asked.grips) return;
    void ready(asked.parts).then((chosen) => {
      if (!chosen) return;
      if (keyOf(chosen) !== asked.key) choose(chosen);
      setOpen({ motion: FIELDS[0]!, key: keyOf(chosen) });
    });
  }, [typing, ready, choose]);
  useEffect(() => {
    if (!open || open.key !== key || !grips || heldRef.current?.phase === "saving") return;
    const timer = setTimeout(() => {
      setOpen(null);
      openField(open.motion);
    }, 0);
    return () => clearTimeout(timer);
  }, [open, key, grips, held, openField]);

  const giveUp = useCallback(() => {
    const h = heldRef.current;
    if (h?.phase !== "typing") return;
    setHeld(h.made ? { ...h, phase: "done", motion: h.made.motion } : null);
    input.current?.blur();
  }, [setHeld]);
  /** Enter, Tab and leaving the field take the value; a text that is no value leaves things as they were. */
  const take = useCallback(
    (then: PartMotion | null) => {
      const h = heldRef.current;
      if (h?.phase !== "typing") return;
      const same = h.made ? JSON.stringify(h.made.motion) === JSON.stringify(h.motion) : isStill(h.motion);
      if (input.current?.getAttribute("aria-invalid") === "true") return giveUp();
      if (then) setOpen({ motion: then, key: h.key });
      if (same) setHeld(h.made ? { ...h, phase: "done" } : null);
      else void save(h);
      input.current?.blur();
    },
    [giveUp, save, setHeld],
  );
  // The right button leaves the entry like Esc, before the view or a menu hears of it.
  const typingNow = held?.phase === "typing";
  useEffect(() => {
    if (!typingNow) return;
    const down = (event: PointerEvent) => {
      if (event.button !== 2) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      giveUp();
    };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, [typingNow, giveUp]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    const h = heldRef.current;
    if (!h || !["Enter", "Escape", "Tab"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") return giveUp();
    if (event.key === "Enter") return take(null);
    const at = FIELDS.findIndex((f) => f.kind === h.motion.kind && f.axis === h.motion.axis);
    const next = FIELDS[(at + (event.shiftKey ? FIELDS.length - 1 : 1)) % FIELDS.length]!;
    // The three directions are one move; a turn is one of its own. Nothing typed yet: the field only goes on to the next one.
    const untouched = h.made ? JSON.stringify(h.made.motion) === JSON.stringify(h.motion) : isStill(h.motion);
    if ((h.motion.kind === "turn" || next.kind === "turn") && !untouched) return take(next);
    const motion: PartMotion = h.motion.kind === "move" && next.kind === "move" ? { ...h.motion, axis: next.axis } : next;
    setHeld({ ...h, motion });
    setText(textOf(motion));
    wantsFocus.current = true;
  };

  // ---- where the field stands ----------------------------------------------------------------------------------------------------------
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const placeField = useCallback(() => {
    const h = heldRef.current;
    const el = layer.current;
    if (!h || !el) return setAt(null);
    const box = el.getBoundingClientRect();
    const shown = handlesOf(h.grips, h.motion);
    const line = dimensionGeometry(shown);
    const fixed = h.motion.kind === "turn" ? h.anchor : line?.mid;
    let p: { x: number; y: number } | null = fixed ? viewport.worldToClient(fixed) : null;
    if (!p) {
      const pivot = handlePosition(shown);
      const size = Math.max(1, ...[0, 1, 2].map((i) => h.grips.bounds.max[i]! - h.grips.bounds.min[i]!));
      const step: Vec3 = [0, 1, 2].map((i) => (i === h.motion.axis ? size / 10 : 0)) as unknown as Vec3;
      const a = viewport.worldToClient(pivot);
      const b = viewport.worldToClient(add(pivot, step));
      if (!a || !b) return setAt(null);
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const [dx, dy] = length < 0.5 ? [0, -1] : [(b.x - a.x) / length, (b.y - a.y) / length];
      p = { x: a.x + dx * (FIELD_FROM_PIVOT + 44 * Math.abs(dx)), y: a.y + dy * FIELD_FROM_PIVOT };
    }
    // Never outside the view, where it could not be read.
    const inside = (v: number, half: number, max: number): number => Math.round(Math.min(Math.max(v, half), Math.max(half, max - half)));
    const next = { x: inside(p.x - box.left, 60, box.width), y: inside(p.y - box.top, 16, box.height) };
    setAt((old) => (old && old.x === next.x && old.y === next.y ? old : next));
  }, [viewport]);
  useLayoutEffect(placeField, [placeField, held]);
  useEffect(() => {
    const el = layer.current;
    if (!el) return;
    const off = viewport.on("view", placeField);
    const observer = new ResizeObserver(placeField);
    observer.observe(el);
    return () => {
      off();
      observer.disconnect();
    };
  }, [viewport, placeField]);

  const motion = active?.motion;
  const kind = motion?.kind === "turn" ? "angle" : "length";
  const label = motion ? (motion.kind === "move" ? t(MOVE_LABELS[motion.axis]) : t("steps.occurrence.turnLabel", { axis: AXIS_NAMES[motion.axis] })) : "";
  const names = { kind, sign: "any", settings: doc.settings, decimalComma: comma } as const;
  return (
    <div ref={layer} className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="part-handles" data-shown={data ? "true" : "false"} aria-label={t("steps.occurrence.handlesLabel")}>
      {active && motion && at && (active.phase === "typing" || !isStill(motion)) ? (
        <div data-overlay="" data-testid="part-move-field" data-phase={active.phase} className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2" style={{ left: at.x, top: at.y }}>
          <ValueField
            inputRef={input}
            value={active.phase === "typing" ? text : textOf(motion)}
            unit={motion.kind === "move" ? unitLabelOf(doc.settings) : "°"}
            label={label}
            active={active.phase === "typing"}
            names={names}
            {...(active.phase === "drag"
              ? {}
              : {
                  onChange: (typed: string) => {
                    const h = heldRef.current;
                    if (h?.phase !== "typing") return;
                    setText(typed);
                    const read = parseValueInput(typed, names);
                    if (read.ok) setHeld({ ...h, motion: withNumber(h.motion, read.value.value) });
                  },
                  onFocus: () => {
                    const h = heldRef.current;
                    if (h?.phase !== "done") return;
                    setText(textOf(h.motion));
                    setHeld({ ...h, phase: "typing" });
                    wantsFocus.current = true;
                  },
                  onBlur: () => take(null),
                  onKeyDown,
                })}
          />
        </div>
      ) : null}
      {hover && held?.phase !== "drag" ? <HandleTip {...hover} /> : null}
    </div>
  );
}

