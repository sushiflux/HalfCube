// The manual panel beside the 3D view. It is a column of the main window: a slot in the window's layout takes the room (so the view gets narrower and nothing lies over
// the model), and the panel itself is drawn at that slot from outside the page's root element, so that a modal dialog (settings, import, export), which makes the
// page behind it inert, does not lock the manual that explains it.
//
// The manual is the HTML manual of the interface language, shown in a frame of the window's own origin (/handbuch/<language>/index.html, served by the main process,
// desktop/src/manual-serve.ts). A frame is the one way to show a page that has its own styles, scripts and anchors under the program's strict content policy: the policy
// allows frames and videos of the own origin only, and the manual is made the same way for the program and for the browser (one HTML, no second copy of its text).
// The frame is same-origin, so the panel reads its address (the section the reader is at), follows its links (external ones open in the system browser), forwards the key F1
// and sets the colour mode and the contents on request.
//
// The panel moves to a section only when asked (HelpStore.openAt, press); it never follows what the program is doing. The width is dragged at the left edge, with the
// keys, or reset by a double-click, and stored.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n/runtime.ts";
import { contentLanguage } from "../i18n/registry.ts";
import { getDesktopBridge } from "../platform.ts";
import { useTheme } from "../theme/runtime.ts";
import { CornerTabHeader } from "../ui/CornerTabFrame.tsx";
import { cx } from "../ui/cx.ts";
import { ErrorNotice } from "../ui/ErrorNotice.tsx";
import { Glyph } from "../ui/Glyph.tsx";
import { Tip } from "../ui/Tip.tsx";
import { HELP_WIDTH, panelWidthFor, useHelpState, type HelpStore } from "./help-store.ts";
import { manualBase, manualFrameAddress } from "./manual-address.ts";

/** The key code of the error notices of the help (listed in tests/unit/errors/error-catalogue.test.ts). */
/** The pages of the manual are missing. In a development build "npm run build:manual" makes them; an installed program has them in its package. */
const MISSING_CODE = "HC-HELP-001";
const BROWSER_CODE = "HC-HELP-002";

interface Place {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The slot in the window's layout and the panel that is drawn at it. Renders nothing while the panel is closed. */
export function HelpDock({ store, onPress, onClosed }: { store: HelpStore; onPress: () => void; onClosed?: () => void }) {
  const state = useHelpState(store);
  const slot = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const width = panelWidthFor(state.width, windowWidth);

  // The panel follows its slot (the slot is where the window's layout puts it, also while the window is resized).
  useLayoutEffect(() => {
    const el = slot.current;
    if (!state.open || !el) {
      setPlace(null);
      return;
    }
    const measure = () => {
      const r = el.getBoundingClientRect();
      setPlace((p) => (p && p.left === r.left && p.top === r.top && p.width === r.width && p.height === r.height ? p : { left: r.left, top: r.top, width: r.width, height: r.height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(document.documentElement);
    return () => observer.disconnect();
  }, [state.open, width]);

  if (!state.open) return null;
  return (
    <>
      <div ref={slot} aria-hidden="true" data-testid="help-slot" className="flex-none" style={{ width }} />
      {createPortal(
        <HelpPanel store={store} width={width} place={place} onPress={onPress} {...(onClosed ? { onClosed } : {})} />,
        document.body,
      )}
    </>
  );
}

function HelpPanel({ store, width, place, onPress, onClosed }: { store: HelpStore; width: number; place: Place | null; onPress: () => void; onClosed?: () => void }) {
  const { t, language } = useI18n();
  const { mode } = useTheme();
  const state = useHelpState(store);
  const frame = useRef<HTMLIFrameElement>(null);
  const [toc, setToc] = useState(false);
  const [missing, setMissing] = useState<string | null>(null);
  const [browserError, setBrowserError] = useState<string | null>(null);
  const bridge = getDesktopBridge();

  // The frame is made once for this opening, at the section it was asked for; later requests move the open page (below).
  const [source] = useState(() => manualFrameAddress({ language, anchor: state.anchor, theme: mode }));
  const latest = useRef({ state, mode, toc, onPress, store, onClosed });
  useEffect(() => {
    latest.current = { state, mode, toc, onPress, store, onClosed };
  });

  /** Moves the open manual to a section: the address changes (the browser scrolls), or the page scrolls when it is there already. */
  const goTo = (anchor: string) => {
    const win = frame.current?.contentWindow;
    const doc = frame.current?.contentDocument;
    if (!win || !doc) return;
    if (win.location.hash === `#${anchor}`) doc.getElementById(anchor)?.scrollIntoView();
    else win.location.hash = anchor;
  };

  // A new request for a section (the book, F1, a card's link) while the panel is open.
  const seenJump = useRef(state.jump);
  useEffect(() => {
    if (state.jump === seenJump.current) return;
    seenJump.current = state.jump;
    goTo(state.anchor);
  }, [state.jump, state.anchor]);

  // The colour mode and the contents of the page follow the program.
  useEffect(() => {
    const el = frame.current?.contentDocument?.documentElement;
    el?.setAttribute("data-theme", mode);
  }, [mode]);
  useEffect(() => {
    const el = frame.current?.contentDocument?.documentElement;
    if (!el) return;
    el.toggleAttribute("data-toc", toc);
    if (toc) frame.current?.contentDocument?.querySelector<HTMLInputElement>(".toc-filter")?.focus();
  }, [toc]);

  const closePanel = () => {
    const inside = frame.current?.contains(document.activeElement) || document.activeElement === frame.current || panelHas(document.activeElement);
    store.close();
    latest.current.onClosed?.();
    if (inside) document.querySelector<HTMLElement>('[data-testid="help-button"]')?.focus();
  };

  /** The page of the frame has loaded: wire it to the program. */
  const onLoad = () => {
    const win = frame.current?.contentWindow;
    const doc = frame.current?.contentDocument;
    if (!win || !doc) return;
    // Anything that is not the manual (a 404 answer, a missing folder) has no content element.
    if (!doc.getElementById("content")) {
      setMissing(`${window.location.origin}${manualBase(language)}/index.html`);
      return;
    }
    setMissing(null);
    const cur = latest.current;
    doc.documentElement.setAttribute("data-theme", cur.mode);
    doc.documentElement.toggleAttribute("data-toc", cur.toc);
    // The section the reader is at: every move by the contents or a link of the page.
    const reportHash = () => {
      const id = decodeURIComponent(win.location.hash.slice(1));
      if (id !== "") latest.current.store.reportShown(id);
    };
    win.addEventListener("hashchange", reportHash);
    // F1 inside the manual does what it does in the window; Esc closes the panel.
    doc.addEventListener("keydown", (event) => {
      if (event.key === "F1" && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) {
        event.preventDefault();
        latest.current.onPress();
      } else if (event.key === "Escape") {
        event.preventDefault();
        closePanel();
      }
    });
    // A link to the Internet never loads inside the frame: the system browser opens it.
    doc.addEventListener("click", (event) => {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      const href = link?.getAttribute("href") ?? "";
      if (/^https?:\/\//i.test(href)) {
        event.preventDefault();
        void getDesktopBridge()?.openExternal(href);
      }
    });
    if (cur.state.jump !== seenJump.current || win.location.hash.slice(1) !== cur.state.anchor) goTo(cur.state.anchor);
  };

  const openInBrowser = async () => {
    if (!bridge) return;
    setBrowserError(null);
    const answer = await bridge.openManual({ language: contentLanguage(language), anchor: state.shown || state.anchor, theme: mode });
    if (!answer.ok) setBrowserError(answer.message);
  };

  // The divider at the panel's left edge.
  const drag = useRef<{ x: number; width: number; pointerId: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const max = Math.max(HELP_WIDTH.min, Math.min(HELP_WIDTH.max, window.innerWidth - 480));
  const clamp = (w: number) => Math.round(Math.min(max, Math.max(HELP_WIDTH.min, w)));
  const onDividerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, width, pointerId: event.pointerId };
    setDragging(true);
  };
  const onDividerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    store.setWidth(clamp(d.width - (event.clientX - d.x)), { persist: false });
  };
  const onDividerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current || drag.current.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    store.commitWidth();
  };
  const onDividerKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 32 : 8;
    let next: number;
    if (event.key === "ArrowLeft") next = width + step;
    else if (event.key === "ArrowRight") next = width - step;
    else if (event.key === "Home") next = HELP_WIDTH.min;
    else if (event.key === "End") next = max;
    else return;
    event.preventDefault();
    store.setWidth(clamp(next));
  };

  const style = place
    ? { left: place.left, top: place.top, width: place.width, height: place.height }
    : { left: 0, top: 0, width, height: 0, visibility: "hidden" as const };

  return (
    <aside
      role="complementary"
      aria-label={t("main.help.panelName")}
      data-testid="help-panel"
      data-section={state.shown}
      className="fixed z-[110] flex flex-col border-l border-line-strong bg-surface text-fg"
      style={style}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t("main.help.resize")}
        aria-valuenow={width}
        aria-valuemin={HELP_WIDTH.min}
        aria-valuemax={max}
        tabIndex={0}
        data-testid="help-divider"
        className="group absolute top-0 bottom-0 -left-1 z-[2] w-2 cursor-col-resize touch-none focus-visible:outline-none"
        onPointerDown={onDividerDown}
        onPointerMove={onDividerMove}
        onPointerUp={onDividerUp}
        onPointerCancel={() => {
          drag.current = null;
          setDragging(false);
          store.commitWidth();
        }}
        onDoubleClick={() => store.setWidth(HELP_WIDTH.initial)}
        onKeyDown={onDividerKey}
      >
        <span aria-hidden="true" className={cx("absolute top-0 bottom-0 left-[3px] w-0.5 transition-colors", dragging ? "bg-primary" : "bg-transparent group-hover:bg-primary/60 group-focus-visible:bg-primary")} />
      </div>
      <CornerTabHeader
        line
        action={{ kind: "close", label: t("common.closeWindow", { name: t("main.help.panelName") }), onClick: closePanel, testId: "help-close" }}
        contentClassName="gap-1 pl-3"
        data-testid="help-header"
      >
        <span aria-hidden="true" className="flex-none text-[18px] text-primary">
          <Glyph name="book" />
        </span>
        <h2 className="min-w-0 flex-1 truncate pl-1.5 text-[14px] font-semibold" data-testid="help-title">
          {t("main.help.title")}
        </h2>
        <HeaderButton glyph="list" label={toc ? t("main.help.tocHide") : t("main.help.toc")} pressed={toc} onClick={() => setToc((v) => !v)} testId="help-toc" />
        {bridge ? <HeaderButton glyph="externalLink" label={t("main.help.browser")} onClick={() => void openInBrowser()} testId="help-browser" /> : null}
      </CornerTabHeader>
      <div className="relative min-h-0 flex-1">
        <iframe
          ref={frame}
          src={source}
          title={t("main.help.frameTitle")}
          data-testid="help-frame"
          onLoad={onLoad}
          className={cx("absolute inset-0 h-full w-full border-0 bg-bg", missing !== null && "invisible")}
        />
        {missing !== null ? (
          <div className="absolute inset-0 overflow-auto p-3" data-testid="help-missing">
            <ErrorNotice reportable="small" headline={t("main.help.missingTitle")} code={MISSING_CODE} details={[{ kind: "text", text: t("main.help.missingText", { address: missing }) }]} defaultOpen />
          </div>
        ) : null}
        {browserError !== null ? (
          <div className="absolute inset-x-0 top-0 z-[3] p-3" data-testid="help-browser-error">
            <ErrorNotice
              reportable="small"
              headline={t("main.help.browserFailed", { message: browserError })}
              code={BROWSER_CODE}
              close={{ label: t("common.closeNotice", { name: t("main.help.title") }), onClick: () => setBrowserError(null), testId: "help-browser-error-close" }}
            />
          </div>
        ) : null}
      </div>
    </aside>
  );
}

/** Whether `el` is inside the manual panel (its header, its divider). */
function panelHas(el: Element | null): boolean {
  return Boolean(el?.closest('[data-testid="help-panel"]'));
}

function HeaderButton({ glyph, label, onClick, testId, pressed }: { glyph: "list" | "externalLink"; label: string; onClick: () => void; testId: string; pressed?: boolean }) {
  return (
    <Tip label={label} align="end" fixed>
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        data-testid={testId}
        onClick={onClick}
        className={cx(
          "inline-grid h-12 w-10 cursor-pointer place-items-center text-[18px] hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-primary",
          pressed ? "text-primary" : "text-muted",
        )}
      >
        <Glyph name={glyph} />
      </button>
    </Tip>
  );
}
