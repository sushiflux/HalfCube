// "Letzte Aktion wiederholen": the Space bar starts the command the user started last, again and fresh, exactly as if it were chosen once more
// from the toolbar (nothing is carried over from the earlier run). Decided here, once, for the window's key handler (use-repeat-last.ts); pure,
// no React and no DOM.
//
// What it is not: no list of earlier operations to choose from, and no recording of values (that would be a macro). The window remembers one
// id per context, the last one the user started, and nothing else.
//
// What is repeatable is declared where the tools are declared (the toolbar slot of a step kind, a module of toolbar/, a module of
// sketch/draw/, the constraint list in sketch/tools.ts): every declaration says it, so a new tool is never repeatable by accident. Nothing
// here names a tool.

/** Where a command was started: in the part (the toolbar of the body tab) or in an open sketch (the tools of the sketch tab). */
export type RepeatContext = "part" | "sketch";

/** The last command the user started, one per context: the repeat key in a sketch never starts the part's command and the other way round. */
export class RepeatMemory {
  private readonly last = new Map<RepeatContext, string>();

  /** The user started this command (a tool id) in this context. */
  note(context: RepeatContext, id: string): void {
    this.last.set(context, id);
  }

  /** The id of the last command started in this context, or null when none was. */
  recall(context: RepeatContext): string | null {
    return this.last.get(context) ?? null;
  }
}

/** A command the repeat key may start, as the window offers it now. */
export interface RepeatTarget {
  id: string;
  /** The name the status line says ("Extrudieren"). */
  label: string;
  /** Why it cannot be started now (it is disabled); null: it can. */
  unavailable: string | null;
}

/** Why the key does nothing. */
export type RepeatIdle =
  /** Nothing was started yet in this context. */
  | "nothing"
  /** A command is still running (a dialog is open, a tool is in the middle of an input). */
  | "busy"
  /** The last command is not offered now, or is disabled. */
  | "unavailable"
  /** The last command is the one that is on already (a drawing tool that waits for its first point). */
  | "already";

export type RepeatDecision = { kind: "start"; target: RepeatTarget } | { kind: "idle"; why: RepeatIdle };

/**
 * What the key does. Nothing while a command is running or when there is nothing to repeat; nothing when the last command is not among
 * the targets (the tool is gone) or is disabled now. `targets` holds the repeatable commands of the context only, so an id of anything
 * else never starts. `running` is the command that is on right now (a sketch tool), if any.
 */
export function decideRepeat(last: string | null, busy: boolean, targets: readonly RepeatTarget[], running: string | null = null): RepeatDecision {
  if (busy) return { kind: "idle", why: "busy" };
  if (last === null) return { kind: "idle", why: "nothing" };
  const target = targets.find((candidate) => candidate.id === last);
  if (!target || target.unavailable !== null) return { kind: "idle", why: "unavailable" };
  if (running === last) return { kind: "idle", why: "already" };
  return { kind: "start", target };
}

/** A sketch session as the repeat key reads it: whether a tool is in the middle of an input. */
export interface SketchBusyState {
  /** The tool has begun something (the first point is set), also while a drag runs. */
  inProgress: boolean;
  /** The value box of a dimension is open. */
  dimEdit: unknown;
  /** The length, angle and diameter fields of the shape being drawn. */
  typed: unknown;
}

/** A tool of the sketch is in the middle of an input: its first point is set, or a value is being typed. */
export function sketchIsBusy(state: SketchBusyState, finishing: boolean): boolean {
  return finishing || state.inProgress || state.dimEdit !== null || state.typed !== null;
}

// ---------------------------------------------------------------------------------------------------------------------
// The key and where the focus is

export interface RepeatKeyEvent {
  /** The physical key (KeyboardEvent.code): the Space bar on every keyboard layout. */
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
}

/** Where the focus is, for the repeat key: on the page, in the 3D view, or on something that has its own use of Space. */
export type FocusZone = "page" | "view" | "other";

/** What the key needs to know of the window. */
export interface RepeatKeyFacts {
  zone: FocusZone;
  /** A modal dialog covers the window (the page behind is inert). */
  inert: boolean;
  /** A menu or a list of choices is open (its keys are its own). */
  menuOpen: boolean;
}

/**
 * True when the key event is the repeat key: a plain Space, with the focus on the page or in the 3D view. A text field, a select, a menu, a
 * tree row, a dialog, a button or any other control keeps Space for itself (it is how they are used with the keyboard); Ctrl, Alt (also
 * AltGr), Meta and Shift make it another shortcut; a key held down, an earlier handler's key and an input method's are never ours.
 */
export function isRepeatKey(event: RepeatKeyEvent, facts: RepeatKeyFacts): boolean {
  if (event.code !== "Space") return false;
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false;
  if (event.defaultPrevented || event.repeat || event.isComposing) return false;
  return facts.zone !== "other" && !facts.inert && !facts.menuOpen;
}

interface ElementLike {
  matches(selector: string): boolean;
}

const isElementLike = (value: unknown): value is ElementLike => typeof value === "object" && value !== null && typeof (value as ElementLike).matches === "function";

/** The elements of the 3D view that can have the focus: its canvas and the area around it, and the drawing table while a sketch is open on it (never the controls laid over it, which are buttons). */
const VIEW_SELECTOR = "canvas,[data-view-area],[data-sketching]";

/**
 * Where the focus is, from the target of a key event. Nothing focused (the key goes to the page body, the document element or the window) is
 * "page"; the canvas of the 3D view or its area is "view"; every other element is "other": a control, a field, a menu, a tree row, a dialog,
 * the overlays of the view. Space is the repeat key in the first two only.
 */
export function focusZoneOf(target: unknown, page: { body: unknown; documentElement: unknown }): FocusZone {
  if (target === null || target === undefined || target === page.body || target === page.documentElement) return "page";
  if (!isElementLike(target)) return "page";
  return target.matches(VIEW_SELECTOR) ? "view" : "other";
}

/** What the repeat key would do now, for the centre of the ring menu: whether it would start, the name of the last command (null: there was none) and why not. */
export interface RepeatPeek {
  ready: boolean;
  label: string | null;
  why: RepeatIdle | null;
}

/** The peek for a decision: the name is the one of the command it would start, or of the last command when it is not offered now. */
export function peekOf(decision: RepeatDecision, lastLabel: string | null): RepeatPeek {
  if (decision.kind === "start") return { ready: true, label: decision.target.label, why: null };
  return { ready: false, label: lastLabel, why: decision.why };
}
