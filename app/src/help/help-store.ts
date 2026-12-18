// The state of the manual panel beside the 3D view: whether it is open and at which section, which section it shows now, and how wide it is.
// One store for the whole window: the book in the title bar and the key F1 call `press`, a card at a tool calls `openAt`, and the one panel in the main
// window reads it. The open panel and its section live in the address (`?help=s-4-6`), so a reload (F5) keeps it as it was; the width is a stored
// preference (`help.width`). The panel never follows the state of the program by itself: it moves only when someone calls openAt or press.
import { useSyncExternalStore } from "react";
import { HELP_WIDTH_KEY } from "../prefs/setting-keys.ts";
import type { Preferences } from "../prefs/preferences.ts";

/** The width of the panel in CSS pixels: the least, the most, and the one it starts with. The window takes back what the 3D view needs (panelWidthFor). */
export const HELP_WIDTH = { min: 320, max: 720, initial: 400 } as const;
/** What stays for the 3D view and the columns beside the panel at least. */
const VIEW_MIN = 480;

/** The part of a section id that names the section ("s-7-12--rest" is in "s-7-12"): what a "same place" check compares. */
export function sectionOf(anchor: string): string {
  return anchor.split("--")[0] ?? anchor;
}

/** The width the panel gets in a window of `windowWidth` pixels: the stored one, kept between the least and the most, and never so wide that the view is squeezed out. */
export function panelWidthFor(stored: number, windowWidth: number): number {
  const most = Math.max(HELP_WIDTH.min, Math.min(HELP_WIDTH.max, windowWidth - VIEW_MIN));
  return Math.round(Math.min(most, Math.max(HELP_WIDTH.min, stored)));
}

/** A stored width read back: a whole number of pixels between the least and the most, otherwise the default. */
export function readWidth(text: string | undefined): number {
  const n = text !== undefined && /^\d{3,4}$/.test(text) ? Number(text) : Number.NaN;
  return Number.isFinite(n) && n >= HELP_WIDTH.min && n <= HELP_WIDTH.max ? n : HELP_WIDTH.initial;
}

export interface HelpState {
  open: boolean;
  /** The section the panel was asked to show last (an address of the manual's own section ids). */
  anchor: string;
  /** Counts the requests to show `anchor`, so the same section can be asked for again (the reader may have scrolled away). */
  jump: number;
  /** The section the manual shows now, as the panel last reported it (the reader may have moved on by the contents or a link). */
  shown: string;
  /** The stored width, in pixels. */
  width: number;
}

type Listener = () => void;

export interface HelpStore {
  get: () => HelpState;
  subscribe: (listener: Listener) => () => void;
  /** Opens the panel at `anchor` (or, when it is open, moves it there), always scrolling to it. */
  openAt: (anchor: string) => void;
  /**
   * The book and the key F1: closed, it opens at the section of the moment; open and not at that section, it jumps there; open and already there,
   * it closes the panel. Returns what happened.
   */
  press: (contextAnchor: string) => "opened" | "jumped" | "closed";
  close: () => void;
  /** The panel reports the section the manual shows (the reader followed a link or chose from the contents). */
  reportShown: (anchor: string) => void;
  /** The width while it is dragged; `commit` stores it. */
  setWidth: (width: number, options?: { persist?: boolean }) => void;
  commitWidth: () => void;
}

export interface HelpStoreIo {
  preferences: Pick<Preferences, "get" | "set">;
  /** The state of the address when the window opens: the open section, or none. */
  initialAnchor: string | undefined;
  /** Writes the open section (or its absence) into the address. */
  persistAnchor: (anchor: string | null) => void;
}

export function createHelpStore(io: HelpStoreIo): HelpStore {
  let width = readWidth(io.preferences.get(HELP_WIDTH_KEY));
  let storedWidth = width;
  let state: HelpState = { open: io.initialAnchor !== undefined, anchor: io.initialAnchor ?? "", jump: 0, shown: io.initialAnchor ?? "", width };
  const listeners = new Set<Listener>();
  const set = (next: HelpState) => {
    state = next;
    for (const l of [...listeners]) l();
  };
  const remember = () => io.persistAnchor(state.open ? state.shown : null);
  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    openAt(anchor) {
      set({ ...state, open: true, anchor, shown: anchor, jump: state.jump + 1 });
      remember();
    },
    press(contextAnchor) {
      if (!state.open) {
        this.openAt(contextAnchor);
        return "opened";
      }
      if (sectionOf(state.shown) !== sectionOf(contextAnchor)) {
        this.openAt(contextAnchor);
        return "jumped";
      }
      this.close();
      return "closed";
    },
    close() {
      if (!state.open) return;
      set({ ...state, open: false });
      remember();
    },
    reportShown(anchor) {
      if (anchor === state.shown) return;
      set({ ...state, shown: anchor });
      remember();
    },
    setWidth(next, options) {
      width = Math.round(Math.min(HELP_WIDTH.max, Math.max(HELP_WIDTH.min, next)));
      set({ ...state, width });
      if (options?.persist !== false) this.commitWidth();
    },
    commitWidth() {
      if (width === storedWidth) return;
      storedWidth = width;
      io.preferences.set(HELP_WIDTH_KEY, String(width));
    },
  };
}

export function useHelpState(store: HelpStore): HelpState {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
