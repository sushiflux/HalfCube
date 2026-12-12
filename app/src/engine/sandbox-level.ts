// The sandbox level of this window's engine, as the desktop's main process reports it on the engine port (bridge.ts,
// { kind: "sandbox" }). One engine per window, so one value per page. null: no report (the engine runs without the
// Windows sandbox launcher: other platforms, or a development run with HALFCUBE_ENGINE_SANDBOX=0).
//
// Only the weakest level reported in this program run is kept. The launcher never starts the engine weaker after it ran,
// so a later start at a stronger level is the normal case; but the engine shares its error output with the launcher and could
// write a line that names a stronger level, so a weaker level, once seen, stays shown until the program is closed.
import { CONTAINED_SANDBOX_LEVELS } from "./bridge.ts";

export interface SandboxLevel {
  /** "lpac", "appcontainer", "low-integrity", "job-only", or a name the program does not know. */
  level: string;
  /** True for the two AppContainer levels: the engine can neither read nor write the user's files. */
  contained: boolean;
}

const ORDER = ["lpac", "appcontainer", "low-integrity", "job-only"];

/** Rank from strongest (0) to weakest; an unknown name counts as weaker than every known one. */
function rank(level: string): number {
  const i = ORDER.indexOf(level);
  return i < 0 ? ORDER.length : i;
}

export function sandboxLevel(level: string): SandboxLevel {
  return { level, contained: CONTAINED_SANDBOX_LEVELS.includes(level) };
}

type Listener = () => void;

export interface SandboxLevelStore {
  get: () => SandboxLevel | null;
  subscribe: (listener: Listener) => () => void;
  /** A report of the main process; keeps the weakest level seen. */
  report: (level: string) => void;
}

export function createSandboxLevelStore(): SandboxLevelStore {
  let current: SandboxLevel | null = null;
  const listeners = new Set<Listener>();
  return {
    get: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    report: (level) => {
      if (current !== null && rank(level) <= rank(current.level)) return;
      current = sandboxLevel(level);
      for (const l of listeners) l();
    },
  };
}

/** The one store of this window. */
export const sandboxLevelStore = createSandboxLevelStore();
