// The face the window's toolbar sees of "Drücken/Ziehen": the command is one entry of the window's list of function commands
// (steps/use-step-commands.ts, from steps/press-pull/ui.tsx), named "pressPull" although no step kind has that name: the step it writes is an
// offset face step. Its toolbar tool (screens/main/toolbar/press-pull.ts) starts it with the extrusion's command of the same list, which a sketch
// area is handed to. No React here, so the toolbar module can import it.
import type { StepCommandUi } from "../ui-types.ts";

/** The name of the command in the window's list and the id of its toolbar tool. */
export const PRESS_PULL = "pressPull";

export interface PressPullStepUi extends StepCommandUi {
  readonly type: typeof PRESS_PULL;
  /**
   * Starts the command like its toolbar button does (pressing it again while it waits for a click ends it). `extrude` is the extrusion's command
   * of the window, which the command hands a sketch area to; null when the window has none (a sketch area then only gets a hint).
   */
  startWith: (extrude: StepCommandUi | null) => void;
}

export function isPressPullUi(command: StepCommandUi | null | undefined): command is PressPullStepUi {
  return command?.type === PRESS_PULL && typeof (command as Partial<PressPullStepUi>).startWith === "function";
}
