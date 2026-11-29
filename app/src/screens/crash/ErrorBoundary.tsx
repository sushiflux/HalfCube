import { Component, type ErrorInfo, type ReactNode } from "react";
import { CrashPage } from "./CrashPage.tsx";
import { runCrashHook } from "./crash-hook.ts";

interface State {
  error: Error | null;
  componentStack: string | undefined;
}

function toError(value: unknown): Error {
  if (value instanceof Error) return value;
  return new Error(typeof value === "string" ? value : `Non-error value thrown: ${safeString(value)}`);
}

function safeString(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}

/**
 * Wraps the app root: instead of a white page, the crash page. A class component because React has no hook for this.
 * It catches render and lifecycle errors only; event handlers and async code need their own handling.
 */
export interface ErrorBoundaryProps {
  children: ReactNode;
  /**
   * Called once when the boundary catches an error, before the crash page shows. The program uses it to tell the main process
   * that this page can no longer answer questions (closing the window must not wait for a dialog that no longer exists).
   * A failure inside it is ignored: the crash page must always appear.
   */
  onCrash?: () => void;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, State> {
  override state: State = { error: null, componentStack: undefined };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: toError(error) };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    runCrashHook(this.props.onCrash, (hookError) => console.error(hookError));
    this.setState({ error: toError(error), componentStack: info.componentStack ?? undefined });
    console.error(error);
  }

  override render(): ReactNode {
    if (this.state.error) return <CrashPage error={this.state.error} componentStack={this.state.componentStack} />;
    return this.props.children;
  }
}
