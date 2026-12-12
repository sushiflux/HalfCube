// The state of the command search, outside React: whether the list is open and where (at a point, from the key S or the ring menu; or at the search
// field of the title bar), the typed text and the entry chosen in the list. The key handling and the list live in CommandSearch.tsx, the field in the
// title bar in CommandSearchField.tsx; both read this store, so the main window itself does not render again for every typed letter.
import { useSyncExternalStore } from "react";
import type { Point } from "./search-model.ts";

/** The id of the list (there is one list at a time): the field of the title bar points at it. */
export const SEARCH_LIST_ID = "command-search-list";

/** Where the list is open: at a point of the window, or under the search field of the title bar. */
export type SearchWhere = { kind: "pointer"; at: Point } | { kind: "field" };

export interface SearchState {
  /** Null: the search is closed. */
  where: SearchWhere | null;
  query: string;
  /** The place of the chosen entry in the list as shown (the first one when a text is typed); -1: none. */
  selected: number;
}

const CLOSED: SearchState = { where: null, query: "", selected: -1 };

export interface SearchStore {
  getState: () => SearchState;
  subscribe: (listener: () => void) => () => void;
  /** Opens the list at a point (the key S, the ring menu). `focusBack` is the element that had the focus, which gets it back when the list closes. */
  openAt: (at: Point, focusBack: HTMLElement | null) => void;
  /** Opens the list under the field of the title bar (a click or the focus on the field). */
  openAtField: (focusBack: HTMLElement | null) => void;
  setQuery: (query: string) => void;
  select: (index: number) => void;
  /** Closes the list and clears the text. Returns the element that gets the focus back (null: none). */
  close: () => HTMLElement | null;
  /** The element that had the focus when the list opened. */
  focusBack: () => HTMLElement | null;
}

export function createSearchStore(): SearchStore {
  let state: SearchState = CLOSED;
  let back: HTMLElement | null = null;
  const listeners = new Set<() => void>();
  const set = (next: SearchState) => {
    if (next === state) return;
    state = next;
    for (const listener of [...listeners]) listener();
  };
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    openAt(at, focusBack) {
      back = focusBack;
      set({ where: { kind: "pointer", at }, query: "", selected: 0 });
    },
    openAtField(focusBack) {
      // The list is open under the field already: the focus came from the list's own parts, not from the page.
      if (state.where?.kind === "field") return;
      back = focusBack;
      set({ where: { kind: "field" }, query: "", selected: 0 });
    },
    setQuery(query) {
      if (state.where === null || query === state.query) return;
      set({ ...state, query, selected: 0 });
    },
    select(index) {
      if (state.where === null || index === state.selected) return;
      set({ ...state, selected: index });
    },
    close() {
      const element = back;
      back = null;
      set(CLOSED);
      return element;
    },
    focusBack: () => back,
  };
}

export function useSearchState(store: SearchStore): SearchState {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
