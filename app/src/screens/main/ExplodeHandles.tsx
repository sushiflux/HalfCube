// The three arrows of the part or body that is chosen in the exploded view: pulled along one axis at a time, never turned. What hangs on it by connections comes
// along. While an arrow is held only the view follows, and the offset stands beside the arrow; letting go saves it as one undo step (explode.setOffsets). The offset
// is that of the view fully open, so with the slider at 50 % a pull counts twice. A part that is held in its place has no arrows.
//
// The view draws and reports (viewport/move-handles.ts), assembly/explode-scene.ts says what the document stores.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { draggedOffsets, handOffsetOf, type ExplodeNode, type ExplodeScene } from "../../assembly/explode-scene.ts";
import { hangingOn } from "../../assembly/explode.ts";
import { withExplodeChange, type ExplodeChange } from "../../document/explode-offsets.ts";
import { lengthNumberText, unitLabelOf } from "../../document/display.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { ValueField } from "../../ui/ValueField.tsx";
import type { DocumentView } from "../../viewport/document-view.ts";
import { add, type Vec3 } from "../../viewport/math.ts";
import type { ScenePlaces } from "../../viewport/placed-content.ts";
import type { SceneRef } from "../../viewport/scene-id.ts";
import type { AxisIndex, MoveHandleEvent, MoveHandlesData } from "../../viewport/types.ts";
import { chosenNode, dragStep, type ExplodeView } from "./explode-view.ts";
import type { PartPlaceRef } from "./part-pick.ts";

const AXIS_NAMES = ["X", "Y", "Z"] as const;
/** With the slider nearly closed there is nothing to pull at, and a pull would count without measure. */
const T_WITH_ARROWS = 0.005;
const T_AT_LEAST = 0.05;
/** How far from the arrow's start its value stands (px): clear of the tip. */
const FIELD_FROM_START = 128;

interface Held {
  node: ExplodeNode;
  axis: AxisIndex;
  /** Where the arrows stood when the pull began, and how far the slider was open. */
  start: Vec3;
  t: number;
  /** The offset along the axis before, and now. */
  before: number;
  now: number;
  step: number;
  change: ExplodeChange | null;
}

export interface ExplodeHandlesProps {
  viewport: DocumentView;
  view: ExplodeView;
  doc: HalfCubeDocument;
  places: ScenePlaces;
  parts: readonly PartPlaceRef[];
  selection: readonly SceneRef[];
  /** Saves the offsets as one undo step and says what happened; `along` parts hang on what was pulled. */
  save: (change: ExplodeChange, node: ExplodeNode, along: boolean) => Promise<void>;
  /** A part was chosen that stays where it is. */
  onFixed: (node: ExplodeNode) => void;
}

const middleOf = (node: ExplodeNode): Vec3 => [0, 1, 2].map((i) => (node.bounds.min[i]! + node.bounds.max[i]!) / 2) as unknown as Vec3;

/** The size of everything that is taken apart, for the step of a pull. */
function sizeOf(scene: ExplodeScene): number {
  const nodes = [...scene.nodes.values()];
  return Math.max(0, ...[0, 1, 2].map((i) => Math.max(...nodes.map((n) => n.bounds.max[i]!)) - Math.min(...nodes.map((n) => n.bounds.min[i]!))));
}

export function ExplodeHandles({ viewport, view, doc, places, parts, selection, save, onFixed }: ExplodeHandlesProps) {
  const { t, decimalComma } = useI18n();
  const layer = useRef<HTMLDivElement>(null);
  const state = useSyncExternalStore(view.subscribe, view.get);
  const heldRef = useRef<Held | null>(null);
  const [held, setState] = useState<Held | null>(null);
  const setHeld = useCallback((next: Held | null) => {
    heldRef.current = next;
    setState(next);
  }, []);

  const scene = view.scene();
  // The parts and bodies are the same while the slider moves: only another document or another choice asks again.
  const node = useMemo(() => (scene ? chosenNode(scene, doc, parts, selection) : null), [scene, doc, parts, selection]);
  const shown = node && !node.fixed && state.t > T_WITH_ARROWS && !state.closing ? node : null;

  const fixedId = node?.fixed ? node.id : null;
  const say = useRef(onFixed);
  useEffect(() => {
    say.current = onFixed;
  });
  useEffect(() => {
    const now = fixedId === null ? undefined : view.scene()?.nodes.get(fixedId);
    if (now) say.current(now);
  }, [fixedId, view]);

  // ---- the arrows -------------------------------------------------------------------------------------------------------------------
  const data: MoveHandlesData | null = held
    ? { start: held.start, offset: alongAxis(held.axis, (held.now - held.before) * held.t), bounds: null, turned: false, dimension: null, calm: true, arrowsOnly: true }
    : shown
      ? { start: add(middleOf(shown), view.displacementOf(shown.id)), offset: [0, 0, 0], bounds: null, turned: false, dimension: null, calm: true, arrowsOnly: true }
      : null;
  const sent = useRef("");
  useLayoutEffect(() => {
    const next = data ? JSON.stringify(data) : "-";
    if (next === sent.current) return;
    sent.current = next;
    viewport.setMoveHandles(data);
  });
  // Before the handles of the assembly are drawn again, which come back with the same change of the window.
  useLayoutEffect(
    () => () => {
      sent.current = "";
      viewport.setMoveHandles(null);
    },
    [viewport],
  );

  const latest = useRef({ doc, places, shown, save });
  useLayoutEffect(() => {
    latest.current = { doc, places, shown, save };
  });
  const letGo = useCallback(() => {
    if (!heldRef.current) return;
    setHeld(null);
    view.setDrag(null);
  }, [setHeld, view]);
  useEffect(() => letGo, [letGo]);

  const onEvent = useCallback(
    (e: MoveHandleEvent) => {
      const now = latest.current;
      const h = heldRef.current;
      switch (e.phase) {
        case "hover":
          return;
        case "start": {
          const scene = view.scene();
          if (!now.shown || !scene || e.part.kind !== "arrow") return;
          const { axis } = e.part;
          const before = handOffsetOf(now.doc, now.places, now.shown)[axis];
          const start = add(middleOf(now.shown), view.displacementOf(now.shown.id));
          return setHeld({ node: now.shown, axis, start, t: Math.max(T_AT_LEAST, view.get().t), before, now: before, step: dragStep(sizeOf(scene)), change: null });
        }
        case "move":
        case "end": {
          if (!h || e.change.kind !== "translate") return;
          const value = Math.round((h.before + e.change.offset[h.axis] / h.t) / h.step) * h.step + 0;
          // Not pulled a whole step yet: it stays exactly where it was, also when that is between two steps.
          const still = Math.abs(e.change.offset[h.axis] / h.t) < h.step / 2;
          const next = still ? h.before : value;
          const change = still ? null : draggedOffsets(now.doc, now.places, h.node, alongAxis(h.axis, next - h.before));
          view.setDrag(change ? withExplodeChange(now.doc, change) : null);
          if (e.phase === "move") return setHeld({ ...h, now: next, change });
          setHeld(null);
          if (!change) return;
          const plan = view.scene()!.plan;
          return void now.save(change, h.node, hangingOn(plan, h.node.id).length > 0);
        }
        case "cancel":
          return letGo();
      }
    },
    [view, setHeld, letGo],
  );
  useEffect(() => viewport.on("moveHandles", onEvent), [viewport, onEvent]);

  // ---- the value beside the arrow ----------------------------------------------------------------------------------------------------
  // Put in place by hand before the picture is painted: it follows the pointer, and where it goes is only known once the layer has a size.
  const value = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = layer.current?.getBoundingClientRect();
    const field = value.current;
    if (!held || !box || !field) return;
    const from = add(held.start, alongAxis(held.axis, (held.now - held.before) * held.t));
    const a = viewport.worldToClient(from);
    const b = viewport.worldToClient(add(from, alongAxis(held.axis, held.step * 10)));
    field.style.visibility = a && b ? "visible" : "hidden";
    if (!a || !b) return;
    const far = Math.hypot(b.x - a.x, b.y - a.y);
    const [dx, dy] = far < 0.5 ? [0, -1] : [(b.x - a.x) / far, (b.y - a.y) / far];
    const inside = (v: number, half: number, max: number): number => Math.round(Math.min(Math.max(v, half), Math.max(half, max - half)));
    field.style.left = `${inside(a.x + dx * (FIELD_FROM_START + 44 * Math.abs(dx)) - box.left, 60, box.width)}px`;
    field.style.top = `${inside(a.y + dy * FIELD_FROM_START - box.top, 16, box.height)}px`;
  }, [held, viewport]);

  const offset = held ? Number(held.now.toFixed(6)) : 0;
  return (
    <div ref={layer} className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="explode-handles" data-shown={data ? "true" : "false"} data-node={shown?.id} aria-label={t("steps.explode.handles")}>
      {held ? (
        <div data-testid="explode-offset" ref={value} className="absolute -translate-x-1/2 -translate-y-1/2">
          <ValueField value={`${offset > 0 ? "+" : ""}${lengthNumberText(offset, doc.settings, decimalComma)}`} unit={unitLabelOf(doc.settings)} label={t("steps.explode.offset", { axis: AXIS_NAMES[held.axis] })} active />
        </div>
      ) : null}
    </div>
  );
}

const alongAxis = (axis: AxisIndex, by: number): Vec3 => [axis === 0 ? by : 0, axis === 1 ? by : 0, axis === 2 ? by : 0];
