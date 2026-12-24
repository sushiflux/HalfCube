// The connections in the 3D view: a small quiet sign at each one (a neutral ring with a dot and a short axis in the accent colour), which becomes clear only while
// the pointer is on it or its connection is chosen: then a small card with the symbol of its kind, the whole axis, and how it can move (the arc of a turn, the
// arrows of a slide). The lengths are fixed on the screen, so a sign is the same size at every zoom. A click on a sign chooses its connection.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Vec3 } from "../../viewport/math.ts";
import type { Translate } from "../../i18n/core.ts";
import { KIND_GLYPH } from "../../steps/joint/JointWindow.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { Viewport } from "../../viewport/types.ts";
import type { JointSign } from "./joint-signs.ts";

type P2 = { x: number; y: number };

/** A sign as the screen has it: its point and the screen paths of its axis and motion marks. */
interface Drawn {
  sign: JointSign;
  at: P2;
  /** The short axis of the quiet sign. */
  short: string;
  /** The whole axis, the arcs and the arrow heads of the clear sign. */
  full: string;
}

const add = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const f1 = (n: number): string => n.toFixed(1);

/** An open arrow head at `tip`, coming from `from`. */
function head(tip: P2, from: P2, len = 9, half = 4.5): string {
  let dx = tip.x - from.x;
  let dy = tip.y - from.y;
  const n = Math.hypot(dx, dy) || 1;
  dx /= n;
  dy /= n;
  return `M${f1(tip.x - dx * len - dy * half)} ${f1(tip.y - dy * len + dx * half)}L${f1(tip.x)} ${f1(tip.y)}L${f1(tip.x - dx * len + dy * half)} ${f1(tip.y - dy * len - dx * half)}`;
}

const line = (a: P2, b: P2): string => `M${f1(a.x)} ${f1(a.y)}L${f1(b.x)} ${f1(b.y)}`;

/** The screen drawing of one sign, or null when its point is behind the camera. `project` gives coordinates of the layer. */
export function drawSign(sign: JointSign, project: (p: Vec3) => P2 | null): Drawn | null {
  const at = project(sign.origin);
  if (!at) return null;
  const y = cross(sign.z, sign.x);
  // Pixels per millimetre at the point: the longest of the three unit directions on the screen (one of them lies nearly across the view).
  const ppm = Math.max(
    ...[sign.z, sign.x, y].map((d) => {
      const p = project(add(sign.origin, d, 1));
      return p ? Math.hypot(p.x - at.x, p.y - at.y) : 0;
    }),
  );
  if (!(ppm > 1e-9)) return null;
  const mm = (px: number): number => px / ppm;
  const on = (d: Vec3, px: number): P2 | null => project(add(sign.origin, d, mm(px)));
  const lo = on(sign.z, -18);
  const hi = on(sign.z, 18);
  const short = lo && hi ? line(lo, hi) : "";
  let full = "";
  const kind = sign.kind;
  if (kind !== "rigid" && kind !== "ball") {
    const a = on(sign.z, -56);
    const b = on(sign.z, 56);
    if (a && b) {
      full += line(a, b);
      if (kind === "slider" || kind === "cylindrical") {
        const a1 = on(sign.z, -55);
        const b1 = on(sign.z, 55);
        if (a1 && b1) full += head(b, b1) + head(a, a1);
      }
    }
  }
  // A turn about the axis: an arc around it with an arrow head.
  const arc = (u: Vec3, v: Vec3, px: number, from: number, to: number, lift: number): string => {
    const pts: P2[] = [];
    for (let i = 0; i <= 18; i++) {
      const t = ((from + ((to - from) * i) / 18) * Math.PI) / 180;
      const p = project(add(add(add(sign.origin, sign.z, mm(lift)), u, mm(px) * Math.cos(t)), v, mm(px) * Math.sin(t)));
      if (!p) return "";
      pts.push(p);
    }
    return `M${pts.map((p) => `${f1(p.x)} ${f1(p.y)}`).join("L")}${head(pts[pts.length - 1]!, pts[pts.length - 3]!)}`;
  };
  if (kind === "revolute" || kind === "cylindrical" || kind === "pinSlot" || kind === "planar") full += arc(sign.x, y, 26, -20, 110, 0);
  if (kind === "ball") full += arc(sign.x, y, 22, -30, 200, 0) + arc(y, sign.z, 22, 60, 240, 0);
  if (kind === "pinSlot" || kind === "planar") {
    for (const d of kind === "planar" ? [sign.x, y] : [sign.x]) {
      const a = on(d, -40);
      const b = on(d, 40);
      const a1 = on(d, -39);
      const b1 = on(d, 39);
      if (a && b && a1 && b1) full += line(a, b) + head(b, b1) + head(a, a1);
    }
  }
  return { sign, at, short, full };
}

export interface JointSignsProps {
  t: Translate;
  viewport: Pick<Viewport, "worldToClient" | "on">;
  signs: readonly JointSign[];
  selectedId: string | null;
  onSelect: (sign: JointSign) => void;
}

export function JointSigns({ t, viewport, signs, selectedId, onSelect }: JointSignsProps) {
  const host = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState<Drawn[]>([]);
  const [hot, setHot] = useState<string | null>(null);

  const update = useCallback(() => {
    const el = host.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const project = (p: Vec3): P2 | null => {
      const c = viewport.worldToClient(p);
      return c ? { x: c.x - box.left, y: c.y - box.top } : null;
    };
    setDrawn(signs.flatMap((s) => drawSign(s, project) ?? []));
  }, [viewport, signs]);

  // Placed after every camera change and when the layer's size changes.
  useEffect(() => {
    update();
    const off = viewport.on("view", update);
    const el = host.current;
    const resize = el ? new ResizeObserver(update) : null;
    if (el) resize?.observe(el);
    return () => {
      off();
      resize?.disconnect();
    };
  }, [viewport, update]);

  return (
    <div ref={host} aria-hidden={drawn.length === 0 ? true : undefined} data-testid="joint-signs" className="pointer-events-none absolute inset-0 z-[3] overflow-hidden">
      <svg className="absolute inset-0 size-full overflow-visible" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {drawn.map((d) => {
          const clear = d.sign.id === selectedId || d.sign.id === hot;
          return (
            <path
              key={d.sign.id}
              d={clear ? d.full : d.short}
              data-testid={`joint-axis-${d.sign.id}`}
              stroke="var(--c-primary)"
              strokeWidth={clear ? 2.4 : 1.6}
              opacity={clear ? 1 : 0.75}
              style={clear ? { filter: "drop-shadow(0 0 1.2px var(--c-viewport)) drop-shadow(0 0 1.2px var(--c-viewport))" } : undefined}
            />
          );
        })}
      </svg>
      {drawn.map((d) => {
        const selected = d.sign.id === selectedId;
        const clear = selected || d.sign.id === hot;
        const kind = t(`steps.joint.kind.${d.sign.kind}`);
        const label = t("steps.joint.sign", { name: d.sign.name, kind });
        return (
          <div
            key={d.sign.id}
            style={{ left: d.at.x, top: d.at.y }}
            className={cx("pointer-events-auto absolute", clear ? "-translate-x-3.5 -translate-y-1/2" : "-translate-x-1/2 -translate-y-1/2")}
          >
            <Tip label={clear ? `${d.sign.name} · ${kind}` : ""} side="top" fixed className="flex">
              <button
                type="button"
                aria-label={label}
                aria-pressed={selected}
                data-testid={`joint-sign-${d.sign.id}`}
                data-clear={clear ? "" : undefined}
                data-trouble={d.sign.trouble}
                onPointerEnter={() => setHot(d.sign.id)}
                onPointerLeave={() => setHot((h) => (h === d.sign.id ? null : h))}
                onFocus={() => setHot(d.sign.id)}
                onBlur={() => setHot((h) => (h === d.sign.id ? null : h))}
                onClick={() => onSelect(d.sign)}
                className={cx(
                  "flex cursor-pointer items-center justify-center rounded-[4px] outline-offset-2 focus-visible:outline-2 focus-visible:outline-primary",
                  clear
                    ? cx(
                        "h-7 border px-[5px] text-fg shadow-[0_1px_4px_rgb(0_0_0/0.14)]",
                        selected ? "border-primary bg-primary-soft" : "border-line-strong bg-surface hover:border-primary",
                        d.sign.trouble && "border-warning",
                      )
                    : "size-6",
                )}
              >
                {clear ? (
                  <span aria-hidden="true" className="flex text-[18px]">
                    <Glyph name={KIND_GLYPH[d.sign.kind]} />
                  </span>
                ) : (
                  <span aria-hidden="true" className={cx("grid size-3 place-items-center rounded-full border-[1.5px] bg-surface", d.sign.trouble ? "border-warning" : "border-muted")}>
                    <span className="size-1 rounded-full bg-fg" />
                  </span>
                )}
              </button>
            </Tip>
          </div>
        );
      })}
    </div>
  );
}
