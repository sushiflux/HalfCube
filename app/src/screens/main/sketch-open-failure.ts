// The message when a sketch cannot be opened (command sketch.edit). A sketch state the engine client refused to send, because the
// same work stopped the engine twice, gets its own code and words (roadmap 1.4); every other failure is the general HC-MAIN-002.
import type { Translate } from "../../i18n/core.ts";

/** What the window reports (the same fields as Failure in report.tsx, which a test cannot import: it is a component file). */
export interface SketchOpenFailure {
  title: string;
  code: string;
  text?: string;
  error: Error;
}

/** details: the details of the failed command's answer (CommandError.details); refused is set by engineFailure for a refusal of the client. */
export function sketchOpenFailure(t: Translate, error: Error, details: Record<string, unknown> | undefined): SketchOpenFailure {
  if (details?.refused === true) {
    return { title: t("main.errors.sketchEditRefusedTitle"), code: "HC-MAIN-026", text: t("main.errors.sketchEditRefusedText"), error };
  }
  return { title: t("main.errors.sketchEditTitle"), code: "HC-MAIN-002", text: t("main.errors.sketchEditText"), error };
}
