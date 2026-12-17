// Which appearances are glass or clear plastic: the clear entries of the library by themselves, polished surfaces that are not metallic once the body is
// see-through, and nothing else; the density of the body's material tells clear plastic from glass.
import { describe, expect, it } from "vitest";
import { ballOf, glassInUse, lookKey, lookOf, sameLook, viewLookOf } from "../../../app/src/materials/appearance.ts";
import { CLEAR_LIBRARY, glassTraits } from "../../../app/src/materials/glass.ts";
import { libraryAppearance, libraryMaterial } from "../../../app/src/materials/library.ts";
import { shippedLibrary } from "../../../app/src/materials/shipped.ts";
import type { Appearance, PhysicalMaterial } from "../../../app/src/document/types.ts";

const polished: Appearance = { id: "y1", name: "Klar", baseColor: "#f2f3f3", metalness: 0, roughness: 0.04, source: "custom" };

describe("glassTraits", () => {
  it("makes the glass and the acrylic of the library clear by themselves, also as a copy that was made matt or got another colour", () => {
    expect(glassTraits({ metalness: 0, roughness: 0.15, libraryId: "glass" })).toEqual({ glass: "glass", clear: "glass" });
    expect(glassTraits({ metalness: 0, roughness: 0.7, libraryId: "glass" })).toEqual({ glass: "glass", clear: "glass" });
    expect(glassTraits({ metalness: 0, roughness: 0.08, libraryId: "acrylic" })).toEqual({ glass: "acrylic", clear: "acrylic" });
  });
  it("takes a polished surface that is not metallic for glass, but not as clear by itself", () => {
    expect(glassTraits(polished)).toEqual({ glass: "glass" });
  });
  it("tells clear plastic from glass by the density of the material", () => {
    expect(glassTraits(polished, 1.19)).toEqual({ glass: "acrylic" });
    expect(glassTraits(polished, 2.5)).toEqual({ glass: "glass" });
  });
  it("leaves every other surface alone", () => {
    expect(glassTraits({ metalness: 0, roughness: 0.4 })).toEqual({});
    expect(glassTraits({ metalness: 1, roughness: 0.05 })).toEqual({});
    expect(glassTraits({ metalness: 1, roughness: 0.15, libraryId: "glass" })).toEqual({});
    expect(glassTraits({ metalness: 0, roughness: 0.5, libraryId: "toString" })).toEqual({});
  });
  it("names only entries the library has, and no other entry of the library is glass", () => {
    const library = shippedLibrary();
    for (const key of Object.keys(CLEAR_LIBRARY)) expect(libraryAppearance(library, key)).toBeDefined();
    expect(library.appearances.filter((a) => lookOf(a).glass !== undefined).map((a) => a.key)).toEqual(["glass", "acrylic"]);
  });
});

describe("the ball of an appearance", () => {
  const doc = (transparency?: number, density?: number) =>
    ({
      appearances: [polished],
      ...(density === undefined ? {} : { materials: [{ id: "x1", name: "m", density, source: "custom" }] }),
      components: [{ bodies: [{ id: "b1", name: "b", appearance: "y1", ...(density === undefined ? {} : { material: "x1" }), ...(transparency === undefined ? {} : { transparency }) }] }],
    }) as unknown as Parameters<typeof glassInUse>[0];
  it("is glass for the clear entries of the library and solid for a glossy surface no body shows as glass", () => {
    expect(ballOf(lookOf({ ...polished, libraryId: "acrylic" })).seeThrough).toBe("acrylic");
    expect(ballOf(lookOf(polished))).not.toHaveProperty("seeThrough");
    expect(glassInUse(doc()).size).toBe(0);
  });
  it("is glass for a polished surface once a see-through body has it, of the kind its material makes it", () => {
    expect([...glassInUse(doc(90))]).toEqual([["y1", "glass"]]);
    expect([...glassInUse(doc(90, 1.19))]).toEqual([["y1", "acrylic"]]);
    expect(ballOf(lookOf(polished), "glass").seeThrough).toBe("glass");
  });
  it("stays solid for a matt surface, whatever the body is", () => {
    expect(ballOf(lookOf({ ...polished, roughness: 0.5 }), "glass")).not.toHaveProperty("seeThrough");
  });
});

describe("acrylic as a material", () => {
  it("is drawn as clear acrylic", () => {
    const library = shippedLibrary();
    expect(libraryMaterial(library, "pmma")!.appearance).toBe("acrylic");
  });
});

describe("the look of a body of glass", () => {
  const material: PhysicalMaterial = { id: "x1", name: "PMMA", density: 1.19, source: "custom" };
  it("knows the density of the body's material, for the body and for a face", () => {
    const doc = { appearances: [polished, { ...polished, id: "y2", baseColor: "#20262e" }], materials: [material] };
    const look = viewLookOf(doc, { material: "x1", appearance: "y1", faceAppearances: [{ face: "f", appearance: "y2" }] }, ["f"]);
    expect(look.body?.glass).toBe("acrylic");
    expect(look.faces.get(0)?.glass).toBe("acrylic");
    expect(viewLookOf(doc, { appearance: "y1" }, []).body?.glass).toBe("glass");
  });
  it("is another look than the same values without it", () => {
    const own = lookOf(polished), plastic = lookOf(polished, 1.19), entry = lookOf({ ...polished, libraryId: "acrylic" });
    expect(new Set([own, plastic, entry].map(lookKey)).size).toBe(3);
    expect(sameLook(own, plastic)).toBe(false);
    expect(sameLook(plastic, entry)).toBe(false);
    expect(sameLook(own, lookOf(polished))).toBe(true);
  });
});
