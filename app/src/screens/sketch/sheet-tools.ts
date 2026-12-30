// The tools a sketch on a sheet of a drawing has: the ones that make lines, circles, arcs and points, the two that change them, dimensions and constraints. The others are
// not shown there at all, neither in the toolbar nor in the command search, and their keys say so. The commands behind them are ruled in screens/main/workspace-lock.ts.
import { SHOWN_ROWS, type ShownRow } from "./display-model.ts";
import type { ToolId } from "./tool.ts";

const SHEET_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>([
  "select",
  "line",
  "centerline",
  "rectangle",
  "circle",
  "arc3p",
  "arcCenter",
  "point",
  "trim",
  "fillet",
  "dimension",
  "auto",
  "coincident",
  "pointOnCurve",
  "horizontal",
  "vertical",
  "parallel",
  "perpendicular",
  "equal",
  "tangent",
  "midpoint",
  "concentric",
  "collinear",
  "symmetric",
  "fix",
]);

export const offeredOnSheet = (id: ToolId): boolean => SHEET_TOOLS.has(id);

/** The display checkboxes of the palette there: a sheet fills no closed areas, and the edges of a view belong to the sheet. */
export const SHEET_SHOWN_ROWS: readonly ShownRow[] = SHOWN_ROWS.filter((row) => row.key !== "profile" && row.key !== "projected");
