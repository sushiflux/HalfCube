// The tool list of the sketch toolbar and the factory that builds a tool. Every tool but selecting comes from the registry (draw-registry.ts, one
// module per tool in draw/, modify/ and constraints/); selecting is built in.
import { isProjectedArcKind } from "./project/reference.ts";
import type { SketchView } from "../../model/editors.ts";
import { isProjectedReferenceCurve } from "../../model/projected-references.ts";
import type { KeyInput } from "../../keys/chord.ts";
import { sketchCommandId } from "../../keys/key-commands.ts";
import { keyLabelOf, keymap, type KeyResolver } from "../../keys/keymap-runtime.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";
import type { SketchHit } from "../../viewport/sketch/types.ts";
import type { ConstraintToolId } from "./constraint-tool.ts";
import { drawToolOf, drawTools } from "./draw-registry.ts";
import { SelectTool } from "./select-tool.ts";
import type { Tool, ToolContext, ToolId } from "./tool.ts";

/** Whether the id is a constraint tool: a module of the registry in the group "constraints" (the group "Abhängigkeiten" of the toolbar). */
export function isConstraintTool(id: ToolId): id is ConstraintToolId {
  return drawToolOf(id)?.toolbar.group === "constraints";
}

/**
 * Whether the repeat key may start the tool again: every tool module says so (the drawing tools, the dimension tool and the constraints
 * are repeatable), selecting never (it is the state a tool ends in, not a command).
 */
export function isRepeatableTool(id: ToolId): boolean {
  return drawToolOf(id)?.repeatable ?? false;
}

/** Every tool the repeat key may start in a sketch, in the order of the registry: the modules that say so (their `order` puts the constraints last). */
export const repeatableToolIds: readonly Exclude<ToolId, "select">[] = drawTools.filter((m) => m.repeatable).map((m) => m.id);

/** Builds the tool of an id; an id that is neither selecting nor registered is refused. */
export function createTool(id: ToolId, ctx: ToolContext): Tool {
  if (id === "select") return new SelectTool(ctx);
  const module = drawToolOf(id);
  if (module) return module.create(ctx);
  throw new Error(`Unknown sketch tool "${String(id)}".`);
}

/** The toolbar icon of each drawing tool; the pointer shows the same drawing as its tool symbol. A tool without an entry shows none. */
export const drawToolGlyph: Partial<Record<ToolId, GlyphName>> = Object.fromEntries(drawTools.filter((m) => m.draws).map((m) => [m.id, m.glyph]));

/**
 * What the view highlights under the pointer for this tool. A projected arc (ellipse, elliptical arc, spline) cannot be selected: the drawing
 * tools (every tool of the registry that draws), which place a point on it, show it as a target; the dimension, offset and constraint tools show
 * it when the engine takes it as a fixed reference (`isProjectedReferenceCurve`, needs the view; the constraint tools judge the pick on top
 * through `canTake`); selecting shows no highlight there (it would look selectable). An arc of the sketch itself is a curve like any other.
 */
export function hoverHit(hit: SketchHit | null, tool: ToolId, view?: SketchView): SketchHit | null {
  if (!hit || !("id" in hit) || !isProjectedArcKind(hit.kind, hit.id) || drawToolGlyph[tool] !== undefined) return hit;
  const picksReferences = tool === "dimension" || tool === "offset" || isConstraintTool(tool);
  return picksReferences && view !== undefined && isProjectedReferenceCurve(view.projected, hit.id) ? hit : null;
}

/** Whether the tool places points that snap onto the automatic snap points of curves: the drawing tools (which show them too). */
export function snapsToFractions(tool: ToolId): boolean {
  return drawToolGlyph[tool] !== undefined;
}

/** The tool a key press starts while a sketch is open, from the key map (keys/: the sketch tools' keys of the preset and the user's own), or null. */
export function sketchToolOfKey(input: KeyInput, keys: KeyResolver = keymap): ToolId | null {
  const id = keys.commandOf(input, "sketch");
  if (id === null || !id.startsWith("sketch:")) return null;
  const tool = id.slice("sketch:".length);
  return drawToolOf(tool) ? (tool as ToolId) : null;
}

/** Whether a key press belongs to any command while a sketch is open (a tool or a command of the whole program). */
export const isSketchKey = (input: KeyInput, keys: KeyResolver = keymap): boolean => keys.commandOf(input, "sketch") !== null;

/** The key of a sketch tool as the interface shows it ("L"), or "" when it has none. */
export const sketchToolKeyLabel = (id: ToolId): string => keyLabelOf(sketchCommandId(id));
