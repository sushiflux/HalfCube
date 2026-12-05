// The overlay watcher: one callback per frame when an overlay comes, goes or changes size; its own layer is ignored; stopping cleans up.
import { describe, expect, it } from "vitest";
import { recordTouchesOverlay, watchOverlays, type WatchEnv, type WatchRecord } from "../../../app/src/viewport/overlay-watch.ts";

const SEL = "[data-overlay]";
const overlay = { matches: (s: string) => s === SEL };
const plain = { matches: () => false };

function makeEnv() {
  const frames: Array<() => void> = [];
  const state = { mutationCb: null as null | ((r: WatchRecord[]) => void), resizeCb: null as null | (() => void), observed: new Set<unknown>(), mutationOff: false, resizeOff: false, cancelled: 0 };
  const env: WatchEnv = {
    MutationObserver: class {
      constructor(cb: (r: WatchRecord[]) => void) {
        state.mutationCb = cb;
      }
      observe() {}
      disconnect() {
        state.mutationOff = true;
      }
    },
    ResizeObserver: class {
      constructor(cb: () => void) {
        state.resizeCb = cb;
      }
      observe(n: unknown) {
        state.observed.add(n);
      }
      unobserve(n: unknown) {
        state.observed.delete(n);
      }
      disconnect() {
        state.resizeOff = true;
      }
    },
    requestAnimationFrame: (cb) => frames.push(cb),
    cancelAnimationFrame: () => {
      state.cancelled++;
    },
  };
  return { env, frames, state };
}

describe("recordTouchesOverlay", () => {
  it("sees an added or removed overlay and ignores unrelated nodes and its own layer", () => {
    const rec = (target: unknown, added: unknown[] = [], removed: unknown[] = []): WatchRecord => ({ type: "childList", target, addedNodes: added, removedNodes: removed });
    expect(recordTouchesOverlay(rec(plain, [overlay]), SEL)).toBe(true);
    expect(recordTouchesOverlay(rec(plain, [], [overlay]), SEL)).toBe(true);
    expect(recordTouchesOverlay(rec(plain, [plain]), SEL)).toBe(false);
    const layer = { contains: () => true };
    expect(recordTouchesOverlay(rec(overlay, [overlay]), SEL, layer)).toBe(false);
  });
});

describe("watchOverlays", () => {
  it("calls back once per frame for many changes, and observes the size of present overlays", () => {
    const { env, frames, state } = makeEnv();
    let calls = 0;
    let present: unknown[] = [overlay];
    const stop = watchOverlays({ scope: { querySelectorAll: () => present }, selector: SEL, onChange: () => calls++, env });
    expect(state.observed.has(overlay)).toBe(true);
    const added: WatchRecord = { type: "childList", target: plain, addedNodes: [overlay], removedNodes: [] };
    state.mutationCb!([added]);
    state.mutationCb!([added]);
    expect(frames).toHaveLength(1);
    frames.shift()!();
    expect(calls).toBe(1);
    // The overlay goes: the placement is asked for again with no camera event, and the size observer lets go of it.
    present = [];
    state.mutationCb!([{ type: "childList", target: plain, addedNodes: [], removedNodes: [overlay] }]);
    expect(state.observed.size).toBe(0);
    frames.shift()!();
    expect(calls).toBe(2);
    // A size change of an overlay counts too.
    state.resizeCb!();
    frames.shift()!();
    expect(calls).toBe(3);
    stop();
  });

  it("ignores unrelated mutations and cleans up on stop, also a pending frame", () => {
    const { env, frames, state } = makeEnv();
    let calls = 0;
    const stop = watchOverlays({ scope: { querySelectorAll: () => [] }, selector: SEL, onChange: () => calls++, env });
    state.mutationCb!([{ type: "attributes", target: plain, addedNodes: [], removedNodes: [] }]);
    expect(frames).toHaveLength(0);
    state.mutationCb!([{ type: "attributes", target: overlay, addedNodes: [], removedNodes: [] }]);
    expect(frames).toHaveLength(1);
    stop();
    expect(state.mutationOff && state.resizeOff).toBe(true);
    expect(state.cancelled).toBe(1);
    frames.shift()!();
    expect(calls).toBe(0);
  });
});
