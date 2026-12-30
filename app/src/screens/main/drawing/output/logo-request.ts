// "Open the logo window of this drawing": said by the context menu of a drawing (and whoever else wants to), heard by the host that stands in the drawing
// workspace (OutputButton). The wish waits until the host is there.
let wanted: string | null = null;
const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of [...listeners]) listener();
};

export function requestDrawingLogo(drawing: string): void {
  wanted = drawing;
  tell();
}

export function clearLogoRequest(): void {
  wanted = null;
  tell();
}

export const logoRequest = (): string | null => wanted;

export function subscribeLogoRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
