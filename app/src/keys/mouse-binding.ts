// Mouse bindings: which mouse button, alone or with one held key, turns the view, moves it or opens the ring menu ("Shift+Middle", "Right",
// "Ctrl+Left", "D+Right"). One model for everything that asks: the 3D view, the open sketch, the ring menu, the axis navigator and the settings page.
// Pure functions without the DOM, tested in Node; held-keys.ts knows what is held, mouse-binding-label.ts says it in words.
//
// Rules:
// - A binding is a button and at most one held key. The plain left button is never one: it selects, draws and drags.
// - A click stays a click: a binding on the left or the right button starts only when the pointer moves (`deferred`), so Ctrl + click still changes the
//   selection and a short right click still opens the context menu or cancels in a sketch.
// - The most specific binding wins: with Shift held, "Shift+Middle" comes before "Middle". Further held keys do not matter (Ctrl makes steps).
// - The ring menu never lies on the left button (it opens while the button is held still).
// - Alt + left drag orbits and Alt + Shift + left drag pans, for a mouse without a middle button, as long as no own binding takes them; with AltGr too, so the
//   view can be turned while the see-through look is held.
import { parseChord } from "./chord.ts";
import { reservedOf, type ReservedKey } from "./keymap-schema.ts";

export const MOUSE_BUTTONS = ["Left", "Middle", "Right", "Back", "Forward"] as const;
export type MouseButton = (typeof MOUSE_BUTTONS)[number];

export const HOLD_MODIFIERS = ["Shift", "Ctrl", "Alt", "AltGr"] as const;
export type HoldModifier = (typeof HOLD_MODIFIERS)[number];

export interface MouseBinding {
  /** A modifier, the key part of a chord ("D", "F8"), or null for the button alone. */
  hold: string | null;
  button: MouseButton;
}

export type MouseAction = "orbit" | "pan" | "ring";
export const MOUSE_ACTIONS: readonly MouseAction[] = ["orbit", "pan", "ring"];
export type MouseBindings = Readonly<Record<MouseAction, MouseBinding>>;

export const DEFAULT_MOUSE_BINDINGS: MouseBindings = {
  orbit: { hold: "Shift", button: "Middle" },
  pan: { hold: null, button: "Middle" },
  ring: { hold: null, button: "Right" },
};

/** The button of a mouse or pointer event (`event.button`), or null for one that has no name here. */
export const mouseButtonOf = (button: number): MouseButton | null => MOUSE_BUTTONS[button] ?? null;

/** The bit of a button in `event.buttons`. */
export const buttonBit = (button: MouseButton): number => ({ Left: 1, Right: 2, Middle: 4, Back: 8, Forward: 16 })[button];

export const isHoldModifier = (hold: string): hold is HoldModifier => (HOLD_MODIFIERS as readonly string[]).includes(hold);

// --- which keys may be held --------------------------------------------------------------------------------------------

const ARROW = /^Arrow/;
const CHARACTER = /^.$/u;

/** Why a key cannot be held for the mouse: it is a fixed key of the program, or the arrows and the dialog keys need it. Null: it can. */
export function holdRefusal(key: string): ReservedKey | "arrows" | null {
  if (isHoldModifier(key)) return null;
  if (ARROW.test(key)) return "arrows";
  return reservedOf(key);
}

/** A key that types a character: held while a text field has the focus it types there, so it does not count then. */
export const typesCharacter = (key: string): boolean => CHARACTER.test(key);

const PLAIN_KEYS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÜ".split(""), "[", "]", "\\", ";", "'", ",", ".", "/", "`", "=", "-", "#", "<", "ß"];
const NAMED_HOLDS = ["F1", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12", "Insert", "Home", "End", "PageUp", "PageDown"];

/** Every key that can be held, in the order of the list on the settings page. */
export const HOLD_KEYS: readonly string[] = [...HOLD_MODIFIERS, ...PLAIN_KEYS, ...NAMED_HOLDS].filter((key) => holdRefusal(key) === null);

// --- the stored form ---------------------------------------------------------------------------------------------------

export const formatMouseBinding = (b: MouseBinding): string => (b.hold === null ? b.button : `${b.hold}+${b.button}`);

export const sameBinding = (a: MouseBinding, b: MouseBinding): boolean => a.hold === b.hold && a.button === b.button;

/** Every binding that can be stored, as its text; the plain left button is none. */
export const MOUSE_BINDING_TEXTS: readonly string[] = [null, ...HOLD_KEYS].flatMap((hold) => MOUSE_BUTTONS.filter((button) => hold !== null || button !== "Left").map((button) => formatMouseBinding({ hold, button })));
const TEXTS = new Set(MOUSE_BINDING_TEXTS);

export function parseMouseBinding(text: string): MouseBinding | null {
  if (!TEXTS.has(text)) return null;
  const at = text.lastIndexOf("+");
  return at < 0 ? { hold: null, button: text as MouseButton } : { hold: text.slice(0, at), button: text.slice(at + 1) as MouseButton };
}

/** The three stored texts as bindings. Texts that are none, or two that are the same (a file changed by hand), give the defaults as a whole. */
export function mouseBindingsOf(texts: Readonly<Record<MouseAction, string>>): MouseBindings {
  const orbit = parseMouseBinding(texts.orbit), pan = parseMouseBinding(texts.pan), ring = parseMouseBinding(texts.ring);
  if (!orbit || !pan || !ring || sameBinding(orbit, pan) || sameBinding(orbit, ring) || sameBinding(pan, ring)) return DEFAULT_MOUSE_BINDINGS;
  return ring.button === "Left" ? DEFAULT_MOUSE_BINDINGS : { orbit, pan, ring };
}

// --- what a press does -------------------------------------------------------------------------------------------------

/** What is held at a moment (held-keys.ts). AltGr is a key of its own here: its Ctrl and Alt are not in `ctrl` and `alt`. */
export interface Held {
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  altGr: boolean;
  /** The other keys that are down, as the key part of a chord. */
  keys: ReadonlySet<string>;
}

export const NOTHING_HELD: Held = { shift: false, ctrl: false, alt: false, altGr: false, keys: new Set() };

export function isHeld(hold: string, held: Held): boolean {
  switch (hold) {
    case "Shift": return held.shift;
    case "Ctrl": return held.ctrl;
    case "Alt": return held.alt;
    case "AltGr": return held.altGr;
    default: return held.keys.has(hold);
  }
}

export interface MousePress {
  action: MouseAction;
  /** The press is still a click until the pointer moves. */
  deferred: boolean;
}

/** Whether a press of this binding has to wait for a move: Alt + left has no meaning as a click, the other left and right presses have one. */
const isDeferred = (b: MouseBinding): boolean => b.button === "Right" || (b.button === "Left" && b.hold !== "Alt");

/** What a press of this button does with what is held, or null: it is no mouse binding (the plain left button, a free button). */
export function classifyMousePress(bindings: MouseBindings, button: MouseButton | null, held: Held): MousePress | null {
  if (button === null) return null;
  const own = (withHold: boolean): MousePress | null => {
    for (const action of MOUSE_ACTIONS) {
      const b = bindings[action];
      if (b.button === button && (b.hold !== null) === withHold && (b.hold === null || isHeld(b.hold, held))) return { action, deferred: isDeferred(b) };
    }
    return null;
  };
  const specific = own(true);
  if (specific) return specific;
  if (button === "Left" && (held.alt || held.altGr)) return { action: held.shift ? "pan" : "orbit", deferred: false };
  return own(false);
}

// --- steps of 15 degrees -----------------------------------------------------------------------------------------------

/** The key that turns in steps: Ctrl, or Shift when Ctrl (or AltGr, which Windows reports as Ctrl + Alt) is already held for orbiting. */
export const stepKeyOf = (bindings: MouseBindings): "Ctrl" | "Shift" => (bindings.orbit.hold === "Ctrl" || bindings.orbit.hold === "AltGr" ? "Shift" : "Ctrl");

export const stepsHeld = (bindings: MouseBindings, held: Held): boolean => isHeld(stepKeyOf(bindings), held);

/** The plain keys that are held for the mouse: they start no command. */
export const heldCommandKeys = (bindings: MouseBindings): readonly string[] => [...new Set(MOUSE_ACTIONS.flatMap((a) => { const hold = bindings[a].hold; return hold !== null && !isHoldModifier(hold) && parseChord(hold) ? [hold] : []; }))];

// --- conflicts ---------------------------------------------------------------------------------------------------------

/** What already lies on a binding that only gets in the way and can be accepted. */
export type MouseOverlap =
  /** Ctrl or Shift + left drag takes out of or adds to the selection, and switches the snapping or adds in a sketch. A click keeps its meaning. */
  | { kind: "select"; hold: "Ctrl" | "Shift" }
  /** AltGr shows the see-through look while it is held, also while orbiting. */
  | { kind: "seeThrough" }
  /** The side buttons go through the last views. */
  | { kind: "history"; button: "Back" | "Forward" }
  /** Alt + left drag orbits by itself, for a mouse without a middle button. */
  | { kind: "altOrbit" }
  /** The key starts a command; held for the mouse it does not any more. */
  | { kind: "command"; key: string; commands: readonly string[] };

export type MouseAttempt =
  /** The plain left button. */
  | { kind: "left" }
  /** The ring menu opens by holding the button still, which a left press in the view cannot give it. */
  | { kind: "ringLeft" }
  | { kind: "reserved"; reason: ReservedKey | "arrows" }
  | { kind: "same" }
  /** Another mouse action has exactly this binding: swap or cancel. */
  | { kind: "taken"; by: MouseAction }
  /** Something else lies there: accept or cancel. */
  | { kind: "overlap"; with: MouseOverlap }
  | { kind: "free" };

/** What giving this binding to the action would mean. `commandsOf` names the commands a plain key starts now. */
export function checkMouseBinding(bindings: MouseBindings, action: MouseAction, wanted: MouseBinding, commandsOf: (key: string) => readonly string[]): MouseAttempt {
  if (wanted.hold === null && wanted.button === "Left") return { kind: "left" };
  if (action === "ring" && wanted.button === "Left") return { kind: "ringLeft" };
  if (wanted.hold !== null) {
    const reason = holdRefusal(wanted.hold);
    if (reason !== null) return { kind: "reserved", reason };
  }
  if (sameBinding(bindings[action], wanted)) return { kind: "same" };
  const by = MOUSE_ACTIONS.find((other) => other !== action && sameBinding(bindings[other], wanted));
  if (by) return { kind: "taken", by };
  if (wanted.hold === "AltGr") return { kind: "overlap", with: { kind: "seeThrough" } };
  if (action === "pan" && wanted.button === "Left" && wanted.hold === "Alt") return { kind: "overlap", with: { kind: "altOrbit" } };
  if (wanted.button === "Left" && (wanted.hold === "Ctrl" || wanted.hold === "Shift")) return { kind: "overlap", with: { kind: "select", hold: wanted.hold } };
  if (wanted.hold === null && (wanted.button === "Back" || wanted.button === "Forward")) return { kind: "overlap", with: { kind: "history", button: wanted.button } };
  if (wanted.hold !== null && !isHoldModifier(wanted.hold)) {
    const commands = commandsOf(wanted.hold);
    if (commands.length > 0) return { kind: "overlap", with: { kind: "command", key: wanted.hold, commands } };
  }
  return { kind: "free" };
}

/** Where the ring menu goes when a swap would leave it a left button. */
const RING_PLACES: readonly MouseBinding[] = [DEFAULT_MOUSE_BINDINGS.ring, { hold: "Shift", button: "Right" }, { hold: "Ctrl", button: "Right" }, { hold: "Shift", button: "Middle" }];

/** The bindings with this one for the action; an action that has it already gets the action's old one (a swap). The ring menu never gets a left button. */
export function withMouseBinding(bindings: MouseBindings, action: MouseAction, wanted: MouseBinding): MouseBindings {
  const next: Record<MouseAction, MouseBinding> = { ...bindings, [action]: wanted };
  for (const other of MOUSE_ACTIONS) {
    if (other === action || !sameBinding(bindings[other], wanted)) continue;
    next[other] = bindings[action];
    if (other === "ring" && next.ring.button === "Left") next.ring = RING_PLACES.find((place) => MOUSE_ACTIONS.every((a) => a === "ring" || !sameBinding(next[a], place)))!;
  }
  return next;
}
