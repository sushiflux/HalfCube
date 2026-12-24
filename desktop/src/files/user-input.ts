// What the user did last in a window, as the main process sees it itself: a mouse button, a key or a finger that reached the window ("input-event" of Electron), or a file
// chosen in a dialog of the system. The page cannot make such an event: click() and dispatchEvent() of a script stay in the page.
//
// It answers one question: whether a request of the page that is only allowed after a click can come from one. It cannot tell what was clicked. A page that was taken over
// can wait for the next click of the user, so this only limits how often it can act; how far it gets is limited in source-files.ts.

/** How long an input counts as "just now". A click may first wait for a look the program makes by itself, or for a page that is busy. */
export const JUST_NOW_MS = 10_000;
/** How long the user counts as being there after an input. */
export const PRESENT_MS = 10 * 60 * 1000;

const STARTS: ReadonlySet<string> = new Set(["mouseDown", "rawKeyDown", "keyDown", "touchStart"]);
/** The end of the same input: a button acts when it is let go. No input of its own. */
const ENDS: ReadonlySet<string> = new Set(["mouseUp", "keyUp", "touchEnd", "gestureTap"]);

export interface LastInput {
  /** Another one for every input, so something can be allowed once per input. */
  number: number;
  /** Milliseconds since. */
  age: number;
}

export class UserInput {
  private readonly now: () => number;
  private readonly windows = new Map<number, { number: number; at: number }>();
  private count = 0;

  /** `now`: a clock that only goes forward, in milliseconds. */
  constructor(now: () => number) {
    this.now = now;
  }

  /** An "input-event" of the window. Moving the mouse, the wheel and a key that is held down are none. */
  event(ownerId: number, event: { type: string; modifiers?: readonly string[] }): void {
    if (STARTS.has(event.type)) {
      if (event.modifiers?.includes("isautorepeat") !== true) this.acted(ownerId);
    } else if (ENDS.has(event.type)) {
      const last = this.windows.get(ownerId);
      if (last) last.at = this.now();
    }
  }

  /** The user chose a file in a dialog of the system. */
  acted(ownerId: number): void {
    this.windows.set(ownerId, { number: ++this.count, at: this.now() });
  }

  last(ownerId: number): LastInput | null {
    const last = this.windows.get(ownerId);
    return last ? { number: last.number, age: this.now() - last.at } : null;
  }

  forget(ownerId: number): void {
    this.windows.delete(ownerId);
  }
}
