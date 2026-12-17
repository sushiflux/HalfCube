// The stored place of the parameter window: two numbers, and never outside the view.
import { describe, expect, it } from "vitest";
import { formatWindowPlace, movedPlace, parseWindowPlace } from "../../../app/src/screens/main/parameters-window-place.ts";

describe("the place of the window", () => {
  it("is stored as two numbers and stays inside the view", () => {
    expect(parseWindowPlace(formatWindowPlace({ left: 12, top: 340 }))).toEqual({ left: 12, top: 340 });
    for (const bad of [undefined, "", "1", "-1,2", "a,b", "1,2,3"]) expect(parseWindowPlace(bad)).toBeNull();
    const area = { width: 1000, height: 700 };
    expect(movedPlace({ left: -20, top: -5 }, 480, area)).toEqual({ left: 0, top: 0 });
    expect(movedPlace({ left: 900, top: 900 }, 480, area)).toEqual({ left: 520, top: 394 });
    expect(movedPlace({ left: 50, top: 50 }, 480, { width: 300, height: 200 })).toEqual({ left: 0, top: 0 });
  });
});
