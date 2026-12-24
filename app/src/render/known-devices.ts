// What the picture program found to calculate with, kept after it ended, so the settings can say it at any time.
import type { RenderDevice } from "./generated/protocol.ts";

let devices: readonly RenderDevice[] = [];
const listeners = new Set<() => void>();

export const knownDevices = {
  get: (): readonly RenderDevice[] => devices,
  /** An empty list is a program that ended: what it found still holds. */
  note(found: readonly RenderDevice[]): void {
    if (found.length === 0 || found === devices) return;
    devices = found;
    for (const l of [...listeners]) l();
  },
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
