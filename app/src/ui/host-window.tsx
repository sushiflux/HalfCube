// The window a piece of the UI is drawn in. Almost everything lives in the main window, but a panel in its own window (roadmap 1.3,
// stage 2) is drawn from the same page into another window (a React portal into a window the page opened). Menus and popovers that open
// from such a panel must open in that window, measure against it and listen to its events; they ask for it here. Outside a panel window
// this is the page's own window.
//
// Elements of another window have that window's constructors, so `x instanceof HTMLElement` is false for them: code that may see them uses
// isHtmlElement and friends below instead.
import { createContext, useContext, type ReactNode } from "react";

const HostWindowContext = createContext<Window | null>(null);

/** The window the calling component is drawn in (`override` wins, e.g. the window a menu was opened from). */
export function useHostWindow(override?: Window | null): Window {
  const fromContext = useContext(HostWindowContext);
  // Without a window (the server-side rendering of unit tests) this is undefined; no effect or handler runs there.
  return override ?? fromContext ?? (globalThis as { window?: Window }).window!;
}

/** Draws `children` as belonging to `host` (null or undefined: the window around, nothing changes). */
export function HostWindowProvider({ host, children }: { host: Window | null | undefined; children: ReactNode }) {
  if (!host) return <>{children}</>;
  return <HostWindowContext.Provider value={host}>{children}</HostWindowContext.Provider>;
}

/** The window an event target or node belongs to (its document's window), or undefined. */
export function windowOf(target: EventTarget | null | undefined): Window | undefined {
  const node = target as Node | null | undefined;
  return node?.ownerDocument?.defaultView ?? undefined;
}

/** An element of any window (not only of the page's own window). */
export function isElement(value: unknown): value is Element {
  return typeof value === "object" && value !== null && (value as Node).nodeType === 1 && typeof (value as Element).closest === "function";
}

/** An HTML element of any window. */
export function isHtmlElement(value: unknown): value is HTMLElement {
  return isElement(value) && "focus" in value && "dataset" in value;
}
