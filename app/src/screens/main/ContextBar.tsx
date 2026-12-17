// The context badge over the 3D view (focus layout): which component is active and what the user is editing. It is a slim badge at the
// top left of the top-left view, not a row of its own, so the view gets the height. With one component it says so; in a sketch it shows the
// path and the plane. In an assembly the line on the left has the colour of the active component, the path leads down to it and "Zur Baugruppe" makes the top
// component the active one; while that one is active the badge says how many components there are.
//
// Where it sits: 8 px below the top and 12 px from the left edge of the body of view 0 (the top-left view). With several views (or one shown
// alone) that is under the 30 px header of the view, and the badge is as wide as the view leaves room for beside its axis navigator; a longer
// text wraps to a second row instead of being cut. Everything else that opens at the top left or the top centre (sketch prompt, extrude panel,
// hints) starts under it (--badge-clear, set by the window on the view area): at least 40 px below the top of the view area (56 px under a view
// header), and always 8 px under the badge's real lower edge, which this component reports, so a badge that wraps to two or three rows pushes
// them down instead of lying over them. On the right it leaves room for the Home button and the axis navigator of its view: one row may reach
// the navigator (--badge-reserve; the buttons beside it start 26 px lower, under a one-row badge), but a badge that wraps keeps clear of those
// buttons as well (--badge-reserve-wrapped), so in the narrow cells of a layout with several views no row lies over Home or "Gegenseite".
// Whatever the width, the full text stays: it wraps between the parts of the badge and, when one part is wider than the badge, inside it; it is
// never cut off or shortened with an ellipsis. Only the badge itself takes the pointer; the view around it keeps its mouse.
import { useCallback, useLayoutEffect, useRef } from "react";
import { useT } from "../../i18n/runtime.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";

/** The gap between the lower edge of the badge and what opens under it, in CSS pixels (the badge itself stands 8 px below the top of its view). */
export const BADGE_GAP = 8;

/** What the badge is wide at most while it is one row, and when it wraps (the window sets both on the view area). */
const LIMIT_ONE_ROW = "calc(100% - var(--badge-reserve, 164px))";
const LIMIT_WRAPPED = "calc(100% - max(var(--badge-reserve, 164px), var(--badge-reserve-wrapped, 0px)))";
/** A row of the badge is 24 px high; anything above this is a wrapped badge. */
const ONE_ROW_MAX_HEIGHT = 32;

export interface ContextBarProps {
  componentName: string;
  /** An assembly: the line colour of the active component, the names on the way down to it (itself last), how many components there are besides the top one. */
  assembly?: { line: string; path: readonly string[]; count: number; onToAssembly: () => void } | undefined;
  /** Name of the sketch being edited and where it lies, as the whole phrase ("Ebene Oben (XY)", "auf Fläche von Körper1"). */
  sketch: { name: string; contextPlane: string } | null;
  /**
   * Told how far below the top of the view body what opens at the top must start to clear this badge (its lower edge plus the gap), whenever the
   * badge changes its size, and 0 when it goes away.
   */
  onClearance?: (px: number) => void;
}

export function ContextBar({ componentName, assembly, sketch, onClearance }: ContextBarProps) {
  const t = useT();
  const path = assembly?.path ?? [componentName];
  const ref = useRef<HTMLDivElement>(null);
  // Chooses the width limit: the wide one while the text fits in one row, the narrower one as soon as it has to wrap.
  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.maxWidth = LIMIT_ONE_ROW;
    if (el.offsetHeight > ONE_ROW_MAX_HEIGHT) el.style.maxWidth = LIMIT_WRAPPED;
  }, []);
  // The text changed (another name, another language): the choice is made again before the next paint.
  useLayoutEffect(fit);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // offsetTop is measured from the body of the view (the positioned parent), the same origin --badge-clear counts from.
    const measure = () => onClearance?.(el.offsetTop + el.offsetHeight + BADGE_GAP);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // A view that gets narrower or wider changes what fits in one row (the limit is chosen from the badge's parent, never from the badge itself, so
    // changing it cannot start the observer again).
    const parent = el.parentElement;
    const parentObserver = new ResizeObserver(fit);
    if (parent) parentObserver.observe(parent);
    return () => {
      observer.disconnect();
      parentObserver.disconnect();
      onClearance?.(0);
    };
  }, [fit, onClearance]);
  return (
    <div
      ref={ref}
      data-overlay=""
      data-testid="context-bar"
      // Room is left for the Home button and the axis navigator (top right of the same view); the width limit is set by fit() (max-width).
      className="absolute top-2 left-3 z-[2] flex min-h-6 flex-wrap items-center gap-x-2.5 gap-y-1 overflow-hidden rounded-ctl border border-muted bg-surface py-[3px] pr-2.5 pl-3.5 text-[12px] leading-none [overflow-wrap:anywhere]"
      style={{ maxWidth: LIMIT_ONE_ROW }}
    >
      <span aria-hidden="true" data-testid="context-line" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" style={assembly ? { background: assembly.line } : undefined} />
      <span className="max-w-full font-medium text-muted">{sketch ? t("main.context.sketchEditing") : t("main.context.activeComponent")}</span>
      <span className="flex max-w-full flex-wrap items-center gap-x-1 gap-y-0.5 text-[13px] leading-[1.2] font-medium" data-testid="context-path">
        <span className="flex shrink-0 text-[15px] text-muted">
          <Glyph name="component" />
        </span>
        {path.map((name, i) => {
          const last = i === path.length - 1 && !sketch;
          return (
            <span key={i} className="inline-flex max-w-full items-center gap-x-1">
              {last ? <b className="min-w-0 font-semibold">{name}</b> : <span className="min-w-0">{name}</span>}
              {last ? null : (
                <span className="flex shrink-0 text-[15px] text-muted">
                  <Glyph name="chevronRight" />
                </span>
              )}
            </span>
          );
        })}
        {sketch ? (
            <span className="inline-flex max-w-full items-center gap-1.5">
              <span className="flex shrink-0 text-[15px] text-primary">
                <Glyph name="pencil" />
              </span>
              <b className="min-w-0 font-semibold">{sketch.name}</b>
            </span>
        ) : null}
      </span>
      {assembly && path.length > 1 && !sketch ? (
        <Tip label={t("steps.component.toAssemblyTip")} side="bottom">
          <button
            type="button"
            data-testid="context-to-assembly"
            onClick={assembly.onToAssembly}
            className="inline-flex h-[18px] shrink-0 cursor-pointer items-center rounded-ctl border border-line-strong px-2 text-[11px] font-semibold whitespace-nowrap hover:bg-surface-2"
          >
            {t("steps.component.toAssembly")}
          </button>
        </Tip>
      ) : (
      <span className="inline-flex max-w-full items-center gap-1.5 leading-[1.2] font-medium text-muted" data-testid="context-plane">
        <span className="flex shrink-0 text-[14px]">
          <Glyph name={sketch ? "plane" : "info"} />
        </span>
        {sketch ? sketch.contextPlane : !assembly ? t("main.context.single") : assembly.count === 1 ? t("steps.component.assemblyOne") : t("steps.component.assembly", { count: assembly.count })}
      </span>
      )}
    </div>
  );
}
