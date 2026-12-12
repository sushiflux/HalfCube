// Recording a key on the settings page "Tastatur": while a row waits for its key, the next key press belongs to the page and to nothing else. One
// listener on the window in the capture phase, added before any other key handler of the program (main.tsx calls installKeyRecording before the
// app renders), so it runs first and stops the event there: no command starts, Esc does not close the dialog, Space does not press the button,
// the see-through key does not switch, and the sketch, the digit keys, Ctrl+Z and the rest never see the key.
//
// The keyup (and the old keypress) of a key whose keydown was taken is taken too, also when it arrives after the recording ended: a button with
// the focus would otherwise be pressed by the keyup of Space or Enter.

export type KeyRecorder = (event: KeyboardEvent) => void;

let recorder: KeyRecorder | null = null;
const taken = new Set<string>();
let installed: Window | null = null;

const nameOf = (event: KeyboardEvent): string => event.code || event.key;

function onKeyDown(event: KeyboardEvent): void {
  if (!recorder) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  taken.add(nameOf(event));
  recorder(event);
}

function onKeyUpOrPress(event: KeyboardEvent): void {
  const name = nameOf(event);
  if (!recorder && !taken.has(name)) return;
  if (event.type === "keyup") taken.delete(name);
  event.preventDefault();
  event.stopImmediatePropagation();
}

/** Adds the listeners to the window, once. */
export function installKeyRecording(win: Window): void {
  if (installed === win) return;
  installed = win;
  win.addEventListener("keydown", onKeyDown, { capture: true });
  win.addEventListener("keyup", onKeyUpOrPress, { capture: true });
  win.addEventListener("keypress", onKeyUpOrPress, { capture: true });
}

/** Hands every key press to `onKey` until the returned function is called (or another recording starts). */
export function recordKeys(onKey: KeyRecorder): () => void {
  recorder = onKey;
  return () => {
    if (recorder === onKey) recorder = null;
  };
}

/** Whether a recording is running (key handlers of the program never see a key then; the settings page shows it). */
export const isRecordingKeys = (): boolean => recorder !== null;
