// The arrows and rings of the move command in the 3D view, as the move step wires them: this component is mounted while
// the move dialog is open and gives the view the handles' data, listens to what the view reports, and puts the texts on top of the view: the tooltip of
// the part under the pointer, the angle of a turn, and the value on the dimension line (the field: calm text while an arrow is dragged, the grey-framed
// field that can be typed into afterwards, the tinted field with the primary frame while it has the keyboard). The view draws the lines and owns no value
// (viewport/move-handles.ts); the algebra and the writing into the dialog are in handles.ts.
//
// The numbers of the dialog stay the truth: a drag writes totals through the command (setTranslation / setFree), the draft answers, and what is shown here
// is read from the draft again. The value on the dimension line is the dialog's own field for that direction (the same text, the same names and
// formulas), so typing there and typing in the dialog are the same thing.
import { useCallback, useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { lengthNumberText, unitLabelOf } from "../../document/display.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { BodyView } from "../../model/index.ts";
import { ValueField } from "../../ui/ValueField.tsx";
import type { Bounds, Vec3 } from "../../viewport/math.ts";
import { dimensionGeometry } from "../../viewport/move-handles.ts";
import type { AxisIndex, MoveHandleEvent, MoveHandlePart, Viewport } from "../../viewport/types.ts";
import type { MoveCommand, MoveState } from "./command.ts";
import { handlesDataOf, HandleDrag, startBoxesOf } from "./handles.ts";
import type { MoveAxis } from "./spec.ts";

const AXIS_KEYS: readonly MoveAxis[] = ["x", "y", "z"];
const AXIS_NAMES = ["X", "Y", "Z"] as const;
const DIR_LABEL_KEY = { x: "dirXLabel", y: "dirYLabel", z: "dirZLabel" } as const satisfies Readonly<Record<MoveAxis, string>>;

interface Placed {
  dim: { x: number; y: number } | null;
  angle: { x: number; y: number } | null;
}

const samePlace = (a: { x: number; y: number } | null, b: { x: number; y: number } | null): boolean => (a === null || b === null ? a === b : a.x === b.x && a.y === b.y);

/** What the part of the handles under the pointer does, beside the pointer (coordinates of the layer). */
export function HandleTip({ part, x, y }: { part: MoveHandlePart; x: number; y: number }) {
  const { t } = useI18n();
  return (
    <div
      role="tooltip"
      data-testid="move-handle-tip"
      className="absolute z-10 w-max max-w-[260px] rounded-[4px] border border-line-strong bg-surface px-[9px] py-[5px] text-[12px] leading-[1.35] font-medium text-fg shadow-[0_4px_14px_rgb(0_0_0/0.16)]"
      style={{ left: x + 14, top: y + 18 }}
    >
      {part.kind === "pivot" ? t("steps.move.handlePivotTip") : t(part.kind === "arrow" ? "steps.move.handleArrowTip" : "steps.move.handleRingTip", { axis: AXIS_NAMES[part.axis] })}
    </div>
  );
}

export interface HandleLayerProps {
  viewport: Viewport;
  command: MoveCommand;
  state: MoveState;
  /** The bodies of the shown model: the boxes the chosen ones had before the step are taken from them. */
  bodies: readonly BodyView[];
  doc: HalfCubeDocument;
}

export function HandleLayer({ viewport, command, state, bodies, doc }: HandleLayerProps) {
  const { t, decimalComma: comma } = useI18n();
  const layer = useRef<HTMLDivElement>(null);

  // ---- the boxes the chosen bodies had before the step ----------------------------------------------------------------------------
  // Taken once, when a body is first chosen: the shown model has it where it is before the step then (a new step) or, for a step that is edited, moved
  // by the motion the step holds, which is taken back. That holds only for the bodies the step had when the dialog was opened: a body chosen in the
  // dialog afterwards is shown where it is, because the preview that moves it has not come back yet. A body chosen again later gets its box back,
  // whatever the preview shows by then.
  const [moved] = useState<ReadonlySet<string>>(() => (state.mode === "edit" && !state.copy ? new Set(state.objects) : new Set()));
  const [boxes, setBoxes] = useState<ReadonlyMap<string, Bounds>>(() => new Map());
  {
    // Derived while rendering (a state set during the render of the same component is applied before anything is shown): only bodies without a box yet.
    const missing = state.objects.filter((id) => !boxes.has(id) && bodies.some((b) => b.id === id));
    if (missing.length > 0) setBoxes(new Map([...boxes, ...startBoxesOf(missing, bodies, moved, command.handleMotion())]));
  }

  // ---- what the view shows ----------------------------------------------------------------------------------------------------------
  const [dimension, setDimension] = useState<AxisIndex | null>(null);
  const [dragging, setDragging] = useState(false);
  const [turn, setTurn] = useState<{ angleDeg: number; anchor: Vec3 } | null>(null);
  const [hover, setHover] = useState<{ part: MoveHandlePart; x: number; y: number } | null>(null);

  const chosen = state.objects.flatMap((id) => {
    const box = boxes.get(id);
    return box ? [box] : [];
  });
  // Only the kinds the handles can show; the others are made with references.
  const offered = state.kind === "translate" || state.kind === "free";
  const shown = offered && chosen.length > 0 ? handlesDataOf(chosen, command.handleMotion(), dimension) : null;
  const shownRef = useRef(shown);
  const sent = useRef("");
  useEffect(() => {
    shownRef.current = shown;
    // The view gets the data when it changed (this runs after every render, the key keeps it from sending the same data again).
    const key = shown ? JSON.stringify(shown.data) : "-";
    if (key === sent.current) return;
    sent.current = key;
    viewport.setMoveHandles(shown?.data ?? null);
  }, [viewport, shown]);
  // Taking the layer away (the dialog closes) takes the handles away.
  useEffect(
    () => () => {
      viewport.setMoveHandles(null);
    },
    [viewport],
  );

  // ---- what the view reports ---------------------------------------------------------------------------------------------------------
  const drag = useRef<HandleDrag | null>(null);
  const onEvent = useCallback(
    (e: MoveHandleEvent) => {
      const box = layer.current?.getBoundingClientRect();
      switch (e.phase) {
        case "hover":
          setHover(e.part && box ? { part: e.part, x: e.at.x - box.left, y: e.at.y - box.top } : null);
          break;
        case "start": {
          const now = shownRef.current;
          drag.current = now ? HandleDrag.begin(command, now.pivot) : null;
          if (drag.current === null) break;
          if (e.part.kind === "arrow") setDimension(e.part.axis);
          setDragging(true);
          setHover(null);
          break;
        }
        case "move":
          drag.current?.apply(e.change);
          setTurn(e.change.kind === "rotate" ? { angleDeg: e.change.angleDeg, anchor: e.change.anchor } : null);
          break;
        case "end":
          drag.current?.apply(e.change);
          drag.current = null;
          setDragging(false);
          setTurn(null);
          break;
        case "cancel":
          drag.current?.restore();
          drag.current = null;
          setDragging(false);
          setTurn(null);
          break;
      }
    },
    [command],
  );
  useEffect(() => viewport.on("moveHandles", onEvent), [viewport, onEvent]);

  // ---- where the texts stand --------------------------------------------------------------------------------------------------------
  const geometry = shown ? dimensionGeometry(shown.data) : null;
  const mid = geometry?.mid ?? null;
  const anchor = turn?.anchor ?? null;
  const [placed, setPlaced] = useState<Placed>({ dim: null, angle: null });
  const points = useRef<{ mid: Vec3 | null; anchor: Vec3 | null }>({ mid: null, anchor: null });
  const midKey = mid ? mid.join(",") : "-";
  const anchorKey = anchor ? anchor.join(",") : "-";
  useEffect(() => {
    points.current = { mid, anchor };
  });
  const place = useCallback(() => {
    const el = layer.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const at = (p: Vec3 | null): { x: number; y: number } | null => {
      const s = p ? viewport.worldToClient(p) : null;
      return s ? { x: Math.round(s.x - box.left), y: Math.round(s.y - box.top) } : null;
    };
    const next: Placed = { dim: at(points.current.mid), angle: at(points.current.anchor) };
    setPlaced((old) => (samePlace(old.dim, next.dim) && samePlace(old.angle, next.angle) ? old : next));
  }, [viewport]);
  // Where the texts stand follows the camera and the size of the view, and the two points when they move.
  useEffect(() => {
    const el = layer.current;
    if (!el) return;
    const off = viewport.on("view", place);
    const observer = new ResizeObserver(place);
    observer.observe(el);
    return () => {
      off();
      observer.disconnect();
    };
  }, [viewport, place]);
  useEffect(() => {
    place();
  }, [place, midKey, anchorKey]);

  // ---- the value on the dimension line -----------------------------------------------------------------------------------------------
  const typed = useRef("");
  const [focused, setFocused] = useState(false);
  const axisKey = dimension === null ? null : AXIS_KEYS[dimension]!;
  const field = (() => {
    if (!shown || geometry === null || axisKey === null || placed.dim === null) return null;
    const editable = state.kind === "translate" && !dragging;
    const value = state.kind === "translate" ? state.form.texts[axisKey] : lengthNumberText(geometry.value, doc.settings, comma);
    const slot = state.featureId === null ? undefined : fieldSlotId(state.featureId, ["transform", "vector", axisKey]);
    return { editable, value, key: axisKey, scope: documentScope(doc, slot) };
  })();

  const angleText = turn ? t("steps.move.handleAngle", { angle: (Math.round(turn.angleDeg * 10) / 10).toString().replace(".", comma ? "," : ".") }) : null;

  return (
    <div ref={layer} className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="move-handles-layer" aria-label={t("steps.move.handlesLabel")}>
      {field && placed.dim ? (
        <div data-overlay="" data-testid="move-handle-dimension" className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2" style={{ left: placed.dim.x, top: placed.dim.y }}>
          <ValueField
            value={field.value}
            {...(field.editable
              ? {
                  onChange: (text: string) => command.setText(field.key, text),
                  onFocus: (event: FocusEvent<HTMLInputElement>) => {
                    typed.current = event.currentTarget.value;
                    setFocused(true);
                  },
                  onBlur: () => setFocused(false),
                  // Enter keeps what is typed, Esc puts back what the field held when it took the keyboard; neither closes the dialog.
                  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      event.currentTarget.blur();
                    } else if (event.key === "Escape") {
                      event.preventDefault();
                      command.setText(field.key, typed.current);
                      event.currentTarget.blur();
                    }
                  },
                }
              : {})}
            unit={unitLabelOf(doc.settings)}
            label={t(`steps.move.${DIR_LABEL_KEY[field.key]}`)}
            active={field.editable && focused}
            names={{ kind: "length", sign: "any", settings: doc.settings, decimalComma: comma, scope: field.scope }}
          />
        </div>
      ) : null}
      {angleText && placed.angle ? (
        <div
          role="status"
          aria-label={t("steps.move.handleAngleLabel")}
          data-testid="move-handle-angle"
          className="absolute -translate-x-1/2 -translate-y-1/2 rounded-sm bg-viewport px-1.5 text-[13px] leading-[22px] font-medium whitespace-nowrap text-fg tabular-nums"
          style={{ left: placed.angle.x, top: placed.angle.y }}
        >
          {angleText}
        </div>
      ) : null}
      {hover && !dragging ? <HandleTip {...hover} /> : null}
    </div>
  );
}
