// Problems of the settings file the user has to hear about (HC-SETTINGS-001 and -002, settings-bridge.ts), waiting until the window can
// show them (App.tsx, after the loading screen and the welcome screen). Each code is shown at most once per page: a full disk would
// otherwise bring the notice back with every changed setting.
import type { SettingsProblem } from "./settings-bridge.ts";

interface Pending {
  problem: SettingsProblem;
  /** Called once the notice was shown (the start problem: tells the main process). */
  onShown?: () => void;
}

const queue: Pending[] = [];
const reported = new Set<string>();
const listeners = new Set<() => void>();

export function reportSettingsProblem(problem: SettingsProblem, onShown?: () => void): void {
  if (reported.has(problem.code)) return;
  reported.add(problem.code);
  queue.push({ problem, onShown });
  for (const listener of [...listeners]) listener();
}

/** Takes the problems that wait for a notice; the caller shows them and calls `onShown`. */
export function takeSettingsProblems(): Pending[] {
  return queue.splice(0, queue.length);
}

export function subscribeSettingsProblems(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** For the unit tests: forget everything reported so far. */
export function resetSettingsProblemsForTests(): void {
  queue.length = 0;
  reported.clear();
}
