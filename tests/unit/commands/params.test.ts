// Parameter types of the commands: quantities as text (document unit) or { value, unit }, points, objects and arrays.
import { describe, expect, it } from "vitest";
import { param } from "../../../app/src/commands/index.ts";

const mmDoc = { settings: { lengthUnit: "mm" as const } };
const cmDoc = { settings: { lengthUnit: "cm" as const } };

describe("quantities", () => {
  const length = param.quantity("length", { sign: "positive" });

  it("reads text with the document unit and explicit units in text or as an object", () => {
    expect(length.parse("40", mmDoc, "d")).toEqual({ ok: true, value: { value: 40, unit: "mm" } });
    expect(length.parse("4", cmDoc, "d")).toEqual({ ok: true, value: { value: 40, unit: "mm" } });
    expect(length.parse("1,5 in", cmDoc, "d")).toEqual({ ok: true, value: { value: 38.1, unit: "mm" } });
    expect(length.parse({ value: 2, unit: "ft" }, mmDoc, "d")).toEqual({ ok: true, value: { value: 609.6, unit: "mm" } });
    expect(param.quantity("angle").parse({ value: 30, unit: "deg" }, mmDoc, "a")).toEqual({ ok: true, value: { value: 30, unit: "deg" } });
  });

  it("names the error code the input field would show", () => {
    expect(length.parse("30°", mmDoc, "d")).toMatchObject({ ok: false, issues: [{ path: "d", code: "wrongUnit" }] });
    expect(length.parse("-5", mmDoc, "d")).toMatchObject({ ok: false, issues: [{ code: "notPositive" }] });
    expect(length.parse({ value: 5, unit: "yd" }, mmDoc, "d")).toMatchObject({ ok: false, issues: [{ path: "d.unit", code: "unknownUnit" }] });
    expect(length.parse({ value: "5", unit: "mm" }, mmDoc, "d")).toMatchObject({ ok: false, issues: [{ path: "d.value" }] });
    expect(length.parse({ value: 5, unit: "mm", extra: 1 }, mmDoc, "d")).toMatchObject({ ok: false, issues: [{ path: "d.extra" }] });
    expect(length.parse(5, mmDoc, "d")).toMatchObject({ ok: false });
  });
});

describe("points and structures", () => {
  const point = param.point();

  it("accepts the three point forms and refuses anything else", () => {
    expect(point.parse({ x: 1, y: 2 }, mmDoc, "p")).toEqual({ ok: true, value: { x: 1, y: 2 } });
    expect(point.parse({ snap: "@origin" }, mmDoc, "p")).toEqual({ ok: true, value: { snap: "@origin" } });
    expect(point.parse({ x: 1, y: 2, onCurve: "l3" }, mmDoc, "p")).toEqual({ ok: true, value: { x: 1, y: 2, onCurve: "l3" } });
    // A point on two curves (the imagined sharp corner of a rounded corner).
    expect(point.parse({ x: 1, y: 2, onCurve: "l3", alsoOnCurve: "l4" }, mmDoc, "p")).toEqual({ ok: true, value: { x: 1, y: 2, onCurve: "l3", alsoOnCurve: "l4" } });
    expect(point.parse({ x: 1, y: 2, onCurve: "l3", alsoOnCurve: "" }, mmDoc, "p")).toMatchObject({ ok: false, issues: [{ path: "p.alsoOnCurve" }] });
    expect(point.parse({ x: 1 }, mmDoc, "p")).toMatchObject({ ok: false, issues: [{ path: "p.y" }] });
    expect(point.parse({ x: Number.NaN, y: 0 }, mmDoc, "p")).toMatchObject({ ok: false, issues: [{ path: "p.x" }] });
    expect(point.parse({ snap: "p1", x: 0 }, mmDoc, "p")).toMatchObject({ ok: false, issues: [{ path: "p.x" }] });
  });

  it("checks array lengths and reports every bad entry", () => {
    const refs = param.array(param.string({ minLength: 1 }), { minItems: 1, maxItems: 2 });
    expect(refs.parse([], mmDoc, "refs")).toMatchObject({ ok: false });
    expect(refs.parse(["a", "b", "c"], mmDoc, "refs")).toMatchObject({ ok: false });
    expect(refs.parse(["", 3], mmDoc, "refs")).toMatchObject({ ok: false, issues: [{ path: "refs.0" }, { path: "refs.1" }] });
  });

  it("describes an object as a closed JSON Schema", () => {
    const p = param.object({ a: param.number({ integer: true, min: 0 }), b: param.optional(param.boolean()) });
    expect(p.schema).toEqual({
      type: "object",
      properties: { a: { type: "integer", minimum: 0 }, b: { type: "boolean" } },
      required: ["a"],
      additionalProperties: false,
    });
    expect(p.parse({ a: 1.5 }, mmDoc, "")).toMatchObject({ ok: false, issues: [{ path: "a" }] });
    expect(p.parse({ a: 2 }, mmDoc, "")).toEqual({ ok: true, value: { a: 2 } });
  });

  it("refuses objects with a prototype other than Object (class instances, Maps)", () => {
    expect(param.object({}).parse(new Map(), mmDoc, "")).toMatchObject({ ok: false });
  });
});
