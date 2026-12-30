// Which look a body is drawn with: its own appearance over its material's, faces over both; faces are found by name in the body's current faces, a face the
// body lost draws nothing; the theme never reaches a body that has an appearance.
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { Appearance, Body, PhysicalMaterial } from "../../../app/src/document/types.ts";
import { bodyLookOf, effectiveAppearance, faceLooksByIndex, hasAppearance, lookKey, lookOf, sameLook, sameViewLook, viewLookOf } from "../../../app/src/materials/appearance.ts";
import { LookEnvironment, paintMaterial } from "../../../app/src/viewport/three-appearance.ts";
import { SurfaceTextures } from "../../../app/src/viewport/three-surface.ts";

const brass: Appearance = { id: "y1", name: "Messing", baseColor: "#C8A23A", metalness: 1, roughness: 0.3, source: "custom" };
const red: Appearance = { id: "y2", name: "Rot", baseColor: "#c0392b", metalness: 0, roughness: 0.6, source: "custom" };
const blue: Appearance = { id: "y3", name: "Blau", baseColor: "#2255aa", metalness: 0, roughness: 0.5, source: "custom" };
const steel: PhysicalMaterial = { id: "m1", name: "Stahl", density: 7.85, source: "custom", appearance: "y1" };
const bare: PhysicalMaterial = { id: "m2", name: "Ohne", density: 1, source: "custom" };
const doc = { appearances: [brass, red, blue], materials: [steel, bare] };
const body = (extra: Partial<Body> = {}): Body => ({ id: "b1", name: "Körper", createdBy: "f1", visible: true, ...extra });

describe("effectiveAppearance", () => {
  it("is nothing for a body without appearance and material", () => {
    expect(effectiveAppearance(doc, body())).toEqual({ body: null, source: null, appearanceId: null, faces: [] });
  });
  it("takes the appearance of the material when the body has none of its own", () => {
    const e = effectiveAppearance(doc, body({ material: "m1" }));
    expect(e.source).toBe("material");
    expect(e.appearanceId).toBe("y1");
    expect(e.body).toEqual(lookOf(brass));
  });
  it("lets the body's own appearance win over its material's", () => {
    const e = effectiveAppearance(doc, body({ material: "m1", appearance: "y2" }));
    expect(e.source).toBe("body");
    expect(e.appearanceId).toBe("y2");
    expect(e.body?.color).toBe("#c0392b");
  });
  it("has nothing for a material without an appearance", () => {
    expect(effectiveAppearance(doc, body({ material: "m2" })).body).toBeNull();
  });
  it("ignores an appearance or material the document does not know", () => {
    expect(effectiveAppearance(doc, body({ appearance: "gone", material: "m1" })).appearanceId).toBe("y1");
    expect(effectiveAppearance(doc, body({ material: "gone" })).body).toBeNull();
  });
  it("lists faces once, skips unknown appearances, and keeps them over the body's look", () => {
    const e = effectiveAppearance(doc, body({ appearance: "y2", faceAppearances: [{ face: "f1:a", appearance: "y3" }, { face: "f1:a", appearance: "y1" }, { face: "f1:b", appearance: "gone" }] }));
    expect(e.faces).toHaveLength(1);
    expect(e.faces[0]).toMatchObject({ face: "f1:a", appearanceId: "y3" });
  });
  it("gives a body the look of its material as a whole for a place that draws one thing per body", () => {
    expect(bodyLookOf(doc, body({ material: "m1", faceAppearances: [{ face: "x", appearance: "y3" }] }))).toEqual(lookOf(brass));
  });
});

describe("faces by index", () => {
  const withFaces = effectiveAppearance(doc, body({ faceAppearances: [{ face: "f1:top", appearance: "y3" }, { face: "f1:old", appearance: "y2" }] }));
  it("finds faces by their names in the engine's order", () => {
    const { byIndex, lost } = faceLooksByIndex(withFaces, ["f1:side", "f1:top"]);
    expect([...byIndex.keys()]).toEqual([1]);
    expect(byIndex.get(1)?.color).toBe("#2255aa");
    expect(lost).toEqual(["f1:old"]);
  });
  it("draws nothing for a lost face and leaves a face equal to the body's look out of the view look", () => {
    const view = viewLookOf(doc, body({ appearance: "y3", faceAppearances: [{ face: "f1:top", appearance: "y3" }, { face: "f1:side", appearance: "y2" }, { face: "f1:old", appearance: "y1" }] }), ["f1:side", "f1:top"]);
    expect([...view.faces.keys()]).toEqual([0]);
    expect(view.body).toEqual(lookOf(blue));
    expect(hasAppearance(view)).toBe(true);
  });
  it("says a body with no look anywhere has none", () => {
    expect(hasAppearance(viewLookOf(doc, body(), ["a"]))).toBe(false);
  });
});

describe("comparing looks", () => {
  it("treats the same values as the same look, whatever the case of the colour", () => {
    expect(sameLook(lookOf({ baseColor: "#abcdef", metalness: 0.5, roughness: 0.5 }), lookOf({ baseColor: "#ABCDEF", metalness: 0.5, roughness: 0.5 }))).toBe(true);
    expect(sameLook(null, null)).toBe(true);
    expect(sameLook(null, lookOf(red))).toBe(false);
    expect(lookKey(lookOf(red))).toBe(lookKey({ ...lookOf(red) }));
  });
  it("compares the faces as well", () => {
    const a = viewLookOf(doc, body({ faceAppearances: [{ face: "x", appearance: "y2" }] }), ["x"]);
    const b = viewLookOf(doc, body({ faceAppearances: [{ face: "x", appearance: "y3" }] }), ["x"]);
    expect(sameViewLook(a, a)).toBe(true);
    expect(sameViewLook(a, b)).toBe(false);
    expect(sameViewLook(a, null)).toBe(false);
  });
});

describe("the theme and an appearance", () => {
  const material = () =>
    ({ color: new THREE.Color(), metalness: 0, roughness: 0.5, envMap: null, envMapIntensity: 1, envMapRotation: new THREE.Euler(), needsUpdate: false, setSurface: () => undefined }) as unknown as Parameters<typeof paintMaterial>[0];
  const env = new LookEnvironment();
  const none = new SurfaceTextures(() => undefined);
  it("never changes the colour, metalness or roughness of a body that has an appearance", () => {
    const look = lookOf(red);
    const results = ["#ffffff", "#000000", "#4a90d9", "#808080"].map((themeColour) => {
      const m = material();
      paintMaterial(m, look, { color: themeColour, roughness: 0.9, environment: 0.3 }, env, null, none);
      return `${m.color.getHexString()}|${m.metalness}|${m.roughness}`;
    });
    expect(new Set(results).size).toBe(1);
    expect(results[0]).toBe("c0392b|0|0.6");
  });
  it("takes the theme's colour and roughness for a body without one", () => {
    const m = material();
    paintMaterial(m, null, { color: "#112233", roughness: 0.9, environment: 0.3 }, env, null, none);
    expect(m.color.getHexString()).toBe("112233");
    expect(m.roughness).toBe(0.9);
    expect(m.metalness).toBe(0);
  });
});
