// The context badge over the 3D view (focus layout): which component is active and what the user is editing. It is a slim badge at the
// top left of the top-left view, not a row of its own, so the view gets the height. With one component it says so; in a sketch it shows the
// path and the plane. In an assembly the line on the left has the colour of the active component, the path leads down to it and "Zur Baugruppe" makes the top
// component the active one; while that one is active the badge says how many components there are.
//
// A part that is there several times says so behind its name: what is changed here changes at every place.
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
//
// In a very narrow view (a cell of a split layout, or a single view beside the manual panel) even the wrapped badge would break its words into
// single letters. Below a width the badge takes a compact form instead: one 24 px row with the icon and the name. The name is clipped there, and
// our own tooltip gives the whole phrase: the label words and the plane or component count leave the row but stay in the tooltip and, for a screen
// reader, in the page. The row stays left of the axis navigator (--badge-compact) and above the Home button, which starts lower. When not even that
// has room, the compact row moves under the navigator's box (--badge-under) and takes the width of its view. "Zur Baugruppe" is an icon button in
// both. What opens at the top does not wait for the badge in the second case: the badge is not up there then.
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { badgeForm, type BadgeForm } from "./context-bar-form.ts";

/** The gap between the lower edge of the badge and what opens under it, in CSS pixels (the badge itself stands 8 px below the top of its view). */
export const BADGE_GAP = 8;

/** What the badge is wide at most while it is one row, and when it wraps (the window sets both on the view area). */
const LIMIT_ONE_ROW = "calc(100% - var(--badge-reserve, 164px))";
const LIMIT_WRAPPED = "calc(100% - max(var(--badge-reserve, 164px), var(--badge-reserve-wrapped, 0px)))";
/** The compact row beside the navigator, and the compact row under it (the whole width of the view less the 12 px margins). */
const LIMIT_COMPACT = "calc(100% - var(--badge-compact, 168px))";
const LIMIT_UNDER = "calc(100% - 24px)";
/** A row of the badge is 24 px high; anything above this is a wrapped badge. */
const ONE_ROW_MAX_HEIGHT = 32;

export interface ContextBarProps {
  componentName: string;
  /**
   * An assembly: the line colour of the active component, the names on the way down to it (itself last), how many components there are besides the top one;
   * `also`: that the part is there several times and whom its changes reach ("Änderungen gelten auch für 3 weitere"); `alsoWhere` names those places (its tooltip).
   */
  assembly?: { line: string; path: readonly string[]; count: number; onToAssembly: () => void; also?: string | undefined; alsoWhere?: string | undefined } | undefined;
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
  const [form, setForm] = useState<BadgeForm>("full");
  const toAssembly = assembly !== undefined && path.length > 1 && !sketch;
  // Chooses the form from the width of the view, and in the full form the width limit: the wide one while the text fits in one row, the narrower
  // one as soon as it has to wrap.
  const fit = useCallback(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const style = getComputedStyle(parent);
    const px = (name: string, fallback: number): number => {
      const value = Number.parseFloat(style.getPropertyValue(name));
      return Number.isFinite(value) ? value : fallback;
    };
    const next = badgeForm(parent.clientWidth, { oneRow: px("--badge-reserve", 164), wrapped: px("--badge-reserve-wrapped", 0), compact: px("--badge-compact", 168) }, toAssembly);
    setForm(next);
    if (next === "compact") el.style.maxWidth = LIMIT_COMPACT;
    else if (next === "under") el.style.maxWidth = LIMIT_UNDER;
    else {
      el.style.maxWidth = LIMIT_ONE_ROW;
      if (el.offsetHeight > ONE_ROW_MAX_HEIGHT) el.style.maxWidth = LIMIT_WRAPPED;
    }
  }, [toAssembly]);
  // The text changed (another name, another language): the choice is made again before the next paint.
  useLayoutEffect(fit);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // offsetTop is measured from the body of the view (the positioned parent), the same origin --badge-clear counts from. The compact row under the
    // navigator is not at the top: what opens there keeps its normal place.
    const measure = () => onClearance?.(form === "under" ? 0 : el.offsetTop + el.offsetHeight + BADGE_GAP);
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
  }, [fit, form, onClearance]);

  const line = <span aria-hidden="true" data-testid="context-line" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" style={assembly ? { background: assembly.line } : undefined} />;
  const label = sketch ? t("main.context.sketchEditing") : t("main.context.activeComponent");
  // What the plane line says (or, in an assembly under a sub-component, the button that replaces it).
  // The badge with the names of the other places, as the compact forms say it in one line.
  const also = assembly?.also === undefined ? undefined : assembly.alsoWhere === undefined ? assembly.also : `${assembly.also} (${assembly.alsoWhere})`;
  const info = sketch ? sketch.contextPlane : !assembly ? t("main.context.single") : assembly.count === 1 ? t("steps.component.assemblyOne") : t("steps.component.assembly", { count: assembly.count });

  if (form !== "full") {
    // The compact row: the icon and the name of what is edited (the sketch while one is open, else the active component).
    const shown = sketch ? sketch.name : (path[path.length - 1] ?? componentName);
    const wholePath = [...path, ...(sketch ? [sketch.name] : [])].join(" › ");
    const whole = `${label}: ${wholePath}${also ? ` · ${also}` : ""}${toAssembly ? "" : ` · ${info}`}`;
    return (
      <div
        ref={ref}
        data-overlay=""
        data-testid="context-bar"
        data-form={form}
        className={cx(
          "absolute left-3 z-[2] flex h-6 items-center gap-1.5 overflow-hidden rounded-ctl border border-muted bg-surface pr-2 pl-3.5 text-[12px] leading-none",
          form === "under" ? "top-[min(var(--badge-under,156px),calc(100%-32px))]" : "top-2",
        )}
        style={{ maxWidth: form === "under" ? LIMIT_UNDER : LIMIT_COMPACT }}
      >
        {line}
        <Tip label={whole} fixed align="start" side="bottom" className="min-w-0 flex-1">
          <span data-testid="context-path" className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] leading-[1.2] font-medium">
            <span className={cx("flex shrink-0 text-[15px]", sketch ? "text-primary" : "text-muted")}>
              <Glyph name={sketch ? "pencil" : "component"} />
            </span>
            <b className="min-w-0 truncate font-semibold">{shown}</b>
          </span>
        </Tip>
        {/* The words that left the row: still read by a screen reader (and found by the tooltip above for everyone else). */}
        <span className="sr-only">{`${label}: ${wholePath}${also ? ` · ${also}` : ""}`}</span>
        {assembly && toAssembly ? (
          <Tip label={t("steps.component.toAssemblyTip")} fixed align="end" side="bottom">
            <button
              type="button"
              data-testid="context-to-assembly"
              aria-label={t("steps.component.toAssembly")}
              onClick={assembly.onToAssembly}
              className="inline-flex h-[18px] w-[22px] shrink-0 cursor-pointer items-center justify-center rounded-ctl border border-line-strong text-[14px] hover:bg-surface-2"
            >
              <Glyph name="chevronUp" />
            </button>
          </Tip>
        ) : (
          <span className="sr-only" data-testid="context-plane">
            {info}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      ref={ref}
      data-overlay=""
      data-testid="context-bar"
      data-form="full"
      // Room is left for the Home button and the axis navigator (top right of the same view); the width limit is set by fit() (max-width).
      className="absolute top-2 left-3 z-[2] flex min-h-6 flex-wrap items-center gap-x-2.5 gap-y-1 overflow-hidden rounded-ctl border border-muted bg-surface py-[3px] pr-2.5 pl-3.5 text-[12px] leading-none [overflow-wrap:anywhere]"
      style={{ maxWidth: LIMIT_ONE_ROW }}
    >
      {line}
      <span className="max-w-full font-medium text-muted">{label}</span>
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
      {assembly?.also ? (
        <Tip label={assembly.alsoWhere ?? assembly.also} fixed align="start" side="bottom" className="max-w-full">
          {/* Focusable, so the names of the other places reach the keyboard too; a screen reader gets them as the description. */}
          <span
            data-testid="context-also"
            tabIndex={0}
            aria-label={assembly.alsoWhere ? `${assembly.also}. ${assembly.alsoWhere}` : assembly.also}
            className="inline-flex max-w-full items-center gap-1.5 rounded-ctl leading-[1.2] font-medium text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <span aria-hidden="true" className="flex shrink-0 text-[14px]">
              <Glyph name="partsEqual" />
            </span>
            <span aria-hidden="true">{assembly.also}</span>
          </span>
        </Tip>
      ) : null}
      {assembly && toAssembly ? (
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
        {info}
      </span>
      )}
    </div>
  );
}
