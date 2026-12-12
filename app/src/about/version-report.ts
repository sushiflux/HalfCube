// The text "Copy version" puts on the clipboard: product, version with channel symbol, the versions of the two big parts, and
// the engine's sandbox level when the desktop reported one (a report about reduced protection then carries the level).
import { branding } from "../branding.ts";

export function versionReport(display: string, electron: string | null, kernel: string | null, sandbox: string | null = null): string {
  return [`${branding.name} ${display}`, electron ? `Electron ${electron}` : null, kernel ? `OCCT ${kernel}` : null, sandbox ? `sandbox ${sandbox}` : null]
    .filter((p) => p !== null)
    .join(" · ");
}
