// The limits of the chosen connection in the picture: the way a value can go (an arc around the axis of a turn, a rail along a slide) dashed and quiet, the stretch
// between its limits solid, a dot where the part stands, and a small diamond at each end. A diamond can be dragged; while it is dragged and after a click its value
// stands beside it in a field to type into (Enter writes, an empty field removes the limit, Esc closes). A value without a limit has an open diamond a little beyond
// the way the part has gone: dragging it sets a limit. Every change of a limit is one undo step; the diamonds keep 3:1 against the view (primary frame on surface).
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { valueKindsOf } from "../../assembly/joint-drive.ts";
import type { ValueKind } from "../../assembly/joint-types.ts";
import type { Joint, LengthUnit } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { cx } from "../../ui/cx.ts";
import { Tip } from "../../ui/Tip.tsx";
import { ValueField } from "../../ui/ValueField.tsx";
import type { Vec3 } from "../../viewport/math.ts";
import type { Viewport } from "../../viewport/types.ts";
import { gripValues, markPoint, type MotionMark } from "./joint-motion-marks.ts";
import { fieldText, readNumber, storedNumber, valueText } from "./joint-motion-text.ts";

type P2 = { x: number; y: number };
type End = "min" | "max";

export interface JointLimitMarksProps {
  t: Translate;
  viewport: Pick<Viewport, "worldToClient" | "on">;
  joint: Joint;
  marks: readonly MotionMark[];
  /** The values the part stands at now (live while a slider is dragged). */
  values: readonly number[];
  unit: LengthUnit;
  unitLabel: string;
  decimalComma: boolean;
  disabled: boolean;
  onSetLimit: (index: number, end: End, value: number | null) => Promise<boolean>;
  /** A typed text that is no number (null: none), for the line of the bar. */
  onProblem: (text: string | null) => void;
}

const f1 = (n: number): string => n.toFixed(1);
const snap = (value: number, kind: ValueKind): number => (kind === "angle" ? Math.round(value) : Math.round(value * 2) / 2);

/** The points of a mark from one value to another, on the screen of the layer. */
function pathOf(mark: MotionMark, from: number, to: number, project: (p: Vec3) => P2 | null): string {
  const steps = mark.shape === "turn" ? Math.max(2, Math.ceil(Math.abs(to - from) / 3)) : 1;
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const p = project(markPoint(mark, from + ((to - from) * i) / steps));
    if (!p) return "";
    pts.push(`${f1(p.x)} ${f1(p.y)}`);
  }
  return `M${pts.join("L")}`;
}

/** The value of a mark nearest to a point of the screen: sampled along the arc or rail, near the value it had. */
function valueNear(mark: MotionMark, at: P2, near: number, project: (p: Vec3) => P2 | null): number | null {
  let best: number | null = null;
  let bestD = Infinity;
  const lo = mark.shape === "turn" ? near - 360 : mark.shown.min - (mark.shown.max - mark.shown.min);
  const hi = mark.shape === "turn" ? near + 360 : mark.shown.max + (mark.shown.max - mark.shown.min);
  const n = mark.shape === "turn" ? 720 : 400;
  for (let i = 0; i <= n; i++) {
    const v = lo + ((hi - lo) * i) / n;
    const p = project(markPoint(mark, v));
    if (!p) continue;
    // A turn has the same point every 360°: the one nearer to where the grip was wins.
    const d = Math.hypot(p.x - at.x, p.y - at.y) + Math.abs(v - near) * 1e-3;
    if (d < bestD) {
      bestD = d;
      best = v;
    }
  }
  return best;
}

interface Grip {
  index: number;
  end: End;
}

export function JointLimitMarks({ t, viewport, joint, marks, values, unit, unitLabel, decimalComma, disabled, onSetLimit, onProblem }: JointLimitMarksProps) {
  const host = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<DOMRect | null>(null);
  const [drag, setDrag] = useState<(Grip & { value: number; moved: boolean }) | null>(null);
  const [field, setField] = useState<(Grip & { text: string }) | null>(null);
  const kinds = valueKindsOf(joint);

  // Drawn again after every camera change and when the layer's size changes.
  useEffect(() => {
    const el = host.current;
    const again = () => setBox(el ? el.getBoundingClientRect() : null);
    const off = viewport.on("view", again);
    const resize = el ? new ResizeObserver(again) : null;
    if (el) resize?.observe(el);
    return () => {
      off();
      resize?.disconnect();
    };
  }, [viewport]);
  const project = useCallback(
    (p: Vec3): P2 | null => {
      const c = viewport.worldToClient(p);
      return c && box ? { x: c.x - box.left, y: c.y - box.top } : null;
    },
    [viewport, box],
  );

  const kindOf = (index: number): ValueKind => kinds[index] ?? "length";
  const which = (end: End) => t(end === "min" ? "steps.joint.motion.limitLower" : "steps.joint.motion.limitUpper");
  const openField = (grip: Grip, value: number) => setField({ ...grip, text: Number.isFinite(value) ? fieldText(value, kindOf(grip.index), unit, decimalComma) : "" });

  const down = (e: PointerEvent<HTMLButtonElement>, grip: Grip, value: number) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setField(null);
    setDrag({ ...grip, value, moved: false });
  };
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    if (!drag || !box) return;
    const mark = marks.find((m) => m.index === drag.index);
    if (!mark) return;
    const v = valueNear(mark, { x: e.clientX - box.left, y: e.clientY - box.top }, drag.value, project);
    if (v === null) return;
    const snapped = snap(v, kindOf(drag.index));
    if (snapped !== drag.value) setDrag({ ...drag, value: snapped, moved: true });
  };
  const up = async () => {
    const d = drag;
    if (!d) return;
    setDrag(null);
    const mark = marks.find((m) => m.index === d.index);
    if (d.moved && mark) {
      if (await onSetLimit(d.index, d.end, d.value)) openField(d, d.value);
    } else if (mark) openField(d, d.end === "min" ? mark.limits.min : mark.limits.max);
  };
  // Esc during a drag puts the diamond back.
  useEffect(() => {
    if (!drag) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setDrag(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [drag]);

  const drawn = marks.map((mark) => {
    const grips = gripValues(mark);
    const own = (end: End) => (end === "min" ? mark.limits.min : mark.limits.max);
    const at = (end: End) => (drag && drag.index === mark.index && drag.end === end ? drag.value : end === "min" ? grips.lower : grips.upper);
    const lower = at("min");
    const upper = at("max");
    const limited = Number.isFinite(mark.limits.min) || Number.isFinite(mark.limits.max) || drag?.index === mark.index;
    const wayFrom = mark.shape === "turn" ? -180 : Math.min(lower, mark.shown.min) - (mark.shown.max - mark.shown.min) * 0.25;
    const wayTo = mark.shape === "turn" ? 180 : Math.max(upper, mark.shown.max) + (mark.shown.max - mark.shown.min) * 0.25;
    const value = values[mark.index] ?? mark.value;
    return {
      mark,
      way: pathOf(mark, wayFrom, wayTo, project),
      allowed: limited ? pathOf(mark, Math.min(lower, upper), Math.max(lower, upper), project) : "",
      stand: project(markPoint(mark, value)),
      grips: (["min", "max"] as const).map((end) => ({ end, value: at(end), set: Number.isFinite(own(end)) || (drag?.index === mark.index && drag.end === end && drag.moved), p: project(markPoint(mark, at(end))) })),
    };
  });

  const fieldAt = field ? drawn.find((d) => d.mark.index === field.index)?.grips.find((g) => g.end === field.end)?.p : null;
  const dragAt = drag ? drawn.find((d) => d.mark.index === drag.index)?.grips.find((g) => g.end === drag.end)?.p : null;
  const commitField = async () => {
    if (!field) return;
    const text = field.text.trim();
    if (text === "") {
      if (await onSetLimit(field.index, field.end, null)) setField(null);
      return;
    }
    const n = readNumber(text);
    if (n === null) return;
    if (await onSetLimit(field.index, field.end, storedNumber(n, kindOf(field.index), unit))) setField(null);
  };

  return (
    <div ref={host} data-testid="joint-limits" className="pointer-events-none absolute inset-0 z-[4] overflow-hidden">
      <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {drawn.map((d) => (
          <g key={d.mark.index}>
            <path d={d.way} stroke="var(--c-muted)" strokeWidth={1.4} strokeDasharray="2 5" opacity={0.8} />
            {d.allowed ? <path d={d.allowed} stroke="var(--c-primary)" strokeWidth={3} data-testid={`joint-allowed-${d.mark.index}`} /> : null}
            {d.stand ? <circle cx={d.stand.x} cy={d.stand.y} r={4.5} fill="var(--c-primary)" stroke="var(--c-surface)" strokeWidth={1.5} /> : null}
          </g>
        ))}
      </svg>
      {drawn.flatMap((d) =>
        d.grips.map((g) => {
          if (!g.p) return null;
          const active = (drag?.index === d.mark.index && drag.end === g.end) || (field?.index === d.mark.index && field.end === g.end);
          const words = which(g.end);
          const value = valueText(g.value, kindOf(d.mark.index), unit, unitLabel, decimalComma);
          const tip = g.set ? t("steps.joint.motion.limitTip", { which: words, value }) : t("steps.joint.motion.limitOpenTip", { which: words });
          return (
            <div key={`${d.mark.index}-${g.end}`} className="pointer-events-auto absolute" style={{ left: g.p.x, top: g.p.y }}>
              <Tip label={drag ? "" : tip} side="top" fixed className="flex -translate-x-1/2 -translate-y-1/2">
                <button
                  type="button"
                  aria-label={`${t("steps.joint.motion.limitLabel", { which: words, name: joint.name })}: ${g.set ? value : "–"}`}
                  data-testid={`joint-grip-${d.mark.index}-${g.end}`}
                  data-set={g.set ? "" : undefined}
                  data-active={active ? "" : undefined}
                  disabled={disabled}
                  onPointerDown={(e) => down(e, { index: d.mark.index, end: g.end }, g.value)}
                  onPointerMove={move}
                  onPointerUp={() => void up()}
                  onPointerCancel={() => setDrag(null)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openField({ index: d.mark.index, end: g.end }, g.set ? g.value : NaN);
                    }
                  }}
                  className={cx(
                    "group/grip grid size-7 touch-none place-items-center rounded-full outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-primary",
                    disabled ? "cursor-not-allowed opacity-45" : active ? "cursor-grabbing" : "cursor-grab",
                  )}
                >
                  <i
                    aria-hidden="true"
                    className={cx(
                      "size-[13px] rotate-45 rounded-[3px] border-2 shadow-[0_1px_3px_rgb(0_0_0/0.22)]",
                      g.set ? "border-primary" : "border-dashed border-muted",
                      active ? "bg-primary" : g.set ? "bg-surface group-hover/grip:bg-primary" : "bg-surface group-hover/grip:border-primary",
                    )}
                  />
                </button>
              </Tip>
            </div>
          );
        }),
      )}
      {drag && dragAt ? (
        <div className="pointer-events-none absolute" style={{ left: dragAt.x + 16, top: dragAt.y - 13 }}>
          <ValueField value={fieldText(drag.value, kindOf(drag.index), unit, decimalComma)} unit={kindOf(drag.index) === "angle" ? "°" : unitLabel} label={t("steps.joint.motion.limitFieldLabel", { which: which(drag.end), name: joint.name })} active readOnly data-testid="joint-grip-live" />
        </div>
      ) : null}
      {field && fieldAt ? (
        <div className="pointer-events-auto absolute" style={{ left: fieldAt.x + 16, top: fieldAt.y - 13 }}>
          <ValueField
            value={field.text}
            unit={kindOf(field.index) === "angle" ? "°" : unitLabel}
            label={t("steps.joint.motion.limitFieldLabel", { which: which(field.end), name: joint.name })}
            title={t("steps.joint.motion.limitEmptyHint")}
            active
            invalid={field.text.trim() !== "" && readNumber(field.text) === null}
            data-testid="joint-grip-field"
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            onChange={(text) => {
              setField({ ...field, text });
              onProblem(text.trim() !== "" && readNumber(text) === null ? text : null);
            }}
            onBlur={() => {
              setField(null);
              onProblem(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setField(null);
                onProblem(null);
              } else if (e.key === "Enter") {
                e.preventDefault();
                void commitField();
              }
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
