// The store of the user's line styles (settings page "Darstellung → Linien", Konzept 2.6.1, E140): what was changed per colour theme and mode, read
// from the settings file at the start and written back after a change. A change applies at once (every listener hears it, the 3D view redraws);
// the write to the file waits until the change has rested for a moment, so dragging a colour slider does not write on every step, and `flush`
// writes at once (the end of a gesture, closing the dialog).
import type { Preferences } from "./preferences.ts";
import {
  LINE_MODES,
  LINE_THEME_KEYS,
  formatLineOverrides,
  lineStylesKey,
  parseLineOverrides,
  type LineMode,
  type LineOverride,
  type LineOverrides,
  type LineStyleId,
  type LineThemeKey,
} from "./line-styles-schema.ts";

/** The overrides of every theme and mode that has any, by "theme.mode". A new object after every change (React compares by identity). */
export type LineStylesState = Readonly<Record<string, LineOverrides>>;

export interface LineStylesStore {
  getState(): LineStylesState;
  /** The overrides of one theme and mode (an empty object when nothing is changed there). */
  get(theme: LineThemeKey, mode: LineMode): LineOverrides;
  subscribe(listener: () => void): () => void;
  /**
   * Replaces what is changed on one line type (undefined: nothing, the theme's values apply again). The caller passes the override as it should
   * be stored, already without the fields that equal the theme's values (theme/line-styles.ts, normaliseOverride).
   */
  setLine(theme: LineThemeKey, mode: LineMode, id: LineStyleId, override: LineOverride | undefined): void;
  /** Every line type of the theme and mode back to the theme's values. The other themes and the other mode keep theirs. */
  resetAll(theme: LineThemeKey, mode: LineMode): void;
  /** Writes what is waiting at once. */
  flush(): void;
}

/** How long a change rests before it is written to the settings file. */
export const LINE_STYLES_WRITE_DELAY_MS = 250;

const slot = (theme: LineThemeKey, mode: LineMode): string => `${theme}.${mode}`;
const EMPTY: LineOverrides = Object.freeze({});

export interface LineStylesStoreDeps {
  preferences: Pick<Preferences, "get" | "set" | "remove">;
  /** setTimeout and clearTimeout; replaced in the tests. */
  timers?: { set(run: () => void, ms: number): unknown; clear(handle: unknown): void };
}

export function createLineStylesStore({ preferences, timers }: LineStylesStoreDeps): LineStylesStore {
  const clock = timers ?? { set: (run: () => void, ms: number) => setTimeout(run, ms), clear: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>) };
  let state: Record<string, LineOverrides> = {};
  for (const theme of LINE_THEME_KEYS) {
    for (const mode of LINE_MODES) {
      const parsed = parseLineOverrides(preferences.get(lineStylesKey(theme, mode)));
      if (parsed) state[slot(theme, mode)] = parsed;
    }
  }
  const listeners = new Set<() => void>();
  const waiting = new Set<string>();
  let timer: unknown = null;

  const write = () => {
    if (timer !== null) clock.clear(timer);
    timer = null;
    for (const key of [...waiting]) {
      waiting.delete(key);
      const [theme, mode] = key.split(".") as [LineThemeKey, LineMode];
      const text = formatLineOverrides(state[key] ?? EMPTY);
      if (text === null) preferences.remove(lineStylesKey(theme, mode));
      else preferences.set(lineStylesKey(theme, mode), text);
    }
  };

  const commit = (key: string, next: LineOverrides) => {
    const copy = { ...state };
    if (Object.keys(next).length === 0) delete copy[key];
    else copy[key] = next;
    state = copy;
    waiting.add(key);
    if (timer !== null) clock.clear(timer);
    timer = clock.set(write, LINE_STYLES_WRITE_DELAY_MS);
    for (const listener of [...listeners]) listener();
  };

  return {
    getState: () => state,
    get: (theme, mode) => state[slot(theme, mode)] ?? EMPTY,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setLine(theme, mode, id, override) {
      const key = slot(theme, mode);
      const current = state[key] ?? EMPTY;
      const same = JSON.stringify(current[id] ?? null) === JSON.stringify(override ?? null);
      if (same) return;
      const next: LineOverrides = { ...current };
      if (override === undefined) delete next[id];
      else next[id] = { ...override };
      commit(key, next);
    },
    resetAll(theme, mode) {
      const key = slot(theme, mode);
      if (state[key] === undefined) return;
      commit(key, {});
      write();
    },
    flush: write,
  };
}
