// The two names of a part of a body (BodyFace, BodyEdge): the one a new reference stores, and whether a stored name stands for a part.
import { describe, expect, it } from "vitest";
import { isNamedBy, referenceName } from "../../../app/src/model/reference-names.ts";

describe("referenceName", () => {
  it("is the reference name where the engine gives one, else the persistent name", () => {
    expect(referenceName({ name: "f2:end#1", refName: "f2:end" })).toBe("f2:end");
    expect(referenceName({ name: "f2:end" })).toBe("f2:end");
    expect(referenceName({ name: "f2:side:l1#2" })).toBe("f2:side:l1#2");
  });
});

describe("isNamedBy", () => {
  const piece = { name: "f2:end#1", refName: "f2:end" };

  it("a stored name stands for the part when it is its persistent name or its reference name", () => {
    expect(isNamedBy(piece, "f2:end#1")).toBe(true);
    expect(isNamedBy(piece, "f2:end")).toBe(true);
    expect(isNamedBy({ name: "f2:end" }, "f2:end")).toBe(true);
  });

  it("nothing else does: no other piece number, no prefix, no part of another step", () => {
    expect(isNamedBy(piece, "f2:end#2")).toBe(false);
    expect(isNamedBy(piece, "f2:en")).toBe(false);
    expect(isNamedBy(piece, "f3:end")).toBe(false);
    expect(isNamedBy({ name: "f2:end" }, "f2:end#1")).toBe(false);
    expect(isNamedBy({ name: "f2:end" }, "")).toBe(false);
  });
});
