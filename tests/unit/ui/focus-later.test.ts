import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { focusLater } from "../../../app/src/ui/focus-later.ts";

describe("giving the focus back after the page was drawn", () => {
  let frames: FrameRequestCallback[] = [];
  let page: { activeElement: unknown };
  const frame = () => {
    const now = frames;
    frames = [];
    for (const f of now) f(0);
  };
  /** An element that knows whether it takes text and tells the page when it gets the focus. */
  const element = (text: boolean) => {
    const el = { matches: () => text, focus: () => (page.activeElement = el) };
    return el;
  };
  const row = element(false);
  const old = element(true);
  const give = (count?: number) => focusLater(() => row as unknown as HTMLElement, count);

  beforeEach(() => {
    frames = [];
    page = { activeElement: old };
    vi.stubGlobal("document", page);
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("focuses the row after the field closed", () => {
    give();
    page.activeElement = element(false);
    frame();
    expect(page.activeElement).toBe(row);
  });

  it("focuses the row also while the closing field still has the focus", () => {
    give();
    frame();
    expect(page.activeElement).toBe(row);
  });

  it("leaves the focus in a field that was opened meanwhile", () => {
    const opened = element(true);
    give();
    page.activeElement = opened;
    frame();
    expect(page.activeElement).toBe(opened);
  });

  it("waits the frames it was told", () => {
    give(2);
    frame();
    expect(page.activeElement).toBe(old);
    frame();
    expect(page.activeElement).toBe(row);
  });

  it("does without the element when it is gone", () => {
    focusLater(() => null);
    expect(frame).not.toThrow();
  });
});
