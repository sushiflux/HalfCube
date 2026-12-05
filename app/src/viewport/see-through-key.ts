// The key that holds the see-through look (display-style.ts, SEE_THROUGH_LOOK): the right Alt key, as long as it is down. The state is a pure
// function of what the window sees (tested in Node); attachSeeThroughKey wires it to the window's events.
//
// The key is told by its position (event.code === "AltRight"), not by what it types: on a German layout Chromium sends ControlLeft and then
// AltRight with key "AltGraph", on a US layout AltRight has key "Alt". Rules:
// - A text field, a text area, a select or an editable element is no place for it: AltGr types @ € { [ ] \ | ~ there, and the view must
//   never flash while typing. (A dialog owns its keys in the same way, ui/typing-target.ts.)
// - It ends with the key (keyup), and also by itself when the window loses the focus or is hidden, and whenever a later event shows that
//   neither Alt nor AltGraph is down any more: a keyup that never came (an Alt+Tab, a system dialog) must not leave the view see-through.
// - It touches nothing else: no event is stopped or prevented, so left Alt + drag, Alt + wheel and AltGr + 8 or 9 (the brush size) work
//   as before. It is display only: no undo step, no document, no setting.
import { keysBelongToTarget } from "../ui/typing-target.ts";

/** What the state needs to know of one event. */
export type SeeThroughInput =
  | { kind: "keydown" | "keyup"; code: string; altKey: boolean; altGraph: boolean; inField: boolean }
  /** Any other event that carries the modifier state (pointer, wheel). */
  | { kind: "modifiers"; altKey: boolean; altGraph: boolean }
  /** The window lost the focus or was hidden. */
  | { kind: "away" };

export const SEE_THROUGH_CODE = "AltRight";

/** Whether the see-through look holds after this event, given whether it held before. */
export function seeThroughAfter(held: boolean, input: SeeThroughInput): boolean {
  if (input.kind === "away") return false;
  if (input.kind === "keydown" && input.code === SEE_THROUGH_CODE) {
    // Typing AltGr characters in a field never starts it; a key that is down already stays down (a held key repeats its keydown).
    return held || !input.inField;
  }
  if (input.kind === "keyup" && input.code === SEE_THROUGH_CODE) return false;
  // Any other event: when it says no Alt is down, the key was let go without us seeing it.
  if (held && !input.altKey && !input.altGraph) return false;
  return held;
}

/** The part of a DOM event the binder reads (a KeyboardEvent, a MouseEvent, a PointerEvent or a WheelEvent). */
interface ModifierEvent {
  type: string;
  code?: string;
  altKey: boolean;
  target: EventTarget | null;
  getModifierState(key: string): boolean;
}

/** True for a place where keys are typed: a field, a select, an editable element or a dialog (ui/typing-target.ts, plus any contenteditable). */
export function isTypingPlace(target: EventTarget | null): boolean {
  if (keysBelongToTarget(target)) return true;
  return target instanceof HTMLElement && target.isContentEditable;
}

/** The part of the window the binder listens to (a test passes a stand-in). */
export interface WatchedWindow {
  addEventListener(type: string, listener: (event: Event) => void, options?: AddEventListenerOptions | boolean): void;
  removeEventListener(type: string, listener: (event: Event) => void, options?: EventListenerOptions | boolean): void;
  document: {
    visibilityState: string;
    addEventListener(type: string, listener: () => void): void;
    removeEventListener(type: string, listener: () => void): void;
  };
}

/**
 * Watches the window for the key and calls `apply(true)` when the look starts and `apply(false)` when it ends (never twice in a row with the
 * same value). Returns the function that stops watching; it ends a look that is still on.
 */
export function attachSeeThroughKey(apply: (on: boolean) => void, win: WatchedWindow = window, typing: (target: EventTarget | null) => boolean = isTypingPlace): () => void {
  let held = false;
  const set = (next: boolean): void => {
    if (next === held) return;
    held = next;
    apply(held);
  };
  const onEvent = (event: Event): void => {
    const e = event as unknown as ModifierEvent;
    const altGraph = e.getModifierState("AltGraph");
    if (e.type === "keydown" || e.type === "keyup") {
      set(seeThroughAfter(held, { kind: e.type === "keydown" ? "keydown" : "keyup", code: e.code ?? "", altKey: e.altKey, altGraph, inField: typing(e.target) }));
    } else {
      set(seeThroughAfter(held, { kind: "modifiers", altKey: e.altKey, altGraph }));
    }
  };
  const onAway = (): void => set(seeThroughAfter(held, { kind: "away" }));
  const onVisibility = (): void => {
    if (win.document.visibilityState === "hidden") onAway();
  };
  // The capture phase, so nothing that stops an event further in can hide it from us; passive, we never prevent anything.
  const listen = { capture: true, passive: true } as const;
  const events = ["keydown", "keyup", "pointerdown", "pointermove", "pointerup", "wheel"] as const;
  for (const name of events) win.addEventListener(name, onEvent, listen);
  win.addEventListener("blur", onAway);
  win.document.addEventListener("visibilitychange", onVisibility);
  return () => {
    for (const name of events) win.removeEventListener(name, onEvent, listen);
    win.removeEventListener("blur", onAway);
    win.document.removeEventListener("visibilitychange", onVisibility);
    set(false);
  };
}
