// The context menu of bodies and components, in the browser tree and in the 3D view alike: one entry "Durchsichtigkeit" whose block holds a
// slider (0 to 90 %, steps of 5) and the quick steps 0, 25, 50 and 75 %. No number field.
//
// The block opens with the menu and behaves like a submenu: it goes when the pointer rests on another entry or the keyboard moves to one, and comes back at
// its own entry. The value chosen stays with the menu either way.
//
// The view follows the slider live (onPreview) and nothing is stored. The value is taken when the menu closes: a quick step, Enter, a press
// outside (also a scroll or a resize) take it; Esc drops it and the old value comes back. The caller makes exactly one undo step of it and
// none for a value that equals the old one. Rigid: the block's size never changes while the value does (the note under the slider has the
// room of its longest text from the start).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { TRANSPARENCY_MAX, TRANSPARENCY_MIN, TRANSPARENCY_QUICK, TRANSPARENCY_STEP, type TransparencySummary } from "../../document/body-transparency.ts";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { nextMenuIndex } from "../../ui/menu-keys.ts";
import { RangeSlider } from "../../ui/RangeSlider.tsx";
import { noteFor, percentText, placeMenu, sliderKey, startValueFromMixed, type MenuPlacement, type NamedValue } from "./transparency-model.ts";
import { isHtmlElement, useHostWindow } from "../../ui/host-window.tsx";

export interface TransparencyMenuProps {
  /** Window coordinates the menu opens at. */
  at: { x: number; y: number };
  /** What the bodies show now (read live from the document). */
  summary: TransparencySummary;
  /** Each target body with its stored value (for the note of a mixed selection). */
  values: readonly NamedValue[];
  /** Names the menu for screen readers and the block's header: the body, "3 Körper", the component. */
  name: string;
  /** Header text on the right of the block (what the value goes to). */
  target: string;
  /** Set for a component: its name, for the note that says the value reaches every occurrence. */
  componentName: string | null;
  /** The view shows this value (null: the stored one again). Not an edit: nothing is stored. */
  onPreview: (value: number | null) => void;
  /** The menu is closing: the value to take, or null to leave everything as it was. */
  onClose: (value: number | null) => void;
  /**
   * More entries below the transparency entry (the editing entries of a body row). The function gets the way to end this menu: it takes
   * the value chosen so far, like every other way of closing it.
   */
  extra?: ((done: () => void) => ReactNode) | undefined;
}

/** How long the pointer may be on another entry before the block goes, in ms. */
const SUBMENU_GRACE_MS = 250;

/** The editing entries below the entry: a component of their own, so what draws them is called with the way to end the menu as a plain value. */
function ExtraEntries({ render, done }: { render: (done: () => void) => ReactNode; done: () => void }) {
  return <>{render(done)}</>;
}

export function TransparencyMenu({ at, summary, values, name, target, componentName, onPreview, onClose, extra }: TransparencyMenuProps) {
  const host = useHostWindow();
  const t = useT();
  const rootEl = useRef<HTMLDivElement>(null);
  const subEl = useRef<HTMLDivElement>(null);
  const entry = useRef<HTMLButtonElement>(null);
  const slider = useRef<HTMLDivElement>(null);
  const quick = useRef<(HTMLButtonElement | null)[]>([]);
  const [place, setPlace] = useState<MenuPlacement | null>(null);
  // The value chosen in this menu so far; null while nothing was changed.
  const [pending, setPending] = useState<number | null>(null);
  const pendingRef = useRef<number | null>(null);
  const summaryRef = useRef(summary);
  const closed = useRef(false);
  // Whether the block beside the menu shows. A moment's grace, so the pointer can cross other entries on its way into it.
  const [subOpen, setSubOpen] = useState(true);
  const leaving = useRef<number | null>(null);
  const stay = useCallback(() => {
    if (leaving.current !== null) host.clearTimeout(leaving.current);
    leaving.current = null;
  }, [host]);
  useEffect(() => stay, [stay]);
  const showSub = useCallback(() => {
    stay();
    setSubOpen(true);
  }, [stay]);
  const hideSub = useCallback(() => {
    stay();
    // What had the focus in the block would lose it with it.
    if (subEl.current?.contains(host.document.activeElement)) rootEl.current?.focus({ preventScroll: true });
    setSubOpen(false);
  }, [stay, host]);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    summaryRef.current = summary;
    onCloseRef.current = onClose;
  });

  const stored = summary.kind === "single" ? summary.value : null;
  const shown = pending ?? stored;
  const mixedNow = pending === null && summary.kind === "mixed";

  // Placed once its size is known (it is hidden until then), and the focus goes to the slider.
  const atRef = useRef(at);
  useLayoutEffect(() => {
    const root = rootEl.current;
    const sub = subEl.current;
    if (!root || !sub) return;
    setPlace(placeMenu(atRef.current, { width: root.offsetWidth, height: root.offsetHeight }, { width: sub.offsetWidth, height: sub.offsetHeight }, { width: host.innerWidth, height: host.innerHeight }));
    // The position is read once when the menu opens; it follows nothing afterwards (a scroll or a resize closes it).
  }, [host]);
  useEffect(() => {
    if (place) slider.current?.focus();
  }, [place]);

  /** Ends the menu once: takes the value chosen (when it differs from the stored one) or drops it. */
  const finish = useCallback((take: boolean) => {
    if (closed.current) return;
    closed.current = true;
    const value = pendingRef.current;
    const current = summaryRef.current;
    const same = current.kind === "single" && current.value === value;
    onCloseRef.current(take && value !== null && !same ? value : null);
  }, []);

  const preview = useCallback(
    (value: number) => {
      pendingRef.current = value;
      setPending(value);
      onPreview(value);
    },
    [onPreview],
  );

  // A press outside, a scroll anywhere or a resize close the menu and take the value, like the other ways of closing it.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootEl.current?.contains(target) && !subEl.current?.contains(target)) finish(true);
    };
    const onResizeOrScroll = () => finish(true);
    // Esc drops the value wherever the focus is (a press on the block's background leaves it on the page); nothing else sees this Esc.
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    };
    host.document.addEventListener("keydown", onEscape, true);
    host.document.addEventListener("pointerdown", onPointerDown, true);
    host.addEventListener("resize", onResizeOrScroll);
    host.document.addEventListener("scroll", onResizeOrScroll, true);
    return () => {
      host.document.removeEventListener("keydown", onEscape, true);
      host.document.removeEventListener("pointerdown", onPointerDown, true);
      host.removeEventListener("resize", onResizeOrScroll);
      host.document.removeEventListener("scroll", onResizeOrScroll, true);
    };
  }, [finish, host]);
  const done = useCallback(() => finish(true), [finish]);
  const extraItems = () => Array.from(rootEl.current?.querySelectorAll<HTMLElement>("[data-edit-item]") ?? []);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const onExtra = isHtmlElement(event.target) && event.target.hasAttribute("data-edit-item");
    if (onExtra && (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End")) {
      // The editing entries below the entry are a list of their own: the arrows move through it.
      event.preventDefault();
      event.stopPropagation();
      const items = extraItems();
      const next = nextMenuIndex(event.key, items.indexOf(event.target as HTMLElement), items.length);
      if (next !== null) items[next]?.focus();
      return;
    }
    if (event.key === "Enter" && !(isHtmlElement(event.target) && event.target.localName === "button" && event.target !== entry.current)) {
      // Enter on a quick step is its own click; everywhere else it takes the value and closes.
      event.preventDefault();
      event.stopPropagation();
      if (event.target === entry.current) slider.current?.focus();
      else finish(true);
    } else if (event.key === "Tab") {
      // The focus stays in the menu: the entry, the slider and the quick steps in a ring.
      event.preventDefault();
      const order = [entry.current, ...(subOpen ? [slider.current, ...quick.current] : []), ...extraItems()];
      const at = order.findIndex((el) => el === host.document.activeElement);
      const next = order[(at + (event.shiftKey ? order.length - 1 : 1)) % order.length];
      next?.focus();
    } else if (event.target === entry.current && (event.key === "ArrowRight" || event.key === "ArrowDown")) {
      event.preventDefault();
      showSub();
      // The block is drawn again before it can take the focus.
      host.requestAnimationFrame(() => slider.current?.focus());
    }
  };

  const noteKind = noteFor({ pending: pending !== null && !(summary.kind === "single" && summary.value === pending), mixed: mixedNow, component: componentName !== null });
  const note =
    noteKind === "pending"
      ? t("main.transparency.notePending")
      : noteKind === "mixed"
        ? t("main.transparency.noteMixed", { count: values.length, list: values.map((v) => `${v.name} ${percentText(v.value)}`).join(" · ") })
        : noteKind === "component"
          ? t("main.transparency.noteComponent", { name: componentName ?? "" })
          : t("main.transparency.noteRest");

  const valueWord = shown === null ? t("main.transparency.mixed") : percentText(shown);
  const marks = mixedNow && summary.kind === "mixed" ? summary.values : undefined;

  return createPortal(
    <>
      <div
        ref={rootEl}
        role="menu"
        aria-label={t("main.transparency.menuLabel", { name })}
        data-testid="transparency-menu"
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onFocus={(event) => {
          if ((event.target as Node) === entry.current) showSub();
          else if ((event.target as Node) !== rootEl.current) hideSub();
        }}
        onPointerMove={(event) => {
          // A slider that is being dragged keeps its block.
          if (event.buttons !== 0) return;
          const at = event.target as Node;
          if (entry.current?.contains(at)) showSub();
          else if (at !== rootEl.current && subOpen && leaving.current === null) leaving.current = host.setTimeout(hideSub, SUBMENU_GRACE_MS);
        }}
        style={{ left: place?.root.left ?? 0, top: place?.root.top ?? 0, visibility: place ? "visible" : "hidden" }}
        className="fixed z-50 w-[252px] rounded-ctl border border-muted bg-surface py-1 text-[13px] font-medium text-fg shadow-dialog focus:outline-none"
      >
        <button
          ref={entry}
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={subOpen}
          data-testid="transparency-entry"
          onClick={() => {
            showSub();
            host.requestAnimationFrame(() => slider.current?.focus());
          }}
          className={cx(
            "relative flex h-8 w-full cursor-pointer items-center gap-2.5 px-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
            subOpen ? "bg-surface-2 before:absolute before:top-0 before:bottom-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']" : "hover:bg-surface-2",
          )}
        >
          <span className="text-[18px] text-primary">
            <Glyph name="dropletHalf" />
          </span>
          <span className="flex-1">{t("main.transparency.entry")}</span>
          <span data-testid="transparency-entry-value" className={cx("text-xs font-semibold text-muted", shown !== null && "mono")}>
            {valueWord}
          </span>
          <span className="text-[15px] text-muted">
            <Glyph name="chevronRight" />
          </span>
        </button>
        {extra ? <ExtraEntries render={extra} done={done} /> : null}
      </div>
      <div
        ref={subEl}
        role="group"
        aria-label={t("main.transparency.submenuLabel", { name })}
        data-testid="transparency-submenu"
        onKeyDown={onKeyDown}
        onPointerEnter={stay}
        style={{ left: place?.sub.left ?? 0, top: place?.sub.top ?? 0, visibility: place && subOpen ? "visible" : "hidden" }}
        className="fixed z-50 w-[292px] rounded-ctl border border-muted bg-surface pb-0.5 text-[13px] font-medium text-fg shadow-dialog"
      >
        <div className="flex items-center justify-between gap-2 px-3 pt-1.5 pb-1 text-[11.5px] font-semibold text-muted">
          <b className="font-semibold text-fg">{t("main.transparency.entry")}</b>
          <span data-testid="transparency-target">{target}</span>
        </div>
        <div className="px-3.5 pt-1">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5">
            <RangeSlider
              ref={slider}
              min={TRANSPARENCY_MIN}
              max={TRANSPARENCY_MAX}
              step={TRANSPARENCY_STEP}
              value={shown}
              marks={marks}
              scale={[
                { value: 0, text: "0" },
                { value: 50, text: "50" },
                { value: TRANSPARENCY_MAX, text: percentText(TRANSPARENCY_MAX) },
              ]}
              label={t("main.transparency.slider")}
              valueText={shown === null ? t("main.transparency.mixed") : t("main.transparency.valueText", { value: shown })}
              onChange={preview}
              keyValue={(key, current) => (current === null ? startValueFromMixed(key, summary.kind === "mixed" ? summary.values : [0]) : sliderKey(key, current))}
              testId="transparency-slider"
            />
            <span data-testid="transparency-value" className={cx("min-w-[62px] text-right text-[13px] whitespace-nowrap", shown === null ? "font-medium text-muted italic" : "mono font-semibold text-fg")}>
              {valueWord}
            </span>
          </div>
          <div role="group" aria-label={t("main.transparency.quickLabel")} className="mt-0.5 flex overflow-hidden rounded-ctl border border-line-strong bg-surface">
            {TRANSPARENCY_QUICK.map((q, i) => {
              const on = shown === q;
              return (
                <button
                  key={q}
                  ref={(el) => {
                    quick.current[i] = el;
                  }}
                  type="button"
                  aria-pressed={on}
                  aria-label={t("main.transparency.quickStep", { value: q })}
                  data-testid={`transparency-quick-${q}`}
                  onClick={() => {
                    preview(q);
                    finish(true);
                  }}
                  className={cx(
                    "mono relative h-7 flex-1 cursor-pointer text-[12px] outline-offset-[-3px]",
                    i > 0 && "border-l border-line",
                    on ? "bg-primary-soft font-semibold text-fg" : "font-medium text-muted hover:bg-surface-2 hover:text-fg",
                  )}
                >
                  {percentText(q)}
                  {on ? <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-[3px] bg-primary" /> : null}
                </button>
              );
            })}
          </div>
          <div role="status" data-testid="transparency-note" data-note={noteKind} className="mt-1.5 min-h-[52px] border-t border-line pt-[7px] pb-2 text-[12px] leading-[1.4] text-muted">
            {note}
          </div>
        </div>
      </div>
    </>,
    host.document.body,
  );
}
