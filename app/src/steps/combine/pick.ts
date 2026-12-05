// What a click on a body in the 3D view is for the combine dialog. Pure functions, run in Node; the wiring to the view is ui.tsx.
//
// The dialog has two pick fields, the target and the tools; the one that is active takes the next click (the user can aim it by clicking a field).
// Clicking a chosen body takes it out again. A body is either the target or a tool, never both: choosing it as the target takes it out of the
// tools, and a click on the target while the tools are active is refused (it says why) instead of silently changing the target.
import type { CombineDraft } from "./editor.ts";

/** The field that receives the next click. */
export type PickField = "target" | "tools";

/** The part of the dialog's state a click depends on. */
export interface PickState {
  target: CombineDraft["target"];
  tools: CombineDraft["tools"];
  active: PickField;
}

/** What a click did, or why it did nothing. */
export type PickOutcome =
  | { kind: "changed"; target: string | null; tools: readonly string[]; active: PickField; what: "target" | "targetCleared" | "toolAdded" | "toolRemoved" }
  /** The body is not one an earlier step makes at this place of the timeline (a body of a later step, or one an earlier step ended). */
  | { kind: "notOffered" }
  /** The target was clicked while the tools are chosen: a body cannot be its own tool. */
  | { kind: "isTarget" };

/** The change a click on this body makes; `offered` are the bodies the step may use here (bodiesBefore). */
export function pickBody(state: PickState, body: string, offered: readonly string[]): PickOutcome {
  if (!offered.includes(body)) return { kind: "notOffered" };
  if (state.active === "target") {
    // The chosen target again takes it out; another body replaces it. A body that was a tool is no tool any more, and the tools come next.
    if (state.target === body) return { kind: "changed", target: null, tools: state.tools, active: "target", what: "targetCleared" };
    return { kind: "changed", target: body, tools: state.tools.filter((t) => t !== body), active: "tools", what: "target" };
  }
  if (state.target === body) return { kind: "isTarget" };
  if (state.tools.includes(body)) return { kind: "changed", target: state.target, tools: state.tools.filter((t) => t !== body), active: "tools", what: "toolRemoved" };
  return { kind: "changed", target: state.target, tools: [...state.tools, body], active: "tools", what: "toolAdded" };
}

/**
 * The bodies a dialog starts with when bodies were selected in the view: the first is the target, the others its tools (the order of the
 * selection is the order the tools are applied in). Bodies the step cannot use here are left out.
 */
export function seedOfSelection(selected: readonly string[], offered: readonly string[]): { target: string | null; tools: string[] } {
  const usable = [...new Set(selected)].filter((b) => offered.includes(b));
  return { target: usable[0] ?? null, tools: usable.slice(1) };
}

/** The field that waits for a click once the values are as they are: the target while it is missing, else the tools. */
export const fieldToFill = (target: string | null): PickField => (target === null ? "target" : "tools");
