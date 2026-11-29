// What the error boundary does before the crash page shows: tell the program that the page crashed (the main process then stops
// asking this page questions and keeps its autosave entries). A failing hook must never hide the crash page, so its error is
// only logged.
export function runCrashHook(hook: (() => void) | undefined, log: (error: unknown) => void): void {
  try {
    hook?.();
  } catch (error) {
    log(error);
  }
}
