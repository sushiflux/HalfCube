// The ring menu in the window: holding its mouse button in the 3D view opens a ring of tools with a list of the context. The button is the right one unless the
// user chose another (keys/mouse-binding.ts); "right button" below means that button. This file is the arbitration of it and the life of the open ring; the rules are in ring-model.ts (read its header first), the contents in ring-content.ts and the
// drawing in RingMenu.tsx.
//
// What stays as it was: a short right click. A press released before the hold time without having moved far does nothing here; the click event that follows goes on
// to the view, which opens the context menu of a body, and to the sketch, which cancels what is not confirmed yet. This file does not take part in that
// path at all (it neither stops the press nor the click). Only after a stroke or an opened ring does it swallow the click event that follows the release, so
// the body menu does not open over the ring and a line in progress is not cancelled by it.
//
// The listeners:
//   - on the view area, in the capture phase (before the sketch's and the canvas's own): the right button going down, and the click event after a release that was ours;
//   - on the window while a press is under way: moving, releasing, losing the focus (a press has no pointer capture, which would take the click event from the canvas);
//   - on the window while the ring is open: a press outside closes it, the keys are the ring's (Esc, arrows, Home, End, Enter, Space, Tab).
// A press needs a mouse (no touch and no pen: touch gestures are not part of this menu), the right button alone (a left drag in progress, an arrow or a ring of the
// move command being dragged, still has its own right-click-cancels), the view's canvas as target, no dialog over the page and no menu open.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Translate } from "../../../i18n/core.ts";
import { buttonBit, mouseButtonOf } from "../../../keys/mouse-binding.ts";
import { getMouseBindings, mousePressOf } from "../../../keys/mouse-input.ts";
import { menuIsOpen } from "../../../ui/typing-target.ts";
import type { PickResult, Viewport } from "../../../viewport/index.ts";
import type { StatusMessage } from "../use-status-line.ts";
import type { RingBuild } from "./ring-content.ts";
import {
  RING_HOLD_MS,
  hitRing,
  idleMachine,
  placeRing,
  reasonOf,
  stepMachine,
  stepTarget,
  strokeField,
  type Point,
  type RingMachine,
  type RingPlace,
  type RingTarget,
} from "./ring-model.ts";
import { RingMenu, RingStroke } from "./RingMenu.tsx";

export interface RingMenuOptions {
  /** The element of the 3D view the right button works in (the area around its canvases). */
  area: HTMLElement | null;
  viewport: Viewport | null;
  /** The context: a sketch is open. A change of it closes the ring. */
  inSketch: boolean;
  /** The ring for a press: what is under the pointer is `pick` (always null in a sketch). Null: no ring in this state. */
  build: (pick: PickResult | null) => RingBuild | null;
  t: Translate;
  show: (message: StatusMessage) => void;
}

interface OpenRing {
  build: RingBuild;
  press: Point;
  place: RingPlace;
  /** The right button is still down (the pointer is followed here); false: the ring stands and the pointer and the keys use it. */
  held: boolean;
  active: RingTarget | null;
  /** The context it was opened in; a ring of another context than the window's now is not shown (the window changed under it). */
  inSketch: boolean;
  /** The element that had the focus when the ring opened, to give it back. */
  focusBack: HTMLElement | null;
  pick: PickResult | null;
}

interface StrokeView {
  inSketch: boolean;
  from: Point;
  to: Point;
  glyph: RingBuild["content"]["fields"][number]["glyph"];
  label: string;
  reason: string | null;
}

/** How long after a release that was ours the click event of the browser is still swallowed (it follows the release at once). */
const SWALLOW_MS = 300;

/** The bit of `event.button` in `event.buttons`. */
const bitOf = (button: number): number => {
  const name = mouseButtonOf(button);
  return name ? buttonBit(name) : 0;
};

const pointOf = (e: { clientX: number; clientY: number }): Point => ({ x: e.clientX, y: e.clientY });

/** Where an entry that opens something of its own opens it: at the ring's press point, a list entry at the list's corner. */
const where = (press: Point, list: Point | null) => ({ ring: press, list: list ?? press });

/** The press that is under way: where it went down, what was under it, the ring built for it (once something needs it) and the hold timer. */
interface Press {
  at: Point;
  pick: PickResult | null;
  build: RingBuild | null;
  timer: number;
}

export function useRingMenu(options: RingMenuOptions): ReactNode {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  const [ring, setRingState] = useState<OpenRing | null>(null);
  const [stroke, setStroke] = useState<StrokeView | null>(null);
  const ringRef = useRef<OpenRing | null>(null);
  const machine = useRef<RingMachine>(idleMachine);
  const pressing = useRef<Press | null>(null);
  const swallowUntil = useRef(0);
  /** The right button of a press that closed or cancelled the ring is still down: its release must be swallowed too. */
  const swallowRelease = useRef(false);
  const handled = useRef<Event | null>(null);
  /** The button that opened the ring or pressed last. */
  const pressedButton = useRef(2);
  const root = useRef<HTMLDivElement>(null);

  const setRing = useCallback((next: OpenRing | null | ((current: OpenRing | null) => OpenRing | null)) => {
    const value = typeof next === "function" ? next(ringRef.current) : next;
    ringRef.current = value;
    setRingState(value);
  }, []);

  const clearPress = useCallback(() => {
    if (pressing.current) window.clearTimeout(pressing.current.timer);
    pressing.current = null;
    machine.current = idleMachine;
    setStroke(null);
  }, []);

  const closeRing = useCallback(
    (focusBack: boolean) => {
      const open = ringRef.current;
      if (!open) return;
      setRing(null);
      // The focus goes back to what had it (the page or the view when nothing did); the ring's root is gone by then.
      const back = open.focusBack;
      if (focusBack && back?.isConnected) back.focus({ preventScroll: true });
      else if (document.activeElement instanceof HTMLElement && root.current?.contains(document.activeElement)) document.activeElement.blur();
    },
    [setRing],
  );

  /** The ring that belongs to a press (built once, when a stroke or the ring needs it). */
  const buildFor = useCallback((press: Press): RingBuild | null => {
    press.build ??= latest.current.build(press.pick);
    return press.build;
  }, []);

  const choose = useCallback(
    (target: RingTarget): boolean => {
      const open = ringRef.current;
      if (!open) return false;
      const reason = reasonOf(open.build.content, target);
      if (reason !== null) {
        // An entry that cannot be used stays where it is and says why (on the tag or in its row); the ring stays open.
        setRing({ ...open, active: target });
        return false;
      }
      closeRing(true);
      const list = open.place.list ? { x: open.place.list.left, y: open.place.list.top } : null;
      open.build.run(target, where(open.press, list));
      return true;
    },
    [closeRing, setRing],
  );

  /** What lies under the pointer of a ring that is open: a row of the list, else the ring's own geometry. */
  const targetAt = useCallback((e: { clientX: number; clientY: number; target: EventTarget | null }, open: OpenRing): RingTarget => {
    const row = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-ring-row]") : null;
    if (row?.dataset.ringRow) return { kind: "row", id: row.dataset.ringRow };
    return hitRing(open.place.centre, pointOf(e), open.build.content.fields.length);
  }, []);

  /** The right button came up (or was found up): the arbitration decides, then what it decided is done. */
  const release = useCallback(
    (e: { clientX: number; clientY: number; target: EventTarget | null }) => {
      const press = pressing.current;
      const open = ringRef.current;
      const target: RingTarget = machine.current.phase === "ring" && open ? targetAt(e, open) : { kind: "none" };
      const { state, effect } = stepMachine(machine.current, { type: "up", at: pointOf(e), target });
      machine.current = state;
      if (effect.kind !== "click" && effect.kind !== "none") {
        // The right-button event of the browser that follows this release is ours: it must not open the body menu or cancel a line.
        swallowUntil.current = performance.now() + SWALLOW_MS;
      }
      if (effect.kind === "stroke" && press) {
        const build = buildFor(press);
        const field = build?.content.fields[effect.field];
        if (build && field) {
          if (field.unavailable !== null) latest.current.show({ text: `${field.label}: ${field.unavailable}`, tone: "warning" });
          else build.run({ kind: "field", index: effect.field }, where(press.at, null));
        }
      } else if (effect.kind === "choose") {
        if (!choose(effect.target)) setRing((current) => (current ? { ...current, held: false } : current));
      } else if (effect.kind === "keep") {
        // Released over the centre, over nothing or without a move: the ring stands, for a click and the keys.
        setRing((current) => (current ? { ...current, held: false, active: null } : current));
      }
      if (press) window.clearTimeout(press.timer);
      pressing.current = null;
      setStroke(null);
    },
    [buildFor, choose, setRing, targetAt],
  );

  // ---- the right button on the view area ------------------------------------------------------------------------------------------

  const { area } = options;
  useEffect(() => {
    if (!area) return;
    const abort = new AbortController();
    const { signal } = abort;

    const eligible = (e: PointerEvent): boolean => {
      const press = mousePressOf(e);
      if (press?.action !== "ring" || e.buttons !== buttonBit(getMouseBindings().ring.button) || e.pointerType !== "mouse" || e.defaultPrevented) return false;
      if (document.getElementById("root")?.hasAttribute("inert") || menuIsOpen(document)) return false;
      return e.target instanceof Element && e.target.closest("canvas") !== null && latest.current.viewport !== null;
    };

    const onDown = (e: PointerEvent) => {
      // A new press: the click event of an earlier release that was ours has long been seen (or never comes).
      if (e.button === 2) swallowUntil.current = 0;
      if (handled.current === e || ringRef.current || !eligible(e)) return;
      const at = pointOf(e);
      const step = stepMachine(machine.current, { type: "down", at, eligible: true });
      if (step.state.phase !== "pressed") return;
      machine.current = step.state;
      const { viewport, inSketch } = latest.current;
      const press: Press = {
        at,
        pick: inSketch || !viewport ? null : viewport.pick(at.x, at.y, false),
        build: null,
        timer: window.setTimeout(() => {
          const held = stepMachine(machine.current, { type: "hold" });
          if (held.effect.kind !== "open") return;
          const build = buildFor(press);
          if (!build) return clearPress();
          machine.current = held.state;
          setStroke(null);
          const place = placeRing(held.effect.at, { width: window.innerWidth, height: window.innerHeight }, build.content);
          const focused = document.activeElement;
          setRing({ build, press: held.effect.at, place, held: true, active: null, pick: press.pick, inSketch: latest.current.inSketch, focusBack: focused instanceof HTMLElement && focused !== document.body ? focused : null });
        }, RING_HOLD_MS),
      };
      pressing.current = press;
      pressedButton.current = e.button;
    };

    // The click event of the browser after a release that was ours (Windows sends it on the release): stopped before the sketch and the canvas see it.
    const onContext = (e: MouseEvent) => {
      if (performance.now() >= swallowUntil.current) return;
      swallowUntil.current = 0;
      e.preventDefault();
      e.stopPropagation();
    };

    const onMove = (e: PointerEvent) => {
      if (machine.current.phase === "idle" || e.pointerType !== "mouse") return;
      // The release happened outside the window or was lost: the press is over.
      if ((e.buttons & bitOf(pressedButton.current)) === 0) return release(e);
      const at = pointOf(e);
      const step = stepMachine(machine.current, { type: "move", at });
      machine.current = step.state;
      const open = ringRef.current;
      if (step.state.phase === "ring" && open) {
        // Only after the pointer has moved from the press point does it point at anything (a ring moved in from the window edge could lie under it).
        const target = step.state.moved ? targetAt(e, open) : { kind: "none" as const };
        setRing({ ...open, active: target.kind === "none" ? null : target });
        return;
      }
      if (step.state.phase === "stroke" && pressing.current) {
        const build = buildFor(pressing.current);
        const press = pressing.current.at;
        const field = strokeField(press, at, build?.content.fields.length);
        const entry = build && field !== null ? build.content.fields[field] : null;
        setStroke(entry ? { inSketch: latest.current.inSketch, from: press, to: at, glyph: entry.glyph, label: entry.label, reason: entry.unavailable } : null);
      }
    };

    const onUp = (e: PointerEvent) => {
      if (e.button !== pressedButton.current) return;
      if (swallowRelease.current) {
        swallowRelease.current = false;
        swallowUntil.current = performance.now() + SWALLOW_MS;
      }
      if (machine.current.phase !== "idle") release(e);
    };

    // The press that ends without a result because the window loses the focus: its release and click event are swallowed.
    const onBlur = () => {
      if (machine.current.phase !== "idle") swallowRelease.current = true;
      clearPress();
      closeRing(false);
    };

    area.addEventListener("pointerdown", onDown, { capture: true, signal });
    area.addEventListener("contextmenu", onContext, { capture: true, signal });
    window.addEventListener("pointermove", onMove, { capture: true, signal });
    window.addEventListener("pointerup", onUp, { capture: true, signal });
    window.addEventListener("blur", onBlur, { signal });
    return () => {
      abort.abort();
      clearPress();
    };
  }, [area, buildFor, clearPress, closeRing, release, setRing, targetAt]);

  // ---- while the ring is open ----------------------------------------------------------------------------------------------------

  // A ring or a stroke of another context than the window's now (a sketch opened or closed under it) is not shown, and its press is forgotten.
  const { inSketch } = options;
  const shownRing = ring !== null && ring.inSketch === inSketch ? ring : null;
  const shownStroke = stroke !== null && stroke.inSketch === inSketch ? stroke : null;
  useEffect(() => {
    if (ringRef.current && ringRef.current.inSketch !== inSketch) ringRef.current = null;
    if (pressing.current) window.clearTimeout(pressing.current.timer);
    pressing.current = null;
    machine.current = idleMachine;
  }, [inSketch]);

  const open = shownRing !== null;
  useEffect(() => {
    if (!open) return;
    const onDownOutside = (e: PointerEvent) => {
      if (!ringRef.current || (e.target instanceof Element && e.target.closest("[data-testid='ring-menu']"))) return;
      // A press outside closes it; a right press is swallowed (its click event must not open a menu), a left press goes on to what it hit.
      handled.current = e;
      closeRing(true);
      if (e.button !== 0) {
        pressedButton.current = e.button;
        swallowRelease.current = true;
      }
    };
    /** The ring ends while the button that opened it is still down: its release and click event are swallowed. */
    const endHeldPress = () => {
      if (machine.current.phase !== "idle") swallowRelease.current = true;
      clearPress();
    };
    const onKey = (e: KeyboardEvent) => {
      const current = ringRef.current;
      if (!current) return;
      if (e.key === "Escape" || e.key === "Tab") {
        e.preventDefault();
        e.stopPropagation();
        endHeldPress();
        closeRing(true);
        return;
      }
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        if (current.active === null || current.active.kind === "none") return;
        endHeldPress();
        choose(current.active);
        return;
      }
      const next = stepTarget(current.build.content, current.active, e.key);
      if (next === null) return;
      e.preventDefault();
      e.stopPropagation();
      setRing({ ...current, active: next });
    };
    const onResize = () => {
      endHeldPress();
      closeRing(false);
    };
    window.addEventListener("pointerdown", onDownOutside, { capture: true });
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("pointerdown", onDownOutside, { capture: true });
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open, choose, clearPress, closeRing, setRing]);

  // The focus goes into the ring when it opens (its keys and its screen reader name need it).
  useLayoutEffect(() => {
    if (open) root.current?.focus({ preventScroll: true });
  }, [open]);

  const onHover = useCallback(
    (target: RingTarget | null) => {
      setRing((current) => (current && !current.held ? { ...current, active: target === null || target.kind === "none" ? null : target } : current));
    },
    [setRing],
  );

  return (
    <>
      {shownRing ? <RingMenu ref={root} content={shownRing.build.content} place={shownRing.place} active={shownRing.active} held={shownRing.held} onHover={onHover} onChoose={(target) => void choose(target)} /> : null}
      {shownStroke ? <RingStroke from={shownStroke.from} to={shownStroke.to} glyph={shownStroke.glyph} label={shownStroke.label} reason={shownStroke.reason} /> : null}
    </>
  );
}
