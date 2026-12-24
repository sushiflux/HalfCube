// The views a pane showed before, for "Vorherige Ansicht" and "Nächste Ansicht": a plain list without pictures and without any clock. A drag, a jump (fit,
// a standard view, a saved view) is one entry each. Turning the wheel several times in one place is one entry: a run ends when something else moves the
// view or when the pointer has moved on.
import { viewsAreEqual, type ViewState } from "./camera.ts";

export const MAX_VIEW_HISTORY = 50;

export class ViewHistory {
  private past: ViewState[] = [];
  private future: ViewState[] = [];
  private run: string | null = null;

  /** The view is about to change: `before` is where it stands now. */
  remember(before: ViewState): void {
    this.run = null;
    this.push(before);
  }

  /** The same for one wheel event; events with the same key in a row are one entry. */
  rememberRun(key: string, before: ViewState): void {
    if (this.run === key) return;
    this.run = key;
    this.push(before);
  }

  private push(view: ViewState): void {
    this.future = [];
    const last = this.past[this.past.length - 1];
    if (last && viewsAreEqual(last, view)) return;
    this.past.push(view);
    if (this.past.length > MAX_VIEW_HISTORY) this.past.shift();
  }

  /** The view before `now`, or null. Entries that equal the present view (a click that turned nothing) are skipped. */
  back(now: ViewState): ViewState | null {
    return this.step(this.past, this.future, now);
  }

  forward(now: ViewState): ViewState | null {
    return this.step(this.future, this.past, now);
  }

  private step(from: ViewState[], to: ViewState[], now: ViewState): ViewState | null {
    this.run = null;
    while (from.length > 0) {
      const view = from.pop()!;
      if (viewsAreEqual(view, now)) continue;
      to.push(now);
      return view;
    }
    return null;
  }

  /** The views in other coordinates (view-frame.ts). */
  convert(turn: (view: ViewState) => ViewState): void {
    this.past = this.past.map(turn);
    this.future = this.future.map(turn);
  }

  /** Another document: its views have nothing to do with the old ones. */
  clear(): void {
    this.past = [];
    this.future = [];
    this.run = null;
  }
}
