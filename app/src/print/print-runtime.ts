// What the page knows of the main process's print state (the slicers found, the chosen one, the cache folder), shared by the button in the
// tab row, the print host and the settings page "Drucken". It is filled the first time one of them asks (the main process looks for the
// slicers only then, once) and after every answer that carries a state; nothing here is stored by the page.
import { useEffect, useSyncExternalStore } from "react";
import { getDesktopBridge } from "../platform.ts";
import type { PrintBridge, PrintState } from "./print-types.ts";

let current: PrintState | null = null;
let loading: Promise<PrintState | null> | null = null;
const listeners = new Set<() => void>();

const emit = () => {
  for (const l of [...listeners]) l();
};

export const printStateStore = {
  get: (): PrintState | null => current,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  set: (next: PrintState): void => {
    current = next;
    emit();
  },
  /** Asks the main process (the first time it looks for the slicers); answers null without a desktop program or when it does not answer. */
  refresh: (bridge: PrintBridge | undefined = getDesktopBridge()?.print): Promise<PrintState | null> => {
    if (!bridge) return Promise.resolve(null);
    loading ??= bridge
      .state()
      .then((state) => {
        printStateStore.set(state);
        return state;
      })
      .catch(() => null)
      .finally(() => {
        loading = null;
      });
    return loading;
  },
};

/** The print state; `load` asks the main process once when nothing is known yet. */
export function usePrintState(load = false): PrintState | null {
  const state = useSyncExternalStore(printStateStore.subscribe, printStateStore.get, printStateStore.get);
  useEffect(() => {
    if (load && printStateStore.get() === null) void printStateStore.refresh();
  }, [load]);
  return state;
}

/** The program "3D drucken" opens the file in, or null. */
export function chosenSlicer(state: PrintState | null): PrintState["slicers"][number] | null {
  if (!state || state.chosen === null) return null;
  return state.slicers.find((s) => s.id === state.chosen) ?? null;
}
