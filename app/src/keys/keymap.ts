// The key map as a pure model: which chord starts which command, given the preset, the user's own changes on top of it and the list
// of commands with their scope. Everything the settings page does (record a key, a conflict, take away, swap, reset one, reset all, switch the
// preset) is a function here, tested in Node; the stores and the page only call them.
//
// Scopes: "body" commands work in the 3D view while no sketch is open, "sketch" commands while a sketch is open, "animation" commands in the
// animation workspace (where the tool keys of "body" rest), "global" ones everywhere. Two commands may share a chord when their scopes do not
// overlap (a 3D command and a sketch command); "global" overlaps with everything. Conflicts are only
// ever checked between HalfCube's own commands, never against other programs or the system (a fixed rule of the key map).
import type { KeyOverrides, KeyPresetId, ReservedKey } from "./keymap-schema.ts";
import { reservedOf } from "./keymap-schema.ts";
import { PRESETS } from "./presets.ts";

export type KeyScope = "body" | "sketch" | "animation" | "global";
/** Where the keys are pressed: the 3D view without a sketch, an open sketch, or the animation workspace. */
export type ActiveScope = "body" | "sketch" | "animation";

/** What the model needs to know of a command. */
export interface KeyCommandScope {
  id: string;
  scope: KeyScope;
}

export interface KeymapState {
  preset: KeyPresetId;
  /** The user's own changes: command id to chord, "" for "no key". Never holds a value equal to the preset's (normalised away). */
  overrides: KeyOverrides;
  /** The keys held with a mouse button to move the view (mouse-binding.ts): they start no command. Not stored here; left out when there are none. */
  mouse?: readonly string[];
}

export const scopesOverlap = (a: KeyScope, b: KeyScope): boolean => a === "global" || b === "global" || a === b;

const inScope = (scope: KeyScope, active: ActiveScope): boolean => scope === "global" || scope === active;

/** The preset's chord of a command ("" when the preset gives it none). */
export const presetKeyOf = (preset: KeyPresetId, id: string): string => PRESETS[preset][id] ?? "";

const scopeOf = (commands: readonly KeyCommandScope[], id: string): KeyScope | undefined => commands.find((c) => c.id === id)?.scope;

/**
 * The chord a command has now ("" for none): its own change when it has one; otherwise the preset's chord, unless an own change of another command
 * in an overlapping scope took that chord or the mouse view needs it (then the preset's key stays free and the page says so, see droppedPresetKeys).
 */
export function keyOf(state: KeymapState, commands: readonly KeyCommandScope[], id: string): string {
  const chord = ownOrPresetKey(state, commands, id);
  return state.mouse?.includes(chord) ? "" : chord;
}

function ownOrPresetKey(state: KeymapState, commands: readonly KeyCommandScope[], id: string): string {
  if (Object.hasOwn(state.overrides, id)) return state.overrides[id]!;
  const chord = presetKeyOf(state.preset, id);
  if (chord === "") return "";
  const scope = scopeOf(commands, id);
  if (scope === undefined) return "";
  const taken = commands.some((other) => other.id !== id && Object.hasOwn(state.overrides, other.id) && state.overrides[other.id] === chord && scopesOverlap(other.scope, scope));
  return taken ? "" : chord;
}

/** Every command with a chord, as id to chord. */
export function bindingsOf(state: KeymapState, commands: readonly KeyCommandScope[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const command of commands) {
    const chord = keyOf(state, commands, command.id);
    if (chord !== "") out.set(command.id, chord);
  }
  return out;
}

/** The command a chord starts where it is pressed, or null. When stored data holds two (it cannot be made on the page), the first in list order wins. */
export function commandAt(state: KeymapState, commands: readonly KeyCommandScope[], chord: string, active: ActiveScope): string | null {
  for (const command of commands) {
    if (inScope(command.scope, active) && keyOf(state, commands, command.id) === chord) return command.id;
  }
  return null;
}

/** The commands whose chord a new chord for `id` would clash with: the same chord in an overlapping scope. */
export function conflictsOf(state: KeymapState, commands: readonly KeyCommandScope[], id: string, chord: string): string[] {
  const scope = scopeOf(commands, id);
  if (scope === undefined || chord === "") return [];
  return commands.filter((other) => other.id !== id && scopesOverlap(other.scope, scope) && keyOf(state, commands, other.id) === chord).map((other) => other.id);
}

/** What giving `chord` to `id` would do. */
export type KeyAttempt =
  /** A fixed key: refused with its reason; the recording goes on. */
  | { kind: "reserved"; reason: ReservedKey }
  /** It is already the command's key: nothing changes. */
  | { kind: "same" }
  /** Other commands have it in an overlapping scope: the page asks (take away, swap, cancel); nothing is overwritten silently. */
  | { kind: "conflict"; with: string[] }
  /** Free: it can be applied. */
  | { kind: "free" };

export function checkKey(state: KeymapState, commands: readonly KeyCommandScope[], id: string, chord: string): KeyAttempt {
  const reason = reservedOf(chord);
  if (reason !== null) return { kind: "reserved", reason };
  if (state.mouse?.includes(chord)) return { kind: "reserved", reason: "mouse" };
  if (keyOf(state, commands, id) === chord) return { kind: "same" };
  const clash = conflictsOf(state, commands, id, chord);
  return clash.length > 0 ? { kind: "conflict", with: clash } : { kind: "free" };
}

/** The state with `chord` ("" for none) as the command's own key; a value equal to the preset's is no own change. */
export function setKey(state: KeymapState, id: string, chord: string): KeymapState {
  const overrides: Record<string, string> = { ...state.overrides };
  if (chord === presetKeyOf(state.preset, id)) delete overrides[id];
  else overrides[id] = chord;
  return { ...state, overrides };
}

/** A conflict the page shows below the command's row until the user answers it. */
export interface PendingKey {
  id: string;
  chord: string;
  with: string[];
}

/**
 * Whether "Tauschen" can be offered: exactly one other command has the chord, the command has a key now (the other one gets it), and that key does
 * not clash with a third command in the other one's scope.
 */
export function canSwap(state: KeymapState, commands: readonly KeyCommandScope[], pending: PendingKey): boolean {
  if (pending.with.length !== 1) return false;
  const old = keyOf(state, commands, pending.id);
  if (old === "") return false;
  const other = pending.with[0]!;
  return conflictsOf(state, commands, other, old).every((c) => c === pending.id);
}

/**
 * Answers a conflict. "take": the other commands lose the chord (they keep no key) and the command gets it. "swap": the other command gets the
 * command's old key (only when canSwap). Returns the new state, or null for a swap that cannot be made.
 */
export function resolveConflict(state: KeymapState, commands: readonly KeyCommandScope[], pending: PendingKey, how: "take" | "swap"): KeymapState | null {
  let next = state;
  if (how === "swap") {
    if (!canSwap(state, commands, pending)) return null;
    next = setKey(next, pending.with[0]!, keyOf(state, commands, pending.id));
  } else {
    for (const other of pending.with) next = setKey(next, other, "");
  }
  return setKey(next, pending.id, pending.chord);
}

/**
 * Puts a command back on its preset key. That key may clash with another command's own key: then nothing changes and the conflict is returned, so
 * the page asks like for a recorded key (never a silent overwrite).
 */
export function resetKey(state: KeymapState, commands: readonly KeyCommandScope[], id: string): { state: KeymapState } | { pending: PendingKey } {
  if (!Object.hasOwn(state.overrides, id)) return { state };
  const chord = presetKeyOf(state.preset, id);
  const without: Record<string, string> = { ...state.overrides };
  delete without[id];
  if (chord === "" || state.mouse?.includes(chord)) return { state: { ...state, overrides: without } };
  const clash = conflictsOf(state, commands, id, chord);
  if (clash.length > 0) return { pending: { id, chord, with: clash } };
  return { state: { ...state, overrides: without } };
}

/** Every own change gone; the preset stays chosen. */
export const resetAllKeys = (state: KeymapState): KeymapState => ({ ...state, overrides: {} });

/** Another preset; the own changes stay. Own changes that equal the new preset's key are no own change any more. */
export function switchPreset(state: KeymapState, preset: KeyPresetId): KeymapState {
  const overrides: Record<string, string> = {};
  for (const [id, chord] of Object.entries(state.overrides)) if (chord !== presetKeyOf(preset, id)) overrides[id] = chord;
  return { ...state, preset, overrides };
}

/** The commands whose preset key stays free because an own change of another command took it (the page names them after a preset switch). */
export function droppedPresetKeys(state: KeymapState, commands: readonly KeyCommandScope[]): string[] {
  return commands.filter((c) => !Object.hasOwn(state.overrides, c.id) && presetKeyOf(state.preset, c.id) !== "" && keyOf(state, commands, c.id) === "").map((c) => c.id);
}

/** Whether the command's key differs from the preset (it has an own change). */
export const isChanged = (state: KeymapState, id: string): boolean => Object.hasOwn(state.overrides, id);

/** The own changes that name a command of the list (stored ids of commands that no longer exist are kept in the file but not counted). */
export const changedCount = (state: KeymapState, commands: readonly KeyCommandScope[]): number => commands.filter((c) => isChanged(state, c.id)).length;
