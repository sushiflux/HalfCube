// The step kind "thread": a thread on a cylindrical face of a body. A cosmetic thread records the thread (standard, size, pitch, tolerance class,
// where it lies on the face) and does not change the body; a modelled one also cuts its groove into the body. The drawing of a
// cosmetic thread in the view (4h-v) follows. What the kind makes, works on and needs is answered by its rules (document/kinds/thread.ts); the descriptor adds the
// icon, the toolbar entry and the commands.
import type { ThreadFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineThreadCommands } from "./commands.ts";
import { THREAD_GLYPH, THREAD_RANK } from "./spec.ts";

export default defineStepFromRules<ThreadFeature>("thread", THREAD_GLYPH, {
  // In the menu of the group "Erstellen" (no button of its own: the group keeps its few most used tools as buttons).
  toolbar: { group: "create", rank: THREAD_RANK, button: false, repeatable: true, label: (t) => t("steps.thread.toolLabel"), tip: (t) => t("steps.thread.toolTip") },
  defineCommands: defineThreadCommands,
});
