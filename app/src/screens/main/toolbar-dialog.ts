// What the tools that open a dialog (physical material, appearance, materials, bill of materials, parameters) share: the reason they are locked while
// another dialog holds the window, and the way they ask for their dialog and say it in the status line when the answer is no. The lock itself is applied to
// every tool in toolbar-registry.ts (toolViews).
import type { DialogAnswer } from "../../commands/dialog-request.ts";
import type { Translate } from "../../i18n/core.ts";
import type { ToolbarContext } from "./toolbar-types.ts";

/**
 * Why the tools of the toolbar cannot be started now because a dialog holds the window, or undefined when none does. While a function runs
 * (commands.active) the tools say that instead: their own text names the function, and a function's dialog is one the user already sees.
 */
export function dialogLockReason(context: Pick<ToolbarContext, "dialog" | "commands" | "t">): string | undefined {
  if (context.dialog === null || context.dialog === undefined) return undefined;
  return context.commands.active === null ? context.t("main.toolbar.dialogOpen") : undefined;
}

/** What the status line says to a refused request for a dialog: what is in the way, in the words of the interface. */
export function refusalLine(t: Translate, answer: Extract<DialogAnswer, { ok: false }>): string {
  switch (answer.by) {
    case "dialog":
      return t("main.toolbar.dialogOpen");
    case "sketch":
      return t("main.toolbar.finishFirst");
    case "gesture":
      return t("main.toolbar.changeRunning");
    case undefined:
      return t("main.toolbar.dialogNotOpened");
  }
}

/**
 * Asks for the dialog of a tool. A refusal is said in the status line (the window's onToolRefused) and answered with false, so the click shows why
 * nothing opened and the repeat key does not report a start that did not happen; true: the dialog is open.
 */
export function openDialogTool(context: Pick<ToolbarContext, "t" | "onToolRefused">, ask: () => DialogAnswer): boolean {
  const answer = ask();
  if (answer.ok) return true;
  context.onToolRefused?.(refusalLine(context.t, answer));
  return false;
}
