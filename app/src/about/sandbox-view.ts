// What the window says about the engine's sandbox level (engine/sandbox-level.ts): the label in "About" and, for a level
// weaker than an AppContainer, which explanation goes with it. The status bar shows a chip for a weak level that opens "About".
import { useSyncExternalStore } from "react";
import { sandboxLevelStore, type SandboxLevel } from "../engine/sandbox-level.ts";
import type { Translate } from "../i18n/core.ts";

/** The engine's sandbox level of this window, or null when there is no report. */
export function useSandboxLevel(): SandboxLevel | null {
  return useSyncExternalStore(sandboxLevelStore.subscribe, sandboxLevelStore.get, sandboxLevelStore.get);
}

/** The label of a level in the technical details of "About". */
export function sandboxLabel(t: Translate, sandbox: SandboxLevel): string {
  switch (sandbox.level) {
    case "lpac":
      return t("about.sandboxLpac");
    case "appcontainer":
      return t("about.sandboxAppContainer");
    case "low-integrity":
      return t("about.sandboxLowIntegrity");
    case "job-only":
      return t("about.sandboxJobOnly");
    default:
      return t("about.sandboxUnknown", { level: sandbox.level });
  }
}

/**
 * What a weak level means for the user's files, or null for a contained level. Low integrity can still read the user's files;
 * job-only (and a level the program does not know) can read and change them.
 */
export function sandboxWeakText(t: Translate, sandbox: SandboxLevel): string | null {
  if (sandbox.contained) return null;
  return sandbox.level === "low-integrity" ? t("about.sandboxWeakLow") : t("about.sandboxWeakJob");
}
