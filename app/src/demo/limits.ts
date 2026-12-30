// What the demo locks (platform-limits.ts), from the list in open-tools.ts.
import type { LimitArea, PlatformLimits, StartStep } from "../platform-limits.ts";
import { LOCKED_SETTINGS, OPEN_BODY_TOOLS, OPEN_FILE_ENTRIES, OPEN_SKETCH_TOOLS } from "./open-tools.ts";
import { demoText } from "./texts.ts";

export function isLocked(area: LimitArea, id: string): boolean {
  switch (area) {
    case "bodyTool":
      return !OPEN_BODY_TOOLS.has(id);
    case "sketchTool":
      return id !== "select" && !OPEN_SKETCH_TOOLS.has(id);
    case "file":
      return !OPEN_FILE_ENTRIES.has(id);
    case "settings":
      return LOCKED_SETTINGS.has(id);
    case "help":
    case "report":
      return true;
    case "workspace":
      return id === "animation" || id === "render" || id === "drawing";
    case "notices":
      // The parts of the desktop shell (Electron, the updater) are not in the demo.
      return id === "shell";
  }
}

export const demoLimits = (startStep: StartStep): PlatformLimits => ({
  lockedReason: (area, id) => (isLocked(area, id) ? demoText("onlyInProgram") : undefined),
  openEntry: () => ({ title: demoText("openTitle"), hint: demoText("openHint") }),
  startStep,
});
