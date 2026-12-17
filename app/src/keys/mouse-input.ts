// The running window's side of the mouse bindings: the bindings that apply now, which keys are held, and what a press means. The 3D view, the open
// sketch, the ring menu and the axis navigator all ask here, so a combination works (or does not) everywhere alike. mouse-runtime.ts puts the
// user's settings in; without it (a page of its own, a test) the defaults apply.
//
// Keys are watched on the window in the capture phase and never stopped. A key counts as held from its keydown to its keyup, and no longer than the
// window has the focus. AltGr is told by its place (the right Alt key): Windows reports it as Ctrl + Alt, which must count neither as Ctrl nor as Alt.
// A key that types a character does not count while it is typed into a field.
import { readChord } from "./chord.ts";
import { classifyMousePress, DEFAULT_MOUSE_BINDINGS, mouseButtonOf, stepsHeld, typesCharacter, type Held, type MouseBindings, type MousePress } from "./mouse-binding.ts";
import { isRecordingKeys } from "./key-recording.ts";

/** How far the pointer may move and still be a click; a deferred press navigates beyond it. */
export const CLICK_SLOP_PX = 4;
/** How long after a drag with the right button the browser's menu event that follows the release is swallowed. */
const SWALLOW_MENU_MS = 300;

/** The part of a DOM event the tracker reads. */
export interface HeldEvent {
  type: string;
  key?: string;
  code?: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  getModifierState?: (key: string) => boolean;
}

/** Which keys are held, from the events the window sees. Pure apart from its own state (tested in Node). */
export class HeldKeys {
  private readonly codes = new Map<string, string>();
  private mods = { shift: false, ctrl: false, alt: false };
  private readonly alts = { left: false, right: false, ctrlRight: false };

  /** `typing`: the key goes into a field. */
  handle(e: HeldEvent, typing = false): void {
    const down = e.type === "keydown";
    if (down || e.type === "keyup") {
      const code = e.code ?? "";
      if (code === "AltRight") this.alts.right = down;
      else if (code === "AltLeft") this.alts.left = down;
      else if (code === "ControlRight") this.alts.ctrlRight = down;
      else if (!down) this.codes.delete(code);
      else {
        const read = readChord({ key: e.key ?? "", code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false });
        if (read.kind === "chord" && !(typing && typesCharacter(read.parts.key))) this.codes.set(code, read.parts.key);
      }
    }
    const graph = e.getModifierState?.("AltGraph") ?? false;
    // A release that never came (Alt+Tab, a system dialog): no Alt is reported any more.
    if (!e.altKey && !graph && !(down && (e.code === "AltRight" || e.code === "AltLeft"))) this.alts.left = this.alts.right = false;
    if (graph) this.alts.right = true;
    this.mods = { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey };
  }

  /** The window lost the focus. */
  clear(): void {
    this.codes.clear();
    this.mods = { shift: false, ctrl: false, alt: false };
    this.alts.left = this.alts.right = this.alts.ctrlRight = false;
  }

  get held(): Held {
    const altGr = this.alts.right;
    return {
      shift: this.mods.shift,
      ctrl: altGr ? this.alts.ctrlRight : this.mods.ctrl,
      alt: altGr ? this.alts.left : this.mods.alt,
      altGr,
      keys: new Set(this.codes.values()),
    };
  }
}

const tracker = new HeldKeys();
let bindings: MouseBindings = DEFAULT_MOUSE_BINDINGS;
const listeners = new Set<() => void>();
let swallowMenuUntil = 0;

export const getMouseBindings = (): MouseBindings => bindings;

export function setMouseBindings(next: MouseBindings): void {
  if (next === bindings) return;
  bindings = next;
  for (const listener of [...listeners]) listener();
}

export function subscribeMouseBindings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** What is held now. */
export const heldNow = (): Held => tracker.held;

/** What a press of a mouse button does: orbit, pan, the ring menu, or null (select, draw, nothing). */
export function mousePressOf(e: HeldEvent & { button: number; pointerType?: string }): MousePress | null {
  tracker.handle(e);
  return classifyMousePress(bindings, mouseButtonOf(e.button), tracker.held);
}

/** The key that orbits in steps is held now. */
export const stepsHeldNow = (): boolean => stepsHeld(bindings, tracker.held);

/** A drag with the right button ended: the menu event the browser sends after it opens nothing and cancels nothing. */
export function swallowNextMenu(withinMs = SWALLOW_MENU_MS): void {
  swallowMenuUntil = performance.now() + withinMs;
}

const TEXT_PLACE = "input:not([type='checkbox']):not([type='radio']),textarea,select,[contenteditable='true']";
const typedIntoField = (target: EventTarget | null): boolean => target instanceof Element && target.closest(TEXT_PLACE) !== null;

/** Adds the listeners to the window; main.tsx calls it before every other key handler, so a key that is recorded is seen here too. */
export function installMouseInput(win: Window): () => void {
  const abort = new AbortController();
  const passive = { capture: true, passive: true, signal: abort.signal } as const;
  const watch = (e: Event) => tracker.handle(e as unknown as HeldEvent, !isRecordingKeys() && typedIntoField(e.target));
  for (const type of ["keydown", "keyup", "pointerdown", "pointermove", "pointerup", "wheel"]) win.addEventListener(type, watch, passive);
  win.addEventListener("blur", () => tracker.clear(), { signal: abort.signal });
  win.document.addEventListener("visibilitychange", () => { if (win.document.visibilityState === "hidden") tracker.clear(); }, { signal: abort.signal });
  win.addEventListener(
    "contextmenu",
    (e) => {
      if (performance.now() >= swallowMenuUntil) return;
      swallowMenuUntil = 0;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    { capture: true, signal: abort.signal },
  );
  return () => abort.abort();
}

/** The side buttons of the mouse never go through the history of the page itself. */
export function installNoBrowserHistory(win: Window): () => void {
  const stop = (e: MouseEvent) => { if (e.button === 3 || e.button === 4) e.preventDefault(); };
  for (const type of ["mousedown", "mouseup", "auxclick"] as const) win.addEventListener(type, stop, true);
  return () => { for (const type of ["mousedown", "mouseup", "auxclick"] as const) win.removeEventListener(type, stop, true); };
}
