// The row "Cut face" of the legends: shown exactly while a visible section closes its cut.
import { describe, expect, it } from "vitest";
import { cutFacesShown } from "../../../app/src/analyses/common/CutFaceRow.tsx";

const doc = (analyses: unknown[] | undefined) => ({ analyses }) as Parameters<typeof cutFacesShown>[0];

describe("cutFacesShown", () => {
  it("is on for a visible section with closed cuts", () => {
    expect(cutFacesShown(doc([{ kind: "accessibility", visible: true }, { kind: "section", visible: true, showCap: true }]))).toBe(true);
  });
  it("is off without a section, with a hidden one, or with open cuts", () => {
    expect(cutFacesShown(doc(undefined))).toBe(false);
    expect(cutFacesShown(doc([{ kind: "draft", visible: true }]))).toBe(false);
    expect(cutFacesShown(doc([{ kind: "section", visible: false, showCap: true }]))).toBe(false);
    expect(cutFacesShown(doc([{ kind: "section", visible: true, showCap: false }]))).toBe(false);
  });
});
