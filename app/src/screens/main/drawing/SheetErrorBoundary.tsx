// Keeps an error while drawing the sheet to the drawing workspace: the rest of the program, and with it the unsaved work, stays. A class component because
// React has no hook for this. It catches render and lifecycle errors only; event handlers and async code need their own handling.
import { Component, type ErrorInfo, type ReactNode } from "react";

/** The code of a sheet that could not be shown, the same as for one that could not be put together. */
export const SHEET_ERROR_CODE = "HC-DRAWING-INTERNAL";

/**
 * The error for the log: its kind and where it was thrown, never its message. What fails while drawing a sheet may quote what is written on it.
 */
export function logSheetError(error: unknown, componentStack?: string): void {
  const name = error instanceof Error ? error.name : typeof error;
  const frames = error instanceof Error ? (error.stack ?? "").split("\n").filter((line) => /^\s+at /.test(line)) : [];
  console.error([`${SHEET_ERROR_CODE} the sheet could not be drawn (${name})`, ...frames, componentStack?.trim() ?? ""].filter(Boolean).join("\n"));
}

export interface SheetErrorBoundaryProps {
  /** The drawing that is shown: another one is tried again. */
  drawing: string | null;
  /** What is drawn: a new scene is tried again. */
  scene: unknown;
  /** What stands there instead; `again` draws the sheet once more. */
  fallback: (error: Error, again: () => void) => ReactNode;
  children?: ReactNode;
}

interface State {
  error: Error | null;
}

export class SheetErrorBoundary extends Component<SheetErrorBoundaryProps, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    logSheetError(error, info.componentStack ?? undefined);
  }

  override componentDidUpdate(before: SheetErrorBoundaryProps, was: State): void {
    // Not in the pass that caught the error: what changed then is what may have caused it.
    if (this.state.error === null || was.error === null) return;
    if (before.drawing !== this.props.drawing || before.scene !== this.props.scene) this.again();
  }

  private readonly again = (): void => this.setState({ error: null });

  override render(): ReactNode {
    return this.state.error ? this.props.fallback(this.state.error, this.again) : this.props.children;
  }
}
