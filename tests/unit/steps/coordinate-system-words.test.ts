// How the parts of a coordinate system are named: in a selection field by the system and the part (never by the words of the origin planes, which would
// be wrong for a turned system), and in the label of a sketch that lies on one of its planes.
import { describe, expect, it } from "vitest";
import type { GeomRef, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { stepGeomWords } from "../../../app/src/steps/common/geom-words.ts";
import { systemPartName, systemPartWord } from "../../../app/src/steps/coordinateSystem/part-words.ts";
import { geomRefText } from "../../../app/src/ui/feature-dialog/geom-pick.ts";

const { t } = makeState("de");
const { t: en } = makeState("en");
const doc = { timeline: [{ id: "f2", name: "Koordinatensystem1" }], components: [] } as unknown as Pick<HalfCubeDocument, "timeline" | "components">;
const part = (p: Extract<GeomRef, { kind: "coordinateSystem" }>["part"]): GeomRef => ({ kind: "coordinateSystem", step: "f2", part: p });

describe("a part of a coordinate system in a field", () => {
  it("is named by the system and the part, in German", () => {
    const words = stepGeomWords(t, doc);
    expect(geomRefText(part("xy"), words)).toBe("Koordinatensystem1, XY-Ebene");
    expect(geomRefText(part("xz"), words)).toBe("Koordinatensystem1, XZ-Ebene");
    expect(geomRefText(part("yz"), words)).toBe("Koordinatensystem1, YZ-Ebene");
    expect(geomRefText(part("x"), words)).toBe("Koordinatensystem1, X-Achse");
    expect(geomRefText(part("y"), words)).toBe("Koordinatensystem1, Y-Achse");
    expect(geomRefText(part("z"), words)).toBe("Koordinatensystem1, Z-Achse");
    expect(geomRefText(part("origin"), words)).toBe("Koordinatensystem1, Ursprung");
  });

  it("is named by the system and the part, in English, and never as an origin plane (\"Oben (XY)\")", () => {
    const words = stepGeomWords(en, doc);
    expect(geomRefText(part("xy"), words)).toBe("Koordinatensystem1, XY plane");
    expect(geomRefText(part("x"), words)).toBe("Koordinatensystem1, X axis");
    expect(geomRefText(part("origin"), words)).toBe("Koordinatensystem1, Origin");
    for (const language of [t, en]) expect(geomRefText(part("xy"), stepGeomWords(language, doc))).not.toMatch(/Oben|Top|\(XY\)/);
  });

  it("names a step the document does not have by its kind, never by its id", () => {
    expect(geomRefText({ kind: "coordinateSystem", step: "f9", part: "z" }, stepGeomWords(t, doc))).not.toContain("f9");
  });
});

describe("a sketch on a plane of a coordinate system", () => {
  it("has its own label and context text, not the one of a construction plane", () => {
    expect(t("main.sketchPlane.systemLabel", { plane: systemPartWord(t, "xz"), name: "Koordinatensystem1" })).toBe("XZ-Ebene von Koordinatensystem1");
    expect(t("main.context.onSystem", { plane: systemPartWord(t, "xz"), name: "Koordinatensystem1" })).toBe("auf XZ-Ebene von Koordinatensystem1");
    expect(en("main.sketchPlane.systemLabel", { plane: systemPartWord(en, "yz"), name: "System1" })).toBe("YZ plane of System1");
    expect(en("main.context.onSystem", { plane: systemPartWord(en, "yz"), name: "System1" })).toBe("on YZ plane of System1");
    expect(t("main.sketchPlane.systemLabel", { plane: "x", name: "y" })).not.toContain("Konstruktionsebene");
    expect(en("main.sketchPlane.systemLabel", { plane: "x", name: "y" })).not.toContain("Construction plane");
    expect(systemPartName(t, "System", "origin")).toBe("System, Ursprung");
  });
});
