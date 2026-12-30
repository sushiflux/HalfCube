// The box on the part: it frames one repeat of the pattern (or several, or a piece of a large one), with a corner to pull for the size, a round knob above for the
// rotation, and the size on a dimension line to type. The rows of the panel show the same values. A drag is one undo step; Esc takes it back.
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { applyDirection, applyPlacement, conjugate, IDENTITY_PLACEMENT, type Placement } from "../../../assembly/placement.ts";
import { unitLabelOf } from "../../../document/display.ts";
import { usesDecimalComma } from "../../../i18n/registry.ts";
import { useI18n } from "../../../i18n/runtime.ts";
import type { BodyView } from "../../../model/editors.ts";
import { cx } from "../../../ui/cx.ts";
import { ValueField } from "../../../ui/ValueField.tsx";
import { eyeDirection } from "../../../viewport/camera.ts";
import type { Vec3 } from "../../../viewport/math.ts";
import type { Viewport } from "../../../viewport/types.ts";
import { boxAt, boxOn, facingSide, outline, pointIn, repeatsFor, repeatsOn, sidesOf, sizeFromCorner, turnFrom, type HandleBox } from "./handle-geometry.ts";
import { nice, patternText, readPattern, turned } from "./pattern-model.ts";
import { handlePlaceOf } from "./surface-target.ts";
import type { Surfaces } from "./use-surfaces.ts";

type P2 = { x: number; y: number };
interface Drag {
  kind: "size" | "turn";
  /** The box when the drag began. */
  box: HandleBox;
  repeats: number;
  start: number;
  value: number;
  from: readonly [number, number];
}
/** The box is about this wide on the screen at least, on a small part down to the second number, and never wider than this share of the view. */
const BOX_PX = 96, SMALL_BOX_PX = 32, BOX_SHARE = 0.6;
const KNOB_PX = 30;
/** Half of the field with its unit and the share before it, and half of a handle. */
const FIELD_PX = { x: 100, y: 28 } as const;

export interface SurfaceHandleProps {
  /** In the coordinates of the document. */
  viewport: Pick<Viewport, "worldToClient" | "pointOnPlane" | "on" | "getView">;
  surfaces: Surfaces;
  bodies: readonly BodyView[];
  placeOf: (body: string) => Placement | undefined;
}

const f1 = (n: number): string => n.toFixed(1);
const repeatText = (n: number): string => (n >= 1 ? `${n} ×` : `1/${1 / n} ×`);

export function SurfaceHandle({ viewport, surfaces, bodies, placeOf }: SurfaceHandleProps) {
  const { t, language } = useI18n();
  const comma = usesDecimalComma(language);
  const host = useRef<HTMLDivElement>(null);
  const [layer, setLayer] = useState<DOMRect | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const givenUp = useRef(false);
  const [side, setSide] = useState<{ body: string; normal: Vec3 } | null>(null);
  const { target, shown, values } = surfaces;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const again = (): void => setLayer(el.getBoundingClientRect());
    const off = viewport.on("view", again), resize = new ResizeObserver(again);
    resize.observe(el);
    return () => {
      off();
      resize.disconnect();
    };
  }, [viewport]);

  const lies = useMemo(() => handlePlaceOf(shown, target, bodies), [shown, target, bodies]);
  const bodyId = lies?.body, texture = lies?.texture ?? null;
  const body = bodies.find((b) => b.id === bodyId);
  // As a text: the pattern changes with every step of a drag, the faces do not, and finding the sides of a large part takes a moment.
  const faces = lies?.faces?.join(" ") ?? null;
  const sides = useMemo(() => (body ? sidesOf(body.mesh, faces === null ? null : new Set(faces.split(" ").map(Number))) : []), [body, faces]);
  const at = (bodyId === undefined ? undefined : placeOf(bodyId)) ?? IDENTITY_PLACEMENT;

  const project = useCallback(
    (p: Vec3): P2 | null => {
      const c = viewport.worldToClient(applyPlacement(at, p));
      return c && layer ? { x: c.x - layer.left, y: c.y - layer.top } : null;
    },
    [viewport, layer, at],
  );

  // Esc during a drag puts the pattern back.
  const { cancel } = surfaces;
  useEffect(() => {
    if (!drag) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      cancel();
      setDrag(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [drag, cancel]);

  // A handle that goes away while it is held (another workspace or tab by a key, another part, another project) leaves no half change behind.
  const held = useRef<(() => void) | null>(null);
  useEffect(() => {
    held.current = drag ? cancel : null;
  }, [drag, cancel]);
  useEffect(() => () => held.current?.(), []);

  // ---- where it lies
  const view = viewport.getView();
  const toEye = applyDirection({ move: [0, 0, 0], turn: conjugate(at.turn) }, eyeDirection(view.azimuth, view.elevation));
  const spot = layer ? facingSide(sides, toEye, side !== null && side.body === bodyId ? side.normal : null) : null;
  // Kept for the next view, so that the box does not jump to and fro between two sides that show alike.
  if (spot && bodyId !== undefined && (side === null || side.body !== bodyId || side.normal.some((n, i) => n !== spot.normal[i]))) setSide({ body: bodyId, normal: spot.normal });
  const usable = texture !== null && spot !== null && layer !== null && values !== null && values.size !== undefined && values.rotation !== undefined;

  let box: HandleBox | null = null, repeats = 1;
  if (drag) {
    repeats = drag.repeats;
    if (drag.kind === "size") {
      // The upper left corner is held while the opposite one is pulled.
      const width = drag.value * drag.repeats, height = (width * drag.box.height) / drag.box.width;
      box = { ...drag.box, origin: pointIn(drag.box, 0, drag.box.height - height), width, height };
    } else {
      const angle = ((drag.value - drag.start) * Math.PI) / 180, c = Math.cos(angle), s = Math.sin(angle), { across: a, up: b, width, height } = drag.box;
      const across: Vec3 = [a[0] * c + b[0] * s, a[1] * c + b[1] * s, a[2] * c + b[2] * s], up: Vec3 = [b[0] * c - a[0] * s, b[1] * c - a[1] * s, b[2] * c - a[2] * s];
      box = { origin: pointIn({ origin: pointIn(drag.box, width / 2, height / 2), across, up }, -width / 2, -height / 2), across, up, width, height };
    }
  } else if (usable && layer) {
    const one = boxAt(texture, spot.point, spot.normal, 1), a = project(spot.point), b = project(pointIn({ ...one, origin: spot.point }, 1, 0)), c = project(pointIn({ ...one, origin: spot.point }, 0, 1));
    if (a && b && c) {
      const perMm = Math.max(Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - a.x, c.y - a.y));
      const start = repeatsFor(perMm * Math.min(texture.tileWidth, texture.tileHeight), { min: BOX_PX, max: Math.max(BOX_PX * 2, Math.min(layer.width, layer.height) * BOX_SHARE) });
      repeats = repeatsOn(spot, texture, start, perMm, SMALL_BOX_PX);
      box = boxOn(spot, texture, repeats);
    }
  }

  const corners = box && [project(box.origin), project(pointIn(box, box.width, 0)), project(pointIn(box, box.width, box.height)), project(pointIn(box, 0, box.height))];
  const stretches = box && spot ? outline(spot, box) : [];
  const plane = (b: HandleBox) => ({ origin: applyPlacement(at, b.origin), xAxis: applyDirection(at, b.across), yAxis: applyDirection(at, b.up) });
  const place = (b: HandleBox, e: PointerEvent): readonly [number, number] | null => {
    const hit = viewport.pointOnPlane(e.clientX, e.clientY, plane(b));
    return hit ? [hit.u, hit.v] : null;
  };
  const begin = (kind: Drag["kind"]) => (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !box || values?.size === undefined || values.rotation === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const from = place(box, e);
    if (!from) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setTyped(null);
    const start = kind === "size" ? values.size : values.rotation;
    setDrag({ kind, box, repeats, start, value: start, from });
  };
  const move = (e: PointerEvent<HTMLElement>): void => {
    if (!drag) return;
    const to = place(drag.box, e);
    if (!to) return;
    const { width, height } = drag.box;
    // The corner keeps its distance to the pointer that took it.
    const value =
      drag.kind === "size"
        ? Math.min(surfaces.range.max, Math.max(surfaces.range.min, nice(sizeFromCorner(drag.box, drag.repeats, to[0] - drag.from[0] + width, to[1] - drag.from[1]))))
        : turned(turnFrom(drag.start, [drag.from[0] - width / 2, drag.from[1] - height / 2], [to[0] - width / 2, to[1] - height / 2]));
    if (value === drag.value) return;
    setDrag({ ...drag, value });
    surfaces.preview(drag.kind === "size" ? { size: value } : { rotation: value });
  };
  const end = (): void => {
    if (!drag) return;
    setDrag(null);
    if (drag.value === drag.start) surfaces.cancel();
    else surfaces.commit(drag.kind === "size" ? { size: drag.value } : { rotation: drag.value });
  };

  let drawing = null;
  if (box && layer && corners && corners.every((c) => c !== null) && values?.size !== undefined && values.rotation !== undefined) {
    const [ll, lr, ur, ul] = corners as [P2, P2, P2, P2];
    const middle = { x: (ll.x + ur.x) / 2, y: (ll.y + ur.y) / 2 };
    // The knob stands off the edge that is uppermost in the pattern, away from the middle of the box.
    const top = { x: (ul.x + ur.x) / 2, y: (ul.y + ur.y) / 2 }, away = Math.hypot(top.x - middle.x, top.y - middle.y) || 1;
    const knob = { x: top.x + ((top.x - middle.x) / away) * KNOB_PX, y: top.y + ((top.y - middle.y) / away) * KNOB_PX };
    const low = { x: (ll.x + lr.x) / 2, y: (ll.y + lr.y) / 2 }, down = Math.hypot(low.x - middle.x, low.y - middle.y) || 1;
    // The dimension line stands off so far that its field leaves the corner free.
    const lineAt = (away: number) => {
      const off = { x: ((low.x - middle.x) / down) * away, y: ((low.y - middle.y) / down) * away };
      const a = { x: ll.x + off.x, y: ll.y + off.y }, b = { x: lr.x + off.x, y: lr.y + off.y };
      return { a, b, field: { x: Math.min(layer.width - 96, Math.max(96, (a.x + b.x) / 2)), y: Math.min(layer.height - 20, Math.max(20, (a.y + b.y) / 2)) } };
    };
    let apart = 22;
    while (apart < 90 && [lr, knob].some((p) => Math.abs(lineAt(apart).field.x - p.x) < FIELD_PX.x && Math.abs(lineAt(apart).field.y - p.y) < FIELD_PX.y)) apart += 4;
    const { a, b, field } = lineAt(apart);
    const invalid = typed !== null && readPattern("size", typed, surfaces.doc.settings, surfaces.range) === null;
    const finish = (): void => {
      const value = typed === null || givenUp.current ? null : readPattern("size", typed, surfaces.doc.settings, surfaces.range);
      if (value !== null && typed !== patternText("size", values.size!, surfaces.doc.settings, comma)) surfaces.commit({ size: value });
      setTyped(null);
    };
    const drawn = (on: boolean): string =>
      stretches
        .flatMap((s) => {
          const p = s.on === on ? project(s.from) : null, q = p && project(s.to);
          return p && q ? [line(p, q)] : [];
        })
        .join("");
    const line = (p: P2, q: P2): string => `M${f1(p.x)} ${f1(p.y)}L${f1(q.x)} ${f1(q.y)}`;
    drawing = (
      <>
        <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible" fill="none" strokeLinejoin="round" strokeLinecap="round">
          {(["var(--c-surface)", "var(--c-primary)"] as const).map((stroke, i) => (
            <g key={stroke} stroke={stroke} strokeWidth={i === 0 ? 3.5 : 1.5}>
              <g data-testid={i === 1 ? "surface-box" : undefined}>
                {[true, false].map((on) => (
                  // Beside the part the line is pale and dashed, so that the box is seen to end where the part ends.
                  <path key={String(on)} data-on={on} {...(on ? {} : { strokeDasharray: "3 5", strokeOpacity: i === 0 ? 0.35 : 0.6 })} d={drawn(on)} />
                ))}
              </g>
              <path d={line(top, knob)} />
              <path d={`${line(ll, a)}${line(lr, b)}${line(a, b)}`} strokeWidth={i === 0 ? 3 : 1} />
            </g>
          ))}
        </svg>
        <span
          data-testid="surface-size-handle"
          aria-hidden="true"
          onPointerDown={begin("size")}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          className="pointer-events-auto absolute grid size-7 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize touch-none place-items-center"
          style={{ left: lr.x, top: lr.y }}
        >
          <i className={cx("block size-3.5 rounded-[2px] border-2 border-primary", drag?.kind === "size" ? "bg-primary" : "bg-surface")} />
        </span>
        <span
          data-testid="surface-turn-handle"
          aria-hidden="true"
          onPointerDown={begin("turn")}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          className="pointer-events-auto absolute grid size-7 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none place-items-center active:cursor-grabbing"
          style={{ left: knob.x, top: knob.y }}
        >
          <i className={cx("block size-4 rounded-full border-2 border-primary", drag?.kind === "turn" ? "bg-primary" : "bg-surface")} />
          {drag?.kind === "turn" ? (
            <b className="mono absolute bottom-full left-1/2 -translate-x-1/2 rounded-ctl border border-muted bg-surface px-1.5 py-0.5 text-[12.5px] font-medium whitespace-nowrap text-fg shadow-card" data-testid="surface-turn-text">
              {patternText("rotation", drag.value, surfaces.doc.settings, comma)}°
            </b>
          ) : null}
        </span>
        <span data-overlay="" className="pointer-events-auto absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-1" style={{ left: field.x, top: field.y }}>
          {repeats === 1 ? null : (
            <span className="mono rounded-ctl bg-surface px-1 text-[12px] whitespace-nowrap text-muted" data-testid="surface-repeats">
              {repeatText(repeats)}
            </span>
          )}
          <ValueField
            value={typed ?? patternText("size", drag?.kind === "size" ? drag.value : values.size, surfaces.doc.settings, comma)}
            onChange={setTyped}
            unit={unitLabelOf(surfaces.doc.settings)}
            label={t("steps.appearance.pattern.field", { name: t("steps.appearance.pattern.size"), unit: unitLabelOf(surfaces.doc.settings) })}
            active={typed !== null || drag?.kind === "size"}
            invalid={invalid}
            data-testid="surface-size-field"
            onFocus={(e) => {
              givenUp.current = false;
              setTyped(e.currentTarget.value);
              e.currentTarget.select();
            }}
            onBlur={finish}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter" && !invalid) e.currentTarget.blur();
              if (e.key === "Escape") {
                givenUp.current = true;
                e.currentTarget.blur();
              }
            }}
          />
        </span>
      </>
    );
  }
  return (
    <div ref={host} data-testid="surface-handle" className="pointer-events-none absolute inset-0 z-[2] overflow-hidden">
      {drawing}
    </div>
  );
}
