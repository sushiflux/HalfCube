// The store behind a "Zurück zu ..." control over the 3D view (ViewBack.tsx): a dialog that sends the user to a place of the window (the parameter dialog to a dimension, the
// list of broken references to a step) closes and keeps what the user came from here, so the control can open the dialog again with the same row. It lives outside the
// components, so the dialog's host sets it and the view area shows it. One store per dialog.

export interface BackStore<T> {
  readonly get: () => T | null;
  readonly set: (jump: T | null) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

export function createBackStore<T>(): BackStore<T> {
  let current: T | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (jump) => {
      if (jump === current) return;
      current = jump;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
