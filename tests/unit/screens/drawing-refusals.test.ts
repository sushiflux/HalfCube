// When a refusal about the sheet goes away: with the next thing that is started, not with reading or copying it.
import { describe, expect, it } from "vitest";
import { startsSomething } from "../../../app/src/screens/main/drawing/edit/refusals.ts";

const press = (key: string, more: { ctrlKey?: boolean; repeat?: boolean } = {}) => ({ type: "keydown", key, ...more });

describe("a refusal goes away when the next thing is started", () => {
  it("with a click or a key", () => {
    const events = [{ type: "pointerdown", button: 0 }, { type: "pointerdown", button: 2 }, press("Enter"), press("Escape"), press("k"), press("ArrowUp"), press("z", { ctrlKey: true })];
    expect(events.filter((e) => !startsSomething(e, false))).toEqual([]);
  });

  it("not while it is read, copied or the sheet is only moved, and not by the held key that brought it", () => {
    const events = [{ type: "pointerdown", button: 1 }, press("Control"), press("Shift"), press("Tab"), press("c", { ctrlKey: true }), press("A", { ctrlKey: true }), press("Enter", { repeat: true })];
    expect(events.filter((e) => startsSomething(e, false))).toEqual([]);
    expect(startsSomething({ type: "pointerdown", button: 0 }, true)).toBe(false);
    expect(startsSomething(press("Enter"), true)).toBe(false);
  });
});
