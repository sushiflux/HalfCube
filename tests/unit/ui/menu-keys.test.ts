// The keys of our own menus: Left and Right in a menu of several columns (pure functions).
import { describe, expect, it } from "vitest";
import { menuColumnStep } from "../../../app/src/ui/menu-keys.ts";

describe("Left and Right in a menu of columns", () => {
  const col = (ys: number[], disabled: number[] = []) => ys.map((y, i) => ({ y, disabled: disabled.includes(i) }));
  const two = [col([10, 42, 74, 106]), col([10, 42, 74])];

  it("takes the entry of the next column that is nearest to the row, and goes round at the ends", () => {
    expect(menuColumnStep(two, 0, 42, 1)).toEqual({ column: 1, index: 1 });
    expect(menuColumnStep(two, 0, 106, 1)).toEqual({ column: 1, index: 2 });
    expect(menuColumnStep(two, 1, 74, -1)).toEqual({ column: 0, index: 2 });
    expect(menuColumnStep(two, 1, 42, 1)).toEqual({ column: 0, index: 1 });
    expect(menuColumnStep(two, 0, 42, -1)).toEqual({ column: 1, index: 1 });
  });

  it("skips entries that cannot be taken, and a column that has none", () => {
    expect(menuColumnStep([col([10, 42, 74]), col([10, 42, 74], [1])], 0, 42, 1)).toEqual({ column: 1, index: 0 });
    const three = [col([10, 42]), col([10, 42], [0, 1]), col([10, 42])];
    expect(menuColumnStep(three, 0, 42, 1)).toEqual({ column: 2, index: 1 });
    expect(menuColumnStep(three, 2, 10, 1)).toEqual({ column: 0, index: 0 });
  });

  it("does nothing in a menu of one column, or when no other column has an entry to take", () => {
    expect(menuColumnStep([col([10, 42])], 0, 10, 1)).toBeNull();
    expect(menuColumnStep([col([10]), col([10, 42], [0, 1])], 0, 10, 1)).toBeNull();
  });
});
