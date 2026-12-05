// What the shell step is made of, as data: the sides the wall can grow to, the thinnest wall, its place in the toolbar. The dialog,
// the command and the scripted commands read it from here.
import type { ShellFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";

export type ShellSide = ShellFeature["side"];

/** The sides in the order the dialog lists them: into the body (the usual shell, the outside stays where it is), out of it, half to each side. */
export const SHELL_SIDES: readonly ShellSide[] = ["inside", "outside", "both"];

/** The icon of the step in the tree, the timeline and the toolbar. */
export const SHELL_GLYPH: GlyphName = "fnShell";

/** The toolbar rank in the group "Ändern" (after the chamfer at 20). */
export const SHELL_RANK = 30;

/** The thinnest wall (mm) the engine builds; the rule lives in the document layer (document/kinds/shell.ts). */
export { MIN_SHELL_MM } from "../../document/kinds/shell.ts";

export const isShellFeature = (feature: { type: string }): feature is ShellFeature => feature.type === "shell";
