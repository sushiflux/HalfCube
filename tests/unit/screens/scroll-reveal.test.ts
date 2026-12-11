// Where a list scrolls to show a row that lies outside its visible part: not flush at the edge under a sticky head, but with its neighbours around it.
import { describe, expect, it } from "vitest";
import { scrollToReveal } from "../../../app/src/screens/main/scroll-reveal.ts";

const view = { viewHeight: 300, headHeight: 36 };

describe("scrollToReveal", () => {
  it("leaves a row that is wholly visible alone", () => {
    expect(scrollToReveal({ ...view, rowTop: 100, rowHeight: 46, scrollTop: 0 })).toBeNull();
    expect(scrollToReveal({ ...view, rowTop: 336 - 46, rowHeight: 46, scrollTop: 100 })).toBeNull();
  });
  it("counts a row under the sticky head as hidden", () => {
    expect(scrollToReveal({ ...view, rowTop: 110, rowHeight: 46, scrollTop: 100 })).not.toBeNull();
  });
  it("puts a row above the visible part in the middle of what the head leaves free", () => {
    // Free part: 264 px under the head; the row's middle (23 px into it) lands 132 px below the head.
    expect(scrollToReveal({ ...view, rowTop: 400, rowHeight: 46, scrollTop: 800 })).toBe(400 + 23 - 36 - 132);
  });
  it("puts a row below the visible part in the middle, too, and never scrolls above the top", () => {
    expect(scrollToReveal({ ...view, rowTop: 900, rowHeight: 46, scrollTop: 0 })).toBe(900 + 23 - 36 - 132);
    expect(scrollToReveal({ ...view, rowTop: 10, rowHeight: 46, scrollTop: 50 })).toBe(0);
  });
});
