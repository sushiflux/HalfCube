// Watches the overlays of a work area (the nodes that match a selector, e.g. `[data-overlay]`) and calls back once per frame when one
// comes, goes, changes its attributes or changes its size. The camera's events do not cover this: an overlay can vanish with no camera
// move, and whatever keeps clear of the overlays (the axis tags) has to be placed again then. Nothing runs per frame by itself; the
// observers fire only on a real change, and many changes in one frame give one call. The browser classes are injectable for tests.

/** The part of a DOM node the watcher reads. */
export interface WatchNode {
  closest?(selector: string): unknown;
  matches?(selector: string): boolean;
  querySelector?(selector: string): unknown;
  contains?(other: unknown): boolean;
}

export interface WatchRecord {
  type: string;
  target: unknown;
  addedNodes: ArrayLike<unknown>;
  removedNodes: ArrayLike<unknown>;
}

export interface WatchScope {
  querySelectorAll(selector: string): ArrayLike<unknown>;
}

export interface WatchEnv {
  MutationObserver: new (cb: (records: WatchRecord[]) => void) => { observe(target: unknown, init: object): void; disconnect(): void };
  ResizeObserver: new (cb: () => void) => { observe(target: unknown): void; unobserve(target: unknown): void; disconnect(): void };
  requestAnimationFrame(cb: () => void): number;
  cancelAnimationFrame(id: number): void;
}

export interface OverlayWatchOptions {
  scope: WatchScope & WatchNode;
  selector: string;
  /** Changes inside this node (the watcher's own layer) are ignored, so placing the tags cannot trigger itself. */
  ignore?: WatchNode | null;
  onChange: () => void;
  env?: WatchEnv;
}

const asNode = (value: unknown): WatchNode => (value ?? {});

function touchesOverlay(node: unknown, selector: string): boolean {
  const n = asNode(node);
  return Boolean(n.matches?.(selector) || n.closest?.(selector) || n.querySelector?.(selector));
}

/** True when a mutation record concerns an overlay (or something that contains or sits inside one). */
export function recordTouchesOverlay(record: WatchRecord, selector: string, ignore?: WatchNode | null): boolean {
  if (ignore?.contains?.(record.target)) return false;
  if (touchesOverlay(record.target, selector)) return true;
  if (record.type !== "childList") return false;
  return Array.from(record.addedNodes).some((n) => touchesOverlay(n, selector)) || Array.from(record.removedNodes).some((n) => touchesOverlay(n, selector));
}

/** Starts watching; returns the function that stops it. */
export function watchOverlays({ scope, selector, ignore, onChange, env }: OverlayWatchOptions): () => void {
  const e: WatchEnv = env ?? {
    MutationObserver: globalThis.MutationObserver,
    ResizeObserver: globalThis.ResizeObserver,
    requestAnimationFrame: (cb) => globalThis.requestAnimationFrame(cb),
    cancelAnimationFrame: (id) => globalThis.cancelAnimationFrame(id),
  };
  let frame = 0;
  let stopped = false;
  const schedule = () => {
    if (stopped || frame) return;
    frame = e.requestAnimationFrame(() => {
      frame = 0;
      if (!stopped) onChange();
    });
  };
  const sized = new Set<unknown>();
  const resize = new e.ResizeObserver(schedule);
  // Keep the size observer on exactly the overlays that exist now.
  const syncSized = () => {
    const now = new Set<unknown>(Array.from(scope.querySelectorAll(selector)));
    for (const node of sized) {
      if (!now.has(node)) {
        resize.unobserve(node);
        sized.delete(node);
      }
    }
    for (const node of now) {
      if (!sized.has(node)) {
        resize.observe(node);
        sized.add(node);
      }
    }
  };
  const mutations = new e.MutationObserver((records) => {
    if (!records.some((r) => recordTouchesOverlay(r, selector, ignore))) return;
    syncSized();
    schedule();
  });
  mutations.observe(scope, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "hidden", "data-overlay"] });
  syncSized();
  return () => {
    stopped = true;
    if (frame) e.cancelAnimationFrame(frame);
    frame = 0;
    mutations.disconnect();
    resize.disconnect();
    sized.clear();
  };
}
