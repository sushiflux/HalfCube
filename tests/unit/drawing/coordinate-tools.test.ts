// The picking of the tools that count from an origin, and the words for a kept template.
import { describe, expect, it } from "vitest";
import type { DrawingAnchor } from "../../../app/src/document/types.ts";
import type { SheetTemplate } from "../../../app/src/drawing/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { originDone, originWith, targetAt, type Target, type TargetKind } from "../../../app/src/screens/main/drawing/coordinates/pick.ts";
import { templateWords } from "../../../app/src/screens/main/drawing/sheet-setup/template-words.ts";

const target = (kind: TargetKind, x: number, y: number, more: Partial<Target> = {}): Target => ({ key: `${kind}:${x}:${y}`, kind, view: "v1", anchor: {} as DrawingAnchor, x, y, ...more });

describe("what a click takes", () => {
  const corner = target("corner", 0, 0);
  const small = target("circle", 20, 20, { r: 3 });
  const big = target("circle", 20, 20, { r: 10 });
  const upright = target("upright", 0, 30, { from: { x: 0, y: 0 }, to: { x: 0, y: 60 } });
  const all = [upright, big, small, corner];

  it("takes a corner before the edge that ends there", () => {
    expect(targetAt(all, { x: 0.5, y: 0.5 }, 2)).toBe(corner);
    expect(targetAt(all, { x: 0.5, y: 30 }, 2)).toBe(upright);
  });
  it("takes the ring that is nearest, inside the smallest circle around the point", () => {
    expect(targetAt(all, { x: 30, y: 20 }, 2)).toBe(big);
    expect(targetAt(all, { x: 20, y: 20 }, 2)).toBe(small);
    expect(targetAt(all, { x: 26, y: 20 }, 1)).toBe(big);
  });
  it("takes nothing away from everything", () => {
    expect(targetAt(all, { x: 100, y: 100 }, 2)).toBeUndefined();
  });
});

describe("the origin", () => {
  const corner = target("corner", 0, 0), upright = target("upright", 0, 5), level = target("level", 5, 0), other = target("level", 5, 0, { view: "v2" });

  it("is one corner or one circle", () => {
    expect(originDone(originWith([], corner))).toBe(true);
    expect(originDone(originWith([], target("circle", 1, 1, { r: 2 })))).toBe(true);
  });
  it("is an upright and a level edge of one view", () => {
    const one = originWith([], upright);
    expect(originDone(one)).toBe(false);
    expect(originWith(one, level)).toEqual([upright, level]);
    expect(originWith(one, other)).toEqual([other]);
    expect(originWith(one, corner)).toEqual([corner]);
  });
});

describe("what a kept template holds", () => {
  const t: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
  const plain: SheetTemplate = { paper: "A3", landscape: true, notes: [], way: "base", title: {} };

  it("names the paper alone for a plain sheet", () => {
    expect(templateWords(t, true, plain)).toBe("A3 quer");
  });
  it("adds what differs", () => {
    expect(templateWords(t, true, { ...plain, landscape: false, zones: true, way: "chain", notes: ["a"], title: { general: { kind: "iso2768_1989", grade: "m" }, mass: true } })).toBe("A3 hoch, mit Feldern, ISO 2768-1 m, mit Masse, Kettenmaße, 1 Notiz");
    expect(templateWords(t, true, { ...plain, title: { general: { kind: "value", value: 0.5 } }, notes: ["a", "b"] })).toBe("A3 quer, ±0,5 mm, 2 Notizen");
  });
});
