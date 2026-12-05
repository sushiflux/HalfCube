// The tools that are planned and not built: they stay in the row, disabled, with "comes in a later version" as their reason, so the user sees
// what will come. A tool without a `state` is shown that way. They are repeatable once they exist, like the other tools that make a feature. When a function is built, its entry moves from here to its step kind's slot
// (steps/<kind>/index.ts) and is deleted here.
//
// Only commands that have no step kind of their own stand here. None is left in the group "Ändern": Drücken/Ziehen lives in
// press-pull.ts, Löschen and Alle berechnen in delete.ts; every other tool of that group is the slot of its kind.
import { defineToolbarTools, type ToolbarTool } from "../toolbar-types.ts";

const planned: ToolbarTool[] = [];

export default defineToolbarTools(planned);
