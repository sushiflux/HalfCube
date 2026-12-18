// The hints of a view: the page is dimmed, a thin sharp frame stands round the real control, and a calm card with an accent stroke says what the control does (title, one or two
// sentences, step x of y, next, skip). The controls are the elements that carry `data-hint="<id>"`; one that is not on the page right now (a panel that is closed, a tool that
// is not there in this mode) is skipped, so a hint never points at nothing. The frame follows the control while the window is resized, a panel changes its width or something
// scrolls (the control is measured every frame while the hints are open, which costs one measurement). The card stays inside the window.
//
// The layer lies over everything of the main window, the manual panel too, and keeps the keyboard: Tab stays on the card, Esc ends the run, the arrow keys go on and back,
// every other key is kept from the page behind (it is dimmed, nothing there may start). Nothing else on the page moves.
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n/runtime.ts";
import type { MessageKey } from "../i18n/types.ts";
import { Button } from "../ui/Button.tsx";
import { cx } from "../ui/cx.ts";
import { useFocusTrap } from "../ui/useFocusTrap.ts";
import { clipTo, frameFor, placeCard, uncovered, type Box } from "./hint-place.ts";
import { hintAfter, hintBefore, runPosition, visibleHints, type HintId, type HintView } from "./live-helper-model.ts";

/** The control of a hint that is on the page now: the first element with its `data-hint` that has a size, is not hidden and lies at least partly in the window. */
export function findHintControl(id: HintId, root: ParentNode = document): HTMLElement | null {
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(`[data-hint="${id}"]`))) {
    if (isShown(el)) return el;
  }
  return null;
}

function isShown(el: HTMLElement): boolean {
  if (el.getClientRects().length === 0) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return false;
  if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= window.innerWidth || rect.top >= window.innerHeight) return false;
  return getComputedStyle(el).visibility !== "hidden";
}

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) };
};

/** The part of the control that can be seen: cut by the areas around it that clip what runs out of them, and by another marked control that lies over its end. */
function seenBox(control: HTMLElement): Box {
  const clips: Box[] = [];
  for (let el = control.parentElement; el && el !== document.body; el = el.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(el);
    if (overflowX !== "visible" && overflowY !== "visible") clips.push(boxOf(el));
  }
  const covers = Array.from(document.querySelectorAll<HTMLElement>("[data-hint]"))
    .filter((el) => !el.contains(control) && !control.contains(el) && isShown(el))
    .map(boxOf);
  return uncovered(clipTo(boxOf(control), clips), covers);
}

interface Info {
  frame: Box;
  index: number;
  total: number;
  last: boolean;
  id: HintId;
}

const same = (a: Info | null, b: Info): boolean =>
  a !== null && a.id === b.id && a.index === b.index && a.total === b.total && a.last === b.last && a.frame.left === b.frame.left && a.frame.top === b.frame.top && a.frame.width === b.frame.width && a.frame.height === b.frame.height;

export interface HintsLayerProps {
  view: HintView;
  current: HintId;
  /** Goes to another hint (the one asked for, or the next one that is on the page when the current one went away). */
  onGo: (id: HintId) => void;
  /** The run is over: skipped, done, Esc, or nothing is left on the page. */
  onEnd: () => void;
  /** "Handbuch öffnen" on the last card. */
  onManual: () => void;
}

export function HintsLayer({ view, current, onGo, onEnd, onManual }: HintsLayerProps) {
  const { t } = useI18n();
  const textId = useId();
  const [info, setInfo] = useState<Info | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [settling, setSettling] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const live = useRef({ view, current, onGo, onEnd });
  useEffect(() => {
    live.current = { view, current, onGo, onEnd };
  });
  const infoRef = useRef<Info | null>(null);

  // One look at the page: which hints are on it, where the current one's control is. Runs before the first paint and then every frame.
  useLayoutEffect(() => {
    let frame = 0;
    const look = () => {
      const run = live.current;
      const visible = visibleHints(run.view, (id) => findHintControl(id) !== null);
      const position = runPosition(run.view, run.current, visible);
      if (position.id === null) {
        // Nothing is left from here on: go back to the last one that is, or end the run when the page has none at all.
        const before = hintBefore(run.view, run.current, visible);
        if (before === null) {
          run.onEnd();
          return;
        }
        run.onGo(before);
      } else if (position.id !== run.current) {
        run.onGo(position.id);
      } else {
        const control = findHintControl(position.id);
        if (control) {
          const next: Info = {
            frame: frameFor(seenBox(control), { width: window.innerWidth, height: window.innerHeight }),
            index: position.index,
            total: position.total,
            last: position.last,
            id: position.id,
          };
          if (!same(infoRef.current, next)) {
            infoRef.current = next;
            setInfo(next);
          }
        }
      }
      frame = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(frame);
  }, [view]);

  // The size of the card, measured again when its words change.
  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const measure = () => setSize((s) => (s && s.width === el.offsetWidth && s.height === el.offsetHeight ? s : { width: el.offsetWidth, height: el.offsetHeight }));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [info?.id]);

  // The frame and the card glide to the next control (not while they only follow a moving control, and never with reduced motion).
  const [lastCurrent, setLastCurrent] = useState(current);
  if (lastCurrent !== current) {
    setLastCurrent(current);
    setSettling(true);
  }
  useEffect(() => {
    if (!settling) return;
    const timer = window.setTimeout(() => setSettling(false), 260);
    return () => window.clearTimeout(timer);
  }, [settling, current]);

  // The keyboard belongs to the card: Tab stays on it (the focus trap), Esc ends, the arrows move, nothing else reaches the page.
  const go = useRef({ next: () => {}, back: () => {} });
  useEffect(() => {
    go.current = {
      next: () => {
        const run = live.current;
        const visible = visibleHints(run.view, (id) => findHintControl(id) !== null);
        const after = hintAfter(run.view, run.current, visible);
        if (after === null) run.onEnd();
        else run.onGo(after);
      },
      back: () => {
        const run = live.current;
        const visible = visibleHints(run.view, (id) => findHintControl(id) !== null);
        const before = hintBefore(run.view, run.current, visible);
        if (before !== null) run.onGo(before);
      },
    };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab") return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        live.current.onEnd();
        return;
      }
      if ((event.key === "ArrowRight" || event.key === "ArrowLeft") && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "ArrowRight") go.current.next();
        else go.current.back();
        return;
      }
      event.stopPropagation();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);
  useFocusTrap(card, info !== null, primary);
  // The button that goes on is another element at the last card: the focus follows it, so the keyboard keeps working from card to card.
  const shownId = info?.id;
  useEffect(() => {
    if (shownId !== undefined) primary.current?.focus({ preventScroll: true });
  }, [shownId]);

  const place = info && size ? placeCard(info.frame, size, { width: window.innerWidth, height: window.innerHeight }) : null;
  const key = (field: "title" | "text") => `main.liveHelper.hints.${view}.${info?.id ?? current}.${field}` as MessageKey;
  const title = t(key("title"));
  const glide = settling ? "motion-safe:transition-[left,top,width,height] motion-safe:duration-200 motion-safe:ease-out" : "";

  return createPortal(
    <div className="fixed inset-0 z-[120]" data-testid="hint-layer" data-view={view}>
      {info ? (
        <div
          aria-hidden="true"
          data-testid="hint-frame"
          data-hint-id={info.id}
          className={cx("pointer-events-none absolute rounded-ctl", glide)}
          style={{ left: info.frame.left, top: info.frame.top, width: info.frame.width, height: info.frame.height, boxShadow: "0 0 0 2px var(--c-primary), 0 0 0 4px var(--c-surface), 0 0 0 9999px var(--hint-veil)" }}
        />
      ) : null}
      {info ? (
        <div
          ref={card}
          role="dialog"
          aria-modal="true"
          aria-label={t("main.liveHelper.hint.label", { title })}
          aria-describedby={textId}
          data-testid="hint-card"
          data-side={place?.side}
          tabIndex={-1}
          className={cx(
            "absolute w-[340px] max-w-[calc(100vw-16px)] overflow-hidden rounded-card border border-line-strong bg-surface py-3 pr-4 pl-[18px] text-fg shadow-dialog outline-none",
            glide,
            // Until the card has been measured it is there (so it can take the focus) but not seen.
            place === null && "opacity-0",
          )}
          style={{ left: place?.left ?? 0, top: place?.top ?? 0 }}
        >
          {/* The accent stroke sits flush on the card's left edge over its full height; the card clips it with its own corners. */}
          <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" />
          <div className="mb-1.5 flex min-h-[18px] items-center gap-3 text-[12px] font-medium text-muted" data-testid="hint-count">
            {t("main.liveHelper.hint.count", { current: info.index, total: info.total })}
          </div>
          <h3 className="text-[15px] leading-snug font-semibold" data-testid="hint-title">
            {title}
          </h3>
          <p id={textId} className="mt-1 mb-3 text-[13.5px] leading-[1.5]" data-testid="hint-text">
            {t(key("text"))}
          </p>
          <div className="flex items-center justify-between gap-2">
            {info.last ? (
              info.index > 1 ? (
                <Button variant="quiet" size="sm" className="-ml-2" onClick={() => go.current.back()} data-testid="hint-back">
                  {t("main.liveHelper.hint.back")}
                </Button>
              ) : (
                <span />
              )
            ) : (
              <Button variant="quiet" size="sm" className="-ml-2" onClick={() => live.current.onEnd()} data-testid="hint-skip">
                {t("main.liveHelper.hint.skip")}
              </Button>
            )}
            <span className="flex flex-wrap items-center justify-end gap-2">
              {!info.last && info.index > 1 ? (
                <Button size="sm" onClick={() => go.current.back()} data-testid="hint-back">
                  {t("main.liveHelper.hint.back")}
                </Button>
              ) : null}
              {info.last ? (
                <>
                  <Button size="sm" onClick={onManual} data-testid="hint-manual">
                    {t("main.liveHelper.hint.manual")}
                  </Button>
                  <Button variant="primary" size="sm" ref={primary} onClick={() => live.current.onEnd()} data-testid="hint-done">
                    {t("main.liveHelper.hint.done")}
                  </Button>
                </>
              ) : (
                <Button variant="primary" size="sm" ref={primary} onClick={() => go.current.next()} data-testid="hint-next">
                  {t("main.liveHelper.hint.next")}
                </Button>
              )}
            </span>
          </div>
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
