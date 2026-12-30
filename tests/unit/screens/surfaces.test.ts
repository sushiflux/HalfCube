// The surfaces beside the model, without a window: the sections of the tiles, the steps and texts of the pattern values, the geometry of the handle, and the markup.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import type { Appearance, DocumentSettings, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { shippedLibrary } from "../../../app/src/materials/shipped.ts";
import { shippedSurfaces } from "../../../app/src/materials/shipped-surfaces.ts";
import { boxAt, boxOn, covers, facingSide, liesOn, outline, pointIn, repeatsFor, repeatsOn, sidesOf, sizeFromCorner, turnFrom } from "../../../app/src/screens/main/surfaces/handle-geometry.ts";
import { nice, patternText, readPattern, sizeScale, startSettings, turned } from "../../../app/src/screens/main/surfaces/pattern-model.ts";
import { pictureBall } from "../../../app/src/screens/main/surfaces/picture-ball.ts";
import { toggled, wholeBodies, wholeBody } from "../../../app/src/screens/main/surfaces/whole-body.ts";
import { handlePlaceOf } from "../../../app/src/screens/main/surfaces/surface-target.ts";
import { textureAt } from "../../../app/src/materials/surface-edit.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { marksOf, surfaceSections } from "../../../app/src/screens/main/surfaces/surface-catalogue.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { SurfaceTiles } = await load<{ SurfaceTiles: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/surfaces/SurfaceTiles.tsx");
const { PatternValues } = await load<{ PatternValues: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/surfaces/PatternValues.tsx");
beforeAll(() => i18n.setLanguage("de"));

const mm = { lengthUnit: "mm" } as DocumentSettings, inch = { lengthUnit: "in" } as DocumentSettings;
const picture = { checksum: "c".repeat(64), type: "png", width: 200, height: 100, bytes: 10 } as const;
const oak = { id: "y1", name: "Eiche natur", baseColor: "#aa8855", metalness: 0, roughness: 0.5, source: "library", libraryId: "surface/oaknatural", texture: { color: picture, tileWidth: 300, tileHeight: 150, rotation: 0 } } as Appearance;
const tiles = { ...oak, id: "y2", name: "Fliesen", source: "custom", texture: { color: picture, tileWidth: 100, tileHeight: 50, rotation: 0 } } as Appearance;
delete (tiles as { libraryId?: string }).libraryId;
const brass = { id: "y3", name: "Messing", baseColor: "#c8a23a", metalness: 1, roughness: 0.3, source: "library", libraryId: "brass" } as Appearance;
const doc = { appearances: [oak, tiles, brass], materials: [], components: [] } as unknown as HalfCubeDocument;
const library = shippedLibrary();
const sections = (query = "", kind = "") => surfaceSections(doc, library, { query, kind, language: "de", noneName: "Keine eigene" });

describe("the tiles", () => {
  it("shows what the project uses first, then every shipped surface and every plain look once", () => {
    const all = sections();
    expect(all.map((s) => s.id)).toEqual(["project", ...shippedSurfaces().groups.map((g) => g.key)]);
    expect(all[0]!.tiles.map((x) => x.value)).toEqual(["none", "doc:y1", "doc:y2", "doc:y3"]);
    expect(all.slice(1).flatMap((s) => s.tiles)).toHaveLength(shippedSurfaces().surfaces.length + library.appearances.length);
    expect(all[0]!.tiles.map((x) => x.ball.from)).toEqual(["look", "file", "picture", "look"]);
  });
  it("finds by name, by further words and by kind, with every word of the search", () => {
    expect(sections("eiche hell").flatMap((s) => s.tiles.map((x) => x.name))).toEqual(["Eiche hell"]);
    expect(sections("metall gebürstet").flatMap((s) => s.tiles).length).toBeGreaterThan(3);
    expect(sections("zzz")).toEqual([]);
  });
  it("shows one kind alone", () => expect(sections("", "stone").map((s) => s.id)).toEqual(["stone"]));
  it("marks the copy in the project and the original together", () => {
    expect([...marksOf(doc, "doc:y1")]).toEqual(["doc:y1", "surface:oaknatural"]);
    expect([...marksOf(doc, "doc:y3")]).toEqual(["doc:y3", "lib:brass"]);
    expect([...marksOf(doc, "doc:y2")]).toEqual(["doc:y2"]);
    expect(marksOf(doc, "").size).toBe(0);
  });
  const markup = (props = {}) => renderToStaticMarkup(createElement(SurfaceTiles, { doc, library, pictures: { get: () => null, onReady: () => () => undefined }, marks: new Set(["doc:y2"]), onChoose: () => undefined, onFile: () => undefined, blocked: null, noneTip: "", ...props }));
  it("has one tile per section in the tab order, the chosen one where there is one", () => {
    const html = markup();
    expect(html).toMatch(/aria-checked="true"[^>]*data-testid="appearance-row-doc:y2"/);
    expect(html.match(/tabindex="0" data-surface-tile/g)).toHaveLength(6);
    expect(html).toContain('accept="image/png,image/jpeg"');
  });
  it("has no switch to the net where there is none, as in the browser demo, and no bin on a tile", () => {
    const html = markup();
    expect(html).not.toContain("surfaces-net");
    expect(html).not.toContain("appearance-remove-");
  });
  it("says why nothing can be chosen, on every tile and on the own picture", () => {
    const html = markup({ blocked: "Erst einen Körper oder Flächen wählen." });
    expect(html.match(/aria-disabled="true"/g)).toHaveLength(html.match(/data-surface-tile=""/g)!.length);
  });
});

describe("the values of the pattern", () => {
  const range = { min: 0.1, max: 10_000 };
  it("holds the size at round numbers of the unit, and every key moves it", () => {
    for (const settings of [mm, inch]) {
      const scale = sizeScale(settings, range);
      let at = scale.min, steps = 0;
      while (at < scale.max && steps < 1000) {
        const next = scale.key("ArrowRight", at)!;
        expect(next).toBeGreaterThan(at);
        expect(scale.key("ArrowLeft", next)).toBeLessThan(next);
        at = next;
        steps++;
      }
      expect(steps).toBeLessThan(220);
      expect(scale.at(0)).toBe(scale.min);
      expect(scale.at(1)).toBe(scale.max);
    }
    expect(nice(413.7)).toBe(410);
    expect(sizeScale(mm, range).at(0.5)).toBe(220);
  });
  it("reads and writes lengths in the unit, shares in percent, and refuses what is outside", () => {
    expect(patternText("size", 400, mm, true)).toBe("400");
    expect(readPattern("size", "2", inch, range)).toBeCloseTo(50.8);
    expect(patternText("strength", 0.35, mm, true)).toBe("35");
    expect(readPattern("strength", "35", mm, { min: 0, max: 1 })).toBe(0.35);
    expect(readPattern("rotation", "−45", mm, { min: -360, max: 360 })).toBe(-45);
    expect(["", "abc", "0", "20000"].map((text) => readPattern("size", text, mm, range))).toEqual([null, null, null, null]);
  });
  it("knows how a surface was when it was new", () => {
    expect(startSettings(oak)).toMatchObject({ size: 1000, rotation: 0, strength: 1 });
    expect(startSettings(tiles)).toEqual({ size: 100, rotation: 0, strength: 1, seamless: false });
    expect(startSettings(brass)).toBeNull();
  });
  const markup = (values: unknown, note = "") => renderToStaticMarkup(createElement(PatternValues, { settings: mm, values, sizeRange: range, note, onPreview: () => undefined, onCommit: () => undefined, onReset: null }));
  it("keeps its rows without a pattern and says so; a value that differs is no number", () => {
    const smooth = markup(null, "Diese Oberfläche ist glatt");
    expect(smooth).toContain("Diese Oberfläche ist glatt");
    expect(smooth.match(/role="slider"[^>]*aria-disabled="true"/g)).toHaveLength(3);
    const mixed = markup({ size: undefined, rotation: 10, strength: 1, seamless: false });
    expect(mixed).toContain('aria-valuetext="verschieden"');
    expect(mixed).toContain('value="10"');
  });
});

describe("the handle on the part", () => {
  /** A box from (x, y, z) with the sides w, d, h; two triangles and one face per side. */
  const box = (x: number, y: number, z: number, w: number, d: number, h: number) => {
    const quads = [[[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], [[0, 1, 0], [0, 0, 0], [0, 0, 1], [0, 1, 1]], [[1, 1, 0], [0, 1, 0], [0, 1, 1], [1, 1, 1]], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], [[0, 1, 0], [1, 1, 0], [1, 0, 0], [0, 0, 0]]];
    const positions = quads.flatMap((q) => q.flatMap(([a, b, c]) => [x + a! * w, y + b! * d, z + c! * h]));
    return { positions, indices: quads.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)), triangleFace: quads.flatMap((_, i) => [i, i]) };
  };
  it("finds the middle of each side, of all faces or of some", () => {
    const all = sidesOf(box(10, 20, 30, 40, 10, 60), null);
    expect(all).toHaveLength(6);
    const front = all.find((s) => s.normal[1] === -1)!;
    expect(front.area).toBeCloseTo(2400);
    expect(front.point).toEqual([30, 20, 60]);
    expect(sidesOf(box(0, 0, 0, 1, 1, 1), new Set([4])).map((s) => s.normal)).toEqual([[0, 0, 1]]);
  });
  it("takes the side that shows best and stays there until another is clearly better", () => {
    const sides = sidesOf(box(0, 0, 0, 10, 10, 10), null), towards = (deg: number) => [Math.sin((deg * Math.PI) / 180), -Math.cos((deg * Math.PI) / 180), 0] as const;
    expect(facingSide(sides, towards(10), null)!.normal).toEqual([0, -1, 0]);
    expect(facingSide(sides, towards(50), null)!.normal).toEqual([1, 0, 0]);
    expect(facingSide(sides, towards(50), [0, -1, 0])!.normal).toEqual([0, -1, 0]);
    expect(facingSide(sides, towards(75), [0, -1, 0])!.normal).toEqual([1, 0, 0]);
  });
  it("lays the box on the lines of the pattern, around the place, for one repeat, several and a part of one", () => {
    const lay = { tileWidth: 30, tileHeight: 20, rotation: 25 }, place = [47, -12, 71] as const;
    for (const repeats of [0.25, 1, 4]) {
      const b = boxAt(lay, place, [0, -1, 0], repeats), dot = (p: readonly number[], q: readonly number[]) => p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!;
      const u = dot(b.origin, b.across) / b.width, v = dot(b.origin, b.up) / b.height;
      expect(Math.abs(u - Math.round(u))).toBeLessThan(1e-6);
      expect(Math.abs(v - Math.round(v))).toBeLessThan(1e-6);
      const far = pointIn(b, b.width, b.height), at = (axis: readonly number[]) => [dot(b.origin, axis), dot(place, axis), dot(far, axis)] as const;
      for (const [low, mid, high] of [at(b.across), at(b.up)]) {
        expect(mid).toBeGreaterThanOrEqual(low - 1e-9);
        expect(mid).toBeLessThanOrEqual(high + 1e-9);
      }
    }
  });
  it("frames so many repeats that the box can be grabbed", () => {
    expect(repeatsFor(120, { min: 96, max: 400 })).toBe(1);
    expect(repeatsFor(10, { min: 96, max: 400 })).toBe(16);
    expect(repeatsFor(1500, { min: 96, max: 400 })).toBe(0.25);
  });
  it("frames a piece of a large pattern that lies on the part, always on lines of the pattern", () => {
    // A cushion of 430 x 390 mm under repeats of 266 mm and of 3 m, turned too, and beside the origin.
    for (const lay of [{ tileWidth: 266, tileHeight: 266, rotation: 0 }, { tileWidth: 3000, tileHeight: 1500, rotation: 20 }]) {
      const top = sidesOf(box(-215, -205, 450, 430, 390, 55), null).find((s) => s.normal[2] === 1)!;
      const n = repeatsOn(top, lay, 1, 1, 10), b = boxOn(top, lay, n);
      expect(Math.abs(Math.log2(n) % 1)).toBe(0);
      expect(liesOn(top, b)).toBe(true);
      expect(outline(top, b).every((s) => s.on)).toBe(true);
      expect(b.width / n).toBeCloseTo(lay.tileWidth);
      for (const [axis, length] of [[b.across, b.width], [b.up, b.height]] as const) {
        const lines = b.origin.reduce((sum, p, i) => sum + p * axis[i]!, 0) / length;
        expect(Math.abs(lines - Math.round(lines))).toBeLessThan(1e-6);
      }
    }
  });
  it("keeps a size that can be grabbed on a small part, and tells what is beside it", () => {
    const top = sidesOf(box(3, 3, 0, 20, 20, 5), null).find((s) => s.normal[2] === 1)!, lay = { tileWidth: 64, tileHeight: 64, rotation: 0 };
    const n = repeatsOn(top, lay, 1, 1, 44);
    expect(n).toBe(1);
    const parts = outline(top, boxAt(lay, top.point, top.normal, n));
    expect(parts.some((s) => !s.on)).toBe(true);
    const across = outline(top, { ...boxAt(lay, top.point, top.normal, 1), origin: [10, 10, 5] });
    expect(across.map((s) => s.on)).toEqual([true, false, false, false, false, true]);
  });
  it("knows a hole, another depth and the far side", () => {
    const top = sidesOf(box(0, 0, 0, 10, 10, 10), null).find((s) => s.normal[2] === 1)!;
    expect(covers(top, [5, 5, 10], 1)).toBe(true);
    expect(covers(top, [5, 5, 14], 1)).toBe(false);
    expect(covers(top, [11, 5, 10], 1)).toBe(false);
  });
  it("reads a drag of the corner as a size and a drag around the middle as a turn that holds at the eighths", () => {
    expect(sizeFromCorner({ width: 100, height: 50 }, 1, 100, 0)).toBeCloseTo(100);
    expect(sizeFromCorner({ width: 100, height: 50 }, 4, 200, -50)).toBeCloseTo(50);
    expect(turnFrom(0, [0, 10], [-10, 11])).toBe(45);
    expect(turnFrom(10, [0, 10], [-2, 10])).toBe(21);
    expect(turned(190)).toBe(-170);
  });
});

it("lays the own picture on a ball: round, and lighter at the upper left", () => {
  const p = pictureBall({ width: 4, height: 2, rgba: new Uint8Array(32).fill(200) }, 40), at = (x: number, y: number) => p[(y * 40 + x) * 4]!;
  expect(p[3]).toBe(0);
  expect(at(14, 12)).toBeGreaterThan(at(28, 30) + 40);
});

describe("a click in the render workspace", () => {
  const face = (bodyId: string, faceId: number) => ({ kind: "face", bodyId, faceId }) as never, body = (bodyId: string) => ({ kind: "body", bodyId }) as never;
  it("takes the whole body, then the face under the pointer, then more faces of it", () => {
    expect(wholeBody(face("b1", 2), [], "replace")).toEqual([body("b1")]);
    expect(wholeBody(face("b1", 2), [body("b1")], "replace")).toEqual([face("b1", 2)]);
    expect(wholeBody(face("b1", 3), [face("b1", 2)], "add")).toEqual([face("b1", 3)]);
    expect(wholeBody(face("b2", 0), [body("b1")], "add")).toEqual([body("b2")]);
    expect(wholeBody(face("b2", 0), [face("b1", 2)], "replace")).toEqual([body("b2")]);
  });
  it("keeps faces of one body, and takes whole bodies as soon as another one is there", () => {
    const own = [face("b1", 2), face("b1", 3)], bodies = [body("b1"), body("b2")];
    expect(wholeBodies(own)).toBe(own);
    expect(wholeBodies(bodies)).toBe(bodies);
    expect(wholeBodies([])).toEqual([]);
    expect(wholeBodies([...own, body("b2")])).toEqual(bodies);
    expect(wholeBodies([face("b1", 1), face("b2", 1), face("b1", 4)])).toEqual(bodies);
  });
  it("adds with a row of the tree, and lets go of what is there", () => {
    expect(toggled([body("b1")], [body("b2")])).toEqual([body("b1"), body("b2")]);
    expect(toggled([body("b1"), body("b2")], [body("b1")])).toEqual([body("b2")]);
    expect(toggled([body("b1")], [body("b1")])).toEqual([]);
  });
});

describe("the pattern the handle changes", () => {
  const looks = (id: string, size: number): Appearance => ({ id, name: id, baseColor: "#808080", metalness: 0, roughness: 0.5, source: "custom", texture: { color: { checksum: id.repeat(32).slice(0, 64), type: "png", width: 1, height: 1, bytes: 1 }, tileWidth: size, tileHeight: size, rotation: 0 } });
  const empty = createEmptyDocument({ rootName: "Teil" });
  type Body = HalfCubeDocument["components"][number]["bodies"][number];
  const docWith = (...bodies: Partial<Body>[]): HalfCubeDocument => ({ ...empty, appearances: [looks("y1", 50), looks("y2", 200)], components: [{ ...empty.components[0]!, bodies: bodies.map((b, i) => ({ id: `b${i + 1}`, name: "K", createdBy: "f1", visible: true, ...b })) }] });
  const view = ["b1", "b2"].map((id) => ({ id, faces: [{ name: "top" }, { name: "side" }, { name: "bottom" }] }));
  const whole = (...bodyIds: string[]) => ({ mode: "bodies" as const, bodyIds, names: bodyIds, targets: { bodies: bodyIds, components: [] } });

  it("of a whole body is the one of the body, where the body shows it, though its first face has one of its own", () => {
    const doc = docWith({ appearance: "y2", faceAppearances: [{ face: "top", appearance: "y1" }] });
    expect(textureAt(doc, "b1", "top")!.tileWidth).toBe(50);
    expect(handlePlaceOf(doc, whole("b1"), view)).toMatchObject({ body: "b1", faces: [1, 2], texture: { tileWidth: 200 } });
    // The first face has a smooth one: the pattern is still there.
    const smooth = { ...doc, appearances: doc.appearances!.map(({ texture, ...a }) => (a.id === "y1" ? a : { ...a, texture: texture! })) };
    expect(handlePlaceOf(smooth, whole("b1"), view)).toMatchObject({ faces: [1, 2], texture: { tileWidth: 200 } });
  });

  it("of several bodies is the one of the first that has a pattern and is in the view; none is none", () => {
    const doc = docWith({}, { appearance: "y2" });
    expect(handlePlaceOf(doc, whole("b1", "b2"), view)).toMatchObject({ body: "b2", faces: null });
    expect(handlePlaceOf(doc, whole("b2"), [])).toBeNull();
    expect(handlePlaceOf(docWith({}), whole("b1"), view)).toBeNull();
    const covered = docWith({ appearance: "y2", faceAppearances: ["top", "side", "bottom"].map((face) => ({ face, appearance: "y1" })) });
    expect(handlePlaceOf(covered, whole("b1"), view)).toBeNull();
  });

  it("of chosen faces is the one of these faces", () => {
    const doc = docWith({ faceAppearances: [{ face: "side", appearance: "y1" }] }), faces = (...names: string[]) => ({ mode: "faces" as const, bodyId: "b1", bodyName: "K", faces: names });
    expect(handlePlaceOf(doc, faces("top", "side"), view)).toMatchObject({ faces: [1], texture: { tileWidth: 50 } });
    expect(handlePlaceOf(doc, faces("top"), view)).toBeNull();
  });
});
