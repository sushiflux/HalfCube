// The help card at a tool of the toolbar. Pointing at a tool (or going to it with the keyboard) for a moment shows a card under the toolbar row: the tool's name, its key,
// one or two sentences and the link "Mehr im Handbuch"; a little later one short clip of the tool unfolds under that, if there is a clip file for it. The card is drawn over the view,
// never inside the toolbar: it takes no room, grows only downward and nothing else moves. Esc closes it; with reduced motion the clip does not play by itself.
// A tool that stands only in the menu under a group's name (and the button "3D drucken") has the same card: for an entry of a menu it stands beside the whole menu at the entry's height
// (card-place.ts), never over the entry itself. An Esc typed inside a menu closes the card and goes on to the menu, so the menu closes with one press.
//
// The timing is card-timing.ts, the tools that have a card and their words are tool-help.ts. The card replaces the small tooltip of those tools while the cards are on (the
// setting "Hilfe-Karten an Werkzeugen"); a tool that cannot be used keeps its tooltip, which says why.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FocusEvent, type PointerEvent, type ReactNode } from "react";
import { useI18n } from "../i18n/runtime.ts";
import type { Language } from "../i18n/types.ts";
import { lockedReason } from "../platform-limits.ts";
import { useSettings } from "../prefs/settings-runtime.ts";
import { cx } from "../ui/cx.ts";
import { KeyCap } from "../ui/KeyCap.tsx";
import { Glyph } from "../ui/Glyph.tsx";
import { placeBelowRow, placeBesideMenu, type CardPlace } from "./card-place.ts";
import { CardController, NAME_DELAY_MS, type CardView } from "./card-timing.ts";
import { manualAnchor } from "./manual-anchors.ts";
import { clipAddress, clipIndexAddress } from "./manual-address.ts";
import { clipFileOf, hasToolHelp, toolHelpKey, toolHelpKeyOf, toolHelpTopic, type HelpTab } from "./tool-help.ts";

/** What a tool tells the card controller about itself when the pointer arrives. */
interface Target {
  tab: HelpTab;
  id: string;
  /** The tool's name in the toolbar. */
  name: string;
  /** The key that starts the tool, as the interface shows it; absent: no key. */
  key: string | undefined;
  el: HTMLElement;
  /** The menu the tool stands in, or null for a tool of the toolbar row. */
  menu: Element | null;
}

/** `named`: the card's title is the only visible name of the control in some windows, so the card comes as fast as a tooltip. */
export interface ToolHelpOptions {
  named?: boolean;
}

/** What a tool button needs from the help: the handlers to put on the button, and whether the card replaces its tooltip. */
export interface ToolHelpBinding {
  /** The card replaces the small tooltip of this tool (the cards are on and the tool has one). */
  replacesTip: boolean;
  handlers: {
    onPointerEnter: (event: PointerEvent<HTMLElement>) => void;
    onPointerLeave: () => void;
    onPointerDown: () => void;
    onClick: () => void;
    onFocus: (event: FocusEvent<HTMLElement>) => void;
    onBlur: () => void;
  };
  /** Id of the card while it is shown for this tool, for aria-describedby. */
  describedBy: string | undefined;
}

interface ToolHelpApi {
  cardsOn: boolean;
  bind: (tab: HelpTab, id: string, name: string, key: string | undefined, options?: ToolHelpOptions) => ToolHelpBinding;
}

const ToolHelpContext = createContext<ToolHelpApi | null>(null);
/** Lets the control of a tool say it is going away (its menu closed), so the card of it goes with it. The function never changes while the host lives. */
const ReleaseContext = createContext<((key: string) => void) | null>(null);

/** The binding of a tool, or null where no help is provided (a tool in a menu, a test without the host) or the tool has no card. */
export function useToolHelp(tab: HelpTab, id: string, name: string, key: string | undefined, named = false): ToolHelpBinding | null {
  const api = useContext(ToolHelpContext);
  return useMemo(() => (api && hasToolHelp(tab, id) ? api.bind(tab, id, name, key, { named }) : null), [api, tab, id, name, key, named]);
}

/** The binding of a tool that stands in a menu: as useToolHelp, and when the entry goes away (the menu closes) its card goes at once. */
export function useMenuToolHelp(tab: HelpTab, id: string, name: string, key: string | undefined): ToolHelpBinding | null {
  const binding = useToolHelp(tab, id, name, key);
  const release = useContext(ReleaseContext);
  useEffect(() => {
    const k = toolHelpKeyOf(tab, id);
    return () => release?.(k);
  }, [release, tab, id]);
  return binding;
}

// ---- the clip files -------------------------------------------------------------------------------------------------------------

const clipLists = new Map<Language, Promise<ReadonlySet<string>>>();

/** The clip files the manual of the language has (the list is asked for once per language; no list or no manual: no clips). */
function clipsOf(language: Language): Promise<ReadonlySet<string>> {
  let known = clipLists.get(language);
  if (!known) {
    if (lockedReason("help", "manual") !== undefined) return Promise.resolve(new Set<string>());
    known = fetch(clipIndexAddress(language))
      .then((r) => (r.ok ? (r.json() as Promise<unknown>) : []))
      .then((list) => new Set(Array.isArray(list) ? list.filter((name): name is string => typeof name === "string") : []))
      .catch(() => new Set<string>());
    clipLists.set(language, known);
  }
  return known;
}

/** The keys that move the keyboard focus: a focus that follows one of them within FOCUS_KEY_WINDOW_MS shows a card. */
const FOCUS_KEYS: ReadonlySet<string> = new Set(["Tab", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"]);
const FOCUS_KEY_WINDOW_MS = 400;
/** Keys that say nothing about what the reader does: modifiers alone, and F1, which opens the manual at the card's tool. */
const QUIET_KEYS: ReadonlySet<string> = new Set(["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock", "F1"]);

const reducedMotion = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---- the host -------------------------------------------------------------------------------------------------------------------

export interface ToolHelpHandle {
  /** F1 while a card is shown opens the manual at that tool's section; returns whether it did. */
  openShown: () => boolean;
}

export function ToolHelpHost({ children, onOpenManual, onHandle }: { children: ReactNode; onOpenManual: (anchor: string) => void; onHandle?: (handle: ToolHelpHandle | null) => void }) {
  const { language } = useI18n();
  const settings = useSettings();
  const cardsOn = settings.helpCards === "on";
  const clipsOn = cardsOn && settings.helpClips === "on";
  const [shown, setShown] = useState<{ view: CardView<Target>; place: CardPlace } | null>(null);
  const view = shown?.view ?? null;
  const [clips, setClips] = useState<Readonly<Record<string, boolean>>>({});
  /** When the focus was last moved by a key (Date.now()). */
  const navigatedAt = useRef(0);
  const [controller] = useState(
    () =>
      new CardController<Target>({
        // The place is measured when the card comes (and kept while it unfolds its clip), here and not while drawing.
        onChange: (next) => setShown((prev) => (next === null ? null : { view: next, place: prev && prev.view.key === next.key ? prev.place : placeOf(next.target.el) })),
      }),
  );
  // What the controller asks the window (settings, language, which clip files exist) is kept current after every change.
  useEffect(() => {
    controller.configure({
      enabled: () => cardsOn,
      // The entries of one menu: the shown card stays a moment when the pointer crosses the next entry on its way to the card's link.
      hold: (shown, next) => (shown as Target).menu !== null && (shown as Target).menu === (next as Target).menu,
      clipReady: (key) => clipsOn && clips[`${language}/${key}`] === true,
      onArrive: (key) => {
        const [tab, id] = key.split(":") as [HelpTab, string];
        if (!clipsOn) return;
        void clipsOf(language).then((files) => {
          if (files.has(clipFileOf(tab, id))) setClips((c) => (c[`${language}/${key}`] === true ? c : { ...c, [`${language}/${key}`]: true }));
        });
      },
    });
  }, [controller, cardsOn, clipsOn, language, clips]);
  useEffect(() => () => controller.dispose(), [controller]);
  // The settings or the language change under an open card: it goes.
  useEffect(() => {
    controller.close();
  }, [cardsOn, clipsOn, language, controller]);

  // The keys. Esc closes a card and is taken only while the pointer or the focus is on the tool or the card; a card that is just waiting to go never takes the Esc of an open
  // command or dialog. Any other typed key (F1 apart: it opens the manual at the card's tool) and every click elsewhere dismiss the card, so a command that is running never
  // needs a second key because of it. A key that moves the focus (Tab, arrows) is remembered: only a focus that came by such a key shows a card, never a focus that a
  // dialog gives back by itself.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // Typed inside a menu: the card goes, the key is left to the menu, which closes with this one press.
        if (event.target instanceof Element && event.target.closest('[role="menu"]')) {
          controller.close();
          return;
        }
        if (!event.defaultPrevented && controller.escape()) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (FOCUS_KEYS.has(event.key)) navigatedAt.current = Date.now();
      else if (!QUIET_KEYS.has(event.key)) controller.dismiss();
    };
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-testid="tool-help-card"]')) return;
      controller.dismiss();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [controller]);
  // The pointer leaves the window or the window loses the focus: no card stays behind.
  useEffect(() => {
    const close = () => controller.close();
    window.addEventListener("blur", close);
    document.addEventListener("pointerleave", close);
    return () => {
      window.removeEventListener("blur", close);
      document.removeEventListener("pointerleave", close);
    };
  }, [controller]);

  const openManualRef = useRef(onOpenManual);
  useEffect(() => {
    openManualRef.current = onOpenManual;
  });
  const openFor = useCallback(
    (target: Target) => {
      const topic = toolHelpTopic(target.tab, target.id);
      controller.close();
      if (topic !== null) openManualRef.current(manualAnchor(topic));
    },
    [controller],
  );
  useEffect(() => {
    onHandle?.({
      openShown: () => {
        const shown = controller.shown;
        if (!shown) return false;
        openFor(shown.target);
        return true;
      },
    });
    return () => onHandle?.(null);
  }, [onHandle, controller, openFor]);

  const release = useCallback((key: string) => controller.release(key), [controller]);
  const cardId = "tool-help-card";
  const api = useMemo<ToolHelpApi>(
    () => ({
      cardsOn,
      bind: (tab, id, name, key, options) => {
        const delay = options?.named === true ? NAME_DELAY_MS : undefined;
        const k = toolHelpKeyOf(tab, id);
        const target = (el: HTMLElement): Target => ({ tab, id, name, key, el, menu: el.closest('[role="menu"]') });
        return {
          replacesTip: cardsOn,
          describedBy: view?.key === k ? cardId : undefined,
          handlers: {
            onPointerEnter: (event) => {
              if (event.pointerType === "touch") return;
              controller.enter(k, target(event.currentTarget), delay);
            },
            onPointerLeave: () => controller.leave(k),
            onPointerDown: () => controller.press(k),
            onClick: () => controller.press(k),
            onFocus: (event) => {
              // Only a focus the reader moved there by the keyboard: a button that was clicked keeps the focus, and a dialog that gives the focus back must not show the card.
              if (event.currentTarget.matches(":focus-visible") && Date.now() - navigatedAt.current < FOCUS_KEY_WINDOW_MS) controller.enter(k, target(event.currentTarget), delay);
            },
            onBlur: () => controller.leave(k),
          },
        };
      },
    }),
    [cardsOn, controller, view?.key],
  );

  const shownClip = view && clips[`${language}/${view.key}`] === true && clipsOn ? clipAddress(language, clipFileOf(view.target.tab, view.target.id)) : null;
  return (
    <ToolHelpContext.Provider value={api}>
      <ReleaseContext.Provider value={release}>
        {children}
        {view ? <ToolHelpCard view={view} place={shown!.place} clip={shownClip} language={language} id={cardId} onMore={() => openFor(view.target)} onEnter={() => controller.cardEnter()} onLeave={() => controller.cardLeave()} /> : null}
      </ReleaseContext.Provider>
    </ToolHelpContext.Provider>
  );
}

// ---- the card -------------------------------------------------------------------------------------------------------------------

/** Where the card of a tool stands: beside (else above, below or, in the smallest window, over the least of) the menu for an entry of a menu, otherwise under the toolbar row (card-place.ts). */
function placeOf(tool: HTMLElement): CardPlace {
  const r = tool.getBoundingClientRect();
  const menu = tool.closest<HTMLElement>('[role="menu"]');
  if (menu) {
    const entries = Array.from(menu.querySelectorAll<HTMLElement>('[role^="menuitem"]'), (el) => el.getBoundingClientRect());
    return placeBesideMenu(r, menu.getBoundingClientRect(), { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight }, entries);
  }
  const row = tool.closest<HTMLElement>('[data-testid="tool-row"]') ?? tool;
  return placeBelowRow(r, row.getBoundingClientRect(), { width: document.documentElement.clientWidth });
}

function ToolHelpCard({ view, place, clip, language, id, onMore, onEnter, onLeave }: { view: CardView<Target>; place: CardPlace; clip: string | null; language: Language; id: string; onMore: () => void; onEnter: () => void; onLeave: () => void }) {
  const { t } = useI18n();
  const { target, phase } = view;
  const card = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const still = reducedMotion();
  const [playing, setPlaying] = useState(false);

  // The clip plays once the card has grown it (never by itself with reduced motion: the reader starts it).
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (phase === "clip" && !still) void el.play().catch(() => undefined);
    else if (phase !== "clip") {
      el.pause();
      el.currentTime = 0;
    }
  }, [phase, still, clip]);

  const keyHint = target.key;
  const clipOpen = phase === "clip" && clip !== null;
  return (
    <div
      ref={card}
      id={id}
      role="group"
      aria-label={t("main.help.cardLabel", { name: target.name })}
      data-testid="tool-help-card"
      data-phase={phase}
      data-tool={view.key}
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
      data-side={place.side}
      // At a menu entry the card lies just above the menus (FloatingMenu, z 110), so it is never hidden behind the menu it explains; below a toolbar button it
      // stays under the menus and dialogs.
      className={cx("fixed w-[280px] rounded-card border border-line-strong bg-surface px-3.5 pt-3 pb-2.5 text-fg shadow-[0_6px_20px_rgb(8_20_32/0.18)]", "motion-safe:animate-[hc-fade-in_0.14s_ease-out_both]", place.side === "below" ? "z-[55]" : "z-[111]")}
      style={{ left: place.left, top: place.top, ["--help-arrow" as string]: place.arrow === null ? undefined : `${place.arrow}px` }}
    >
      {/* The little arrow sits on the edge that faces the tool and points at it. */}
      {place.side === "below" ? (
        <span aria-hidden="true" className="absolute -top-[6px] size-[9px] rotate-45 border-t border-l border-line-strong bg-surface" style={{ left: "calc(var(--help-arrow) - 5px)" }} />
      ) : place.side === "free" ? null : place.side === "right" ? (
        <span aria-hidden="true" className="absolute -left-[6px] size-[9px] rotate-45 border-b border-l border-line-strong bg-surface" style={{ top: "calc(var(--help-arrow) - 5px)" }} />
      ) : (
        <span aria-hidden="true" className="absolute -right-[6px] size-[9px] rotate-45 border-t border-r border-line-strong bg-surface" style={{ top: "calc(var(--help-arrow) - 5px)" }} />
      )}
      <div className="flex items-center justify-between gap-2.5">
        <b className="text-[14.5px] font-semibold">{target.name}</b>
        {keyHint ? <KeyCap data-testid="tool-help-key">{keyHint}</KeyCap> : null}
      </div>
      <p className="mt-1 text-[13px] leading-[1.45]" data-testid="tool-help-text">
        {t(toolHelpKey(target.tab, target.id))}
      </p>
      <button
        type="button"
        data-testid="tool-help-more"
        onClick={onMore}
        className="mt-2.5 inline-flex min-h-7 cursor-pointer items-center gap-1.5 py-0.5 text-[12.5px] font-semibold text-primary hover:underline hover:underline-offset-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <span className="text-[15px]">
          <Glyph name="book" />
        </span>
        {t("main.help.more")}
        <KeyCap>F1</KeyCap>
      </button>
      {clip !== null ? (
        <div
          data-testid="tool-help-clip-area"
          data-open={clipOpen ? "" : undefined}
          aria-hidden={clipOpen ? undefined : true}
          inert={!clipOpen}
          className={cx("grid motion-safe:transition-[grid-template-rows] motion-safe:duration-300 motion-safe:ease-out", clipOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="pt-2.5 pb-0.5">
              <div className="relative aspect-video overflow-hidden rounded-ctl border border-line bg-bg">
                <video
                  ref={video}
                  src={clip}
                  muted
                  loop
                  playsInline
                  preload="auto"
                  aria-label={t("main.help.clipLabel", { name: target.name })}
                  data-testid="tool-help-clip"
                  data-language={language}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  className="size-full object-cover"
                />
                {still && clipOpen ? (
                  <button
                    type="button"
                    data-testid="tool-help-play"
                    onClick={() => {
                      const el = video.current;
                      if (!el) return;
                      if (el.paused) void el.play().catch(() => undefined);
                      else el.pause();
                    }}
                    className="absolute right-1.5 bottom-1.5 cursor-pointer rounded-ctl border border-line-strong bg-surface px-2.5 py-1 text-[12px] font-semibold text-fg hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    {playing ? t("main.help.pauseClip") : t("main.help.playClip")}
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
