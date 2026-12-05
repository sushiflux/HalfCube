// The tag next to the pointer while a selection is dragged: it keeps inside the view and wraps a long result instead of overflowing.
import { describe, expect, it } from "vitest";
import { TAG_MAX_WIDTH, tagPlacement } from "../../../app/src/screens/main/select-region-model.ts";

const view = { width: 1000, height: 600 };

describe("tagPlacement", () => {
  it("sits right of and below the pointer with the full width where there is room", () => {
    expect(tagPlacement([200, 200], view, 14)).toEqual({ anchorRight: false, anchorBottom: false, maxWidth: TAG_MAX_WIDTH });
  });

  it("moves left of the pointer near the right edge, with the room of that side", () => {
    const p = tagPlacement([900, 200], view, 14);
    expect(p.anchorRight).toBe(true);
    expect(p.maxWidth).toBe(TAG_MAX_WIDTH);
  });

  it("moves above the pointer near the bottom edge", () => {
    expect(tagPlacement([200, 560], view, 14).anchorBottom).toBe(true);
    expect(tagPlacement([200, 400], view, 14).anchorBottom).toBe(false);
  });

  it("in a narrow view the tag takes the side with more room and is as wide as that room: the text wraps, nothing leaves the view", () => {
    const narrow = { width: 500, height: 600 };
    // Right of the pointer at x = 100 there are 500 - 100 - 14 - 8 = 378 px, left of it 78: right is the bigger side.
    expect(tagPlacement([100, 200], narrow, 14)).toMatchObject({ anchorRight: false, maxWidth: 378 });
    // At x = 400 it is the other way round (left 378 px, right 78 px).
    expect(tagPlacement([400, 200], narrow, 14)).toMatchObject({ anchorRight: true, maxWidth: 378 });
  });

  it("never gets narrower than 120 px and answers sensibly before the view is measured", () => {
    expect(tagPlacement([20, 20], { width: 100, height: 100 }, 14).maxWidth).toBe(120);
    expect(tagPlacement([20, 20], { width: 0, height: 0 }, 14)).toEqual({ anchorRight: false, anchorBottom: false, maxWidth: TAG_MAX_WIDTH });
  });
});
