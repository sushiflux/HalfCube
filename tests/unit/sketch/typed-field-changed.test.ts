// A field that was opened with a text (editing a pattern) knows whether it was changed since (typed-fields.ts, baseline and isChanged).
import { describe, expect, it } from "vitest";
import { TypedFields } from "../../../app/src/screens/sketch/typed-fields.ts";

describe("changed fields", () => {
  const make = () => {
    const f = new TypedFields<"spacing" | "count">([
      { id: "spacing", kind: "length", sign: "positive" },
      { id: "count", kind: "count", rule: { min: 2, max: 500, word: "places" } },
    ]);
    f.baseline.set("spacing", "20 mm");
    return f;
  };

  it("is changed only when the text differs from the one the field was opened with", () => {
    const f = make();
    f.setText("spacing", "20 mm");
    expect(f.isChanged("spacing")).toBe(false);
    f.setText("spacing", "25");
    expect(f.isChanged("spacing")).toBe(true);
    f.setText("spacing", "20 mm");
    expect(f.isChanged("spacing")).toBe(false);
  });

  it("an emptied field, a field without a baseline and a field never typed into are not changed", () => {
    const f = make();
    f.setText("spacing", "");
    expect(f.isChanged("spacing")).toBe(false);
    f.setText("count", "5");
    expect(f.isChanged("count")).toBe(false);
    f.close();
    expect(f.isChanged("spacing")).toBe(false);
  });
});
