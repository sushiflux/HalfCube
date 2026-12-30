// The live helper: the logic that needs no window. What has been shown (and is remembered), the hints of each view in their order, which of them are on the page
// right now, how the run moves from one hint to the next, and when the helper may open by itself. Pure, so the rules are tested without a page; the stores and the
// components (live-helper-store.ts, LiveHelperHost.tsx) only carry them out.

/** The views that have hints: the main window without a sketch, the sketch mode, the render and the drawing workspace. */
export const HINT_VIEWS = ["main", "sketch", "render", "drawing"] as const;
export type HintView = (typeof HINT_VIEWS)[number];

/** Everything that is shown once and then remembered: the intro, and the hints of each view. */
export const SEEN_IDS = ["intro", ...HINT_VIEWS] as const;
export type SeenId = (typeof SEEN_IDS)[number];

/** The number of steps of the intro. */
export const INTRO_STEPS = 6;

/** The controls that have a hint. The control carries the id as `data-hint="<id>"`; the words are in the catalogue under main.liveHelper.hints.<view>.<id>. */
export type HintId = "start" | "tools" | "browser" | "timeline" | "search" | "help" | "draw" | "finish" | "palette" | "navigator" | "renderCamera" | "renderLight" | "renderLamps" | "renderStart" | "renderStrip" | "drawingSheet";

/** The hints of each view in the order they are shown; the last one carries the button that opens the manual. A control that is not on the page is skipped. */
export const HINT_ORDER: Readonly<Record<HintView, readonly HintId[]>> = {
  main: ["start", "tools", "browser", "timeline", "search", "help"],
  sketch: ["draw", "palette", "browser", "navigator", "finish", "timeline", "help"],
  render: ["renderCamera", "renderLight", "renderLamps", "renderStart", "renderStrip", "help"],
  drawing: ["drawingSheet", "tools", "browser", "help"],
};

// ---- what has been seen ----------------------------------------------------------------------------------------------------------------

/** The stored text of the seen items: their names, separated by commas ("intro,main"). Words that are no item are left out when it is read, so an old or damaged value is harmless. */
export function parseSeen(text: string | undefined): ReadonlySet<SeenId> {
  const found = new Set<SeenId>();
  for (const word of (text ?? "").split(",")) {
    const id = SEEN_IDS.find((candidate) => candidate === word.trim());
    if (id !== undefined) found.add(id);
  }
  return found;
}

/** The text to store for the seen items, in a fixed order; "" when nothing is seen (the caller then removes the stored value). */
export function formatSeen(seen: ReadonlySet<SeenId>): string {
  return SEEN_IDS.filter((id) => seen.has(id)).join(",");
}

// ---- the run of the hints --------------------------------------------------------------------------------------------------------------

/** The hints of the view whose control is on the page right now, in their order. `shown` tells whether the control of a hint is visible. */
export function visibleHints(view: HintView, shown: (id: HintId) => boolean): HintId[] {
  return HINT_ORDER[view].filter(shown);
}

/** The hint after `current` that is still on the page, or null when there is none (the run is over). `current` itself need not be on the page any more. */
export function hintAfter(view: HintView, current: HintId, visible: readonly HintId[]): HintId | null {
  const order = HINT_ORDER[view];
  const from = order.indexOf(current);
  return order.slice(from + 1).find((id) => visible.includes(id)) ?? null;
}

/** The hint before `current` that is still on the page, or null when there is none. */
export function hintBefore(view: HintView, current: HintId, visible: readonly HintId[]): HintId | null {
  const order = HINT_ORDER[view];
  const from = order.indexOf(current);
  return order
    .slice(0, Math.max(0, from))
    .reverse()
    .find((id) => visible.includes(id)) ?? null;
}

/** Where the run stands: the number of the current hint (from 1), how many there are, and whether it is the last one. A current hint that is no longer on the page counts as the next one that is, so "x of y" never points at nothing. */
export function runPosition(view: HintView, current: HintId, visible: readonly HintId[]): { index: number; total: number; last: boolean; id: HintId | null } {
  const id = visible.includes(current) ? current : hintAfter(view, current, visible);
  if (id === null) return { index: 0, total: visible.length, last: false, id: null };
  const index = visible.indexOf(id) + 1;
  return { index, total: visible.length, last: index === visible.length, id };
}

// ---- when the helper may open by itself ------------------------------------------------------------------------------------------------

/** What the helper has to wait for: it never opens over something the user is busy with, and never over another window. */
export interface HelperGate {
  /** The loading screen and the welcome screen are over: the main window is the thing on the screen. */
  ready: boolean;
  /** A dialog (a modal window, the "What's new" window, the settings, the import or export dialog, the parameter window) is open. */
  dialogOpen: boolean;
  /** A function command runs (extrude, fillet ...) or another flow that the user is in the middle of (choosing a plane, a sketch tool that is on). */
  busy: boolean;
}

/** True when nothing owns the screen: the helper may show itself. */
export function isFree(gate: HelperGate): boolean {
  return gate.ready && !gate.dialogOpen && !gate.busy;
}

/** The first thing that waits to be shown by itself, or what is open already. */
export type AutoStart = { kind: "intro" } | { kind: "hints"; view: HintView } | null;

export interface AutoInput {
  view: HintView;
  seen: ReadonlySet<SeenId>;
  /** Someone asked for the intro (the welcome screen's tour, the restart in the settings): it opens although it was seen. */
  introRequested: boolean;
  /** The intro or a run of hints is open already. */
  open: boolean;
  gate: HelperGate;
}

/**
 * What opens by itself now, if anything. The intro first, once, on the first start (or when asked for). The hints of a view once, on its first visit, but never the
 * hints of the main window by themselves: they are offered at the end of the intro and stay behind the question mark. Nothing while something is open or the gate says wait.
 */
export function autoStart(input: AutoInput): AutoStart {
  if (input.open || !isFree(input.gate)) return null;
  if (input.introRequested || !input.seen.has("intro")) return { kind: "intro" };
  if (input.view !== "main" && !input.seen.has(input.view)) return { kind: "hints", view: input.view };
  return null;
}

/** How long the gate has to stay free before the helper opens by itself, in ms: the screen before it (the welcome screen fading out, a dialog that closed) has gone, and the page has settled. */
export const SETTLE_MS = 450;
