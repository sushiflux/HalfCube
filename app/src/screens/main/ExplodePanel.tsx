// The panel of the exploded view, right above its button in the view bar: the slider and its value, the guide lines, how much comes apart (only where there are
// several levels) and "Zurücksetzen" for what was dragged by hand. The head says what the view is, or what is wrong with a typed value, in the same room, so nothing
// moves. The panel follows the slider by itself (explode-view.ts); the window around it is not drawn again.
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type RefObject } from "react";
import type { ExplodeDepth } from "../../assembly/explode-scene.ts";
import { useT } from "../../i18n/runtime.ts";
import { Checkbox } from "../../ui/Checkbox.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { RangeSlider } from "../../ui/RangeSlider.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { ValueField } from "../../ui/ValueField.tsx";
import { explodeKey, percentProblem, percentValue } from "./explode-text.ts";
import type { ExplodeView } from "./explode-view.ts";

/** What the view bar needs of the exploded view: its button and, while it is on, its panel. */
export interface ExplodeBarProps {
  view: ExplodeView;
  on: boolean;
  /** A sketch or a function owns the view: the button is switched off. */
  busy: boolean;
  onToggle: () => void;
  /** Something was dragged by hand, so there is something to take back. */
  canReset: boolean;
  onReset: () => void;
  /** Esc in the panel, when no value is being typed. */
  onEscape: () => void;
  /** The workspace has no exploded view: the button is not there, its place stays free. */
  concealed?: boolean | undefined;
}

const separator = <span aria-hidden="true" className="mx-0.5 h-6 w-px flex-none bg-line-strong" />;

/** Keeps the panel over its button, but never outside the view: `EDGE` px of the view stay free on both sides. */
const EDGE = 12;
const GAP = 8;

export function ExplodePanel({ view, canReset, onReset, onEscape, button, frame }: Pick<ExplodeBarProps, "view" | "canReset" | "onReset" | "onEscape"> & { button: RefObject<HTMLElement | null>; frame: RefObject<HTMLElement | null> }) {
  const t = useT();
  const state = useSyncExternalStore(view.subscribe, view.get);
  const root = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [left, setLeft] = useState<number | null>(null);

  useLayoutEffect(() => {
    const [panel, at, around] = [root.current, button.current, frame.current];
    if (!panel || !at || !around) return;
    const place = (): void => {
      const [box, middle] = [around.getBoundingClientRect(), at.getBoundingClientRect()];
      const wide = panel.offsetWidth;
      setLeft(Math.round(Math.max(EDGE, Math.min(box.width - wide - EDGE, middle.left + middle.width / 2 - box.left - wide / 2))));
    };
    place();
    const observer = new ResizeObserver(place);
    for (const el of [panel, around]) observer.observe(el);
    return () => observer.disconnect();
  }, [button, frame]);

  const percent = Math.round(state.t * 100);
  const problem = typed === null ? null : percentProblem(typed);
  const take = (): void => {
    if (typed === null) return;
    const value = percentValue(typed);
    setTyped(null);
    if (value !== null && value !== percent) view.slideTo(value / 100, true);
  };
  const onFieldKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    // A wrong text stays to be corrected; Esc puts the value back.
    if (event.key === "Enter" && problem !== null) return;
    if (event.key === "Enter") take();
    else setTyped(null);
    event.currentTarget.blur();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onEscape();
  };

  return (
    <div
      ref={root}
      role="group"
      aria-label={t("steps.explode.title")}
      data-overlay=""
      data-testid="explode-panel"
      onKeyDown={onKeyDown}
      className={cx("pointer-events-auto absolute bottom-full z-40 grid w-max max-w-[calc(100%-24px)] gap-2 rounded-card border border-muted bg-surface px-2.5 pt-2 pb-2.5 text-fg shadow-dialog", left === null && "invisible")}
      style={{ left: left ?? EDGE, marginBottom: GAP }}
    >
      <div className="flex min-h-6 items-center gap-2 text-[13.5px]">
        <span className="flex text-[20px]">
          <Glyph name="fnExplode" />
        </span>
        <b className="font-semibold whitespace-nowrap">{t("steps.explode.title")}</b>
        <span className="min-w-4 flex-1" />
        {/* The longest of its texts keeps the room, so a wrong value changes no size. */}
        <span className="grid text-right text-[12.5px] leading-[18px] font-medium" role="status" aria-live="polite">
          {[null, "percentEmpty", "percentNotNumber", "percentRange"].map((id) => (
            <span key={id} aria-hidden={problem !== id} data-testid={id !== null && problem === id ? "explode-note" : undefined} className={cx("col-start-1 row-start-1", problem !== id && "invisible", id === null ? "text-muted" : "text-error")}>
              {t(id === null ? "steps.explode.viewOnly" : explodeKey(id))}
            </span>
          ))}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-[200px] flex-none">
          <RangeSlider
            min={0}
            max={100}
            step={1}
            value={percent}
            label={t("steps.explode.slider")}
            valueText={t("steps.explode.sliderValue", { value: percent })}
            testId="explode-slider"
            onChange={(value) => {
              setTyped(null);
              view.slideTo(value / 100);
            }}
            keyValue={slideKey}
          />
        </div>
        <ValueField
          value={typed ?? String(percent)}
          unit="%"
          label={t("steps.explode.percent")}
          active={typed !== null}
          invalid={problem !== null}
          data-testid="explode-percent"
          className="w-[84px]!"
          // The whole value is selected as soon as the field has the keyboard, so typing replaces it; a click must not put the caret into it again.
          onPointerDown={(event) => {
            if (document.activeElement === event.currentTarget) return;
            event.preventDefault();
            event.currentTarget.focus();
          }}
          onFocus={(event) => {
            setTyped(String(percent));
            event.currentTarget.select();
          }}
          onChange={setTyped}
          onBlur={take}
          onKeyDown={onFieldKey}
        />
        {separator}
        <Tip label={t("steps.explode.linesTip")} side="top">
          <Checkbox tone="text" checked={state.lines} onChange={(on) => view.setLines(on)} label={t("steps.explode.lines")} data-testid="explode-lines" />
        </Tip>
        {state.levels ? (
          <>
            {separator}
            <Segmented<ExplodeDepth>
              size="sm"
              orientation="horizontal"
              label={t("steps.explode.depth")}
              value={state.depth}
              onChange={(depth) => view.setDepth(depth)}
              options={[
                { value: "one", label: t("steps.explode.depthOne"), tip: t("steps.explode.depthOneTip"), testId: "explode-depth-one" },
                { value: "all", label: t("steps.explode.depthAll"), tip: t("steps.explode.depthAllTip"), testId: "explode-depth-all" },
              ]}
            />
          </>
        ) : null}
        {separator}
        <Tip label={canReset ? t("steps.explode.resetTip") : t("steps.explode.resetNone")} side="top" align="end">
          <button
            type="button"
            data-testid="explode-reset"
            aria-disabled={!canReset || undefined}
            onClick={() => canReset && onReset()}
            className={cx(
              "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-ctl px-2 text-[13px] font-medium whitespace-nowrap text-fg hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
              !canReset && "cursor-not-allowed opacity-45 hover:bg-transparent",
            )}
          >
            <span className="flex text-[17px]">
              <Glyph name="undo" />
            </span>
            {t("steps.explode.reset")}
          </button>
        </Tip>
      </div>
    </div>
  );
}

/** The arrow keys go by 5 %, Home and End to the ends. */
function slideKey(key: string, value: number | null): number | null {
  const at = value ?? 0;
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return Math.min(100, at + 5);
    case "ArrowLeft":
    case "ArrowDown":
      return Math.max(0, at - 5);
    case "Home":
      return 0;
    case "End":
      return 100;
    default:
      return null;
  }
}
