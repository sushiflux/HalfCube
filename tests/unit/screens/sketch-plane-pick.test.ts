// Choosing the plane of a sketch: what a click does while a plane is chosen, which face "Neue Skizze" starts on at once, and the words for a
// face that cannot carry a sketch (screens/main/sketch-plane-pick.ts). Pure functions; the window part is use-sketch-plane-pick.ts.
import { describe, expect, it } from "vitest";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { SketchPlaneError } from "../../../app/src/model/sketch-frames.ts";
import type { FaceLookup } from "../../../app/src/steps/ui-types.ts";
import {
  choiceFromSelection,
  decidePlanePick,
  menuBlock,
  needsNewFace,
  refusalKey,
  refusalOfAnswer,
  refusalOfCode,
  refusalOfError,
  type PlaneRefusal,
} from "../../../app/src/screens/main/sketch-plane-pick.ts";
import type { EntityRef } from "../../../app/src/viewport/types.ts";
import { faceDisc, faceJoinDocument, faceSketchDocument } from "../../fixtures/engine/cases.ts";
import type { SketchFeature } from "../../../app/src/document/types.ts";

const german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const english: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);

// f1 sketch, f2 box b1, f3 join on its top face (the document of the engine's face tests).
const doc = faceJoinDocument();
// The shown model: body b1 has a flat top (face 0, made by f2), a flat face made by the join f3 (face 1), a curved face (2) and a face without
// a name in the model (3 is absent).
const lookup3: FaceLookup = (bodyId, faceId) => {
  if (bodyId !== "b1") return undefined;
  return (
    [
      { name: "f2:end", plane: { normal: { x: 0, y: 0, z: 1 } } },
      { name: "f3:end", plane: { normal: { x: 0, y: 0, z: 1 } } },
      { name: "f2:side:l1" },
    ] as const
  )[faceId];
};
const ctx = (sketchId: string | null = null) => ({ lookup: lookup3, doc, sketchId });
const face = (faceId: number): EntityRef => ({ kind: "face", bodyId: "b1", faceId });

describe("what a click does while a plane is chosen", () => {
  it("an origin plane is chosen as it is", () => {
    expect(decidePlanePick({ kind: "plane", plane: "xz" }, ctx())).toEqual({ kind: "choose", choice: { kind: "originPlane", plane: "xz" } });
  });

  it("a flat face is chosen by its persistent name, not by the view's number", () => {
    expect(decidePlanePick(face(0), ctx())).toEqual({ kind: "choose", choice: { kind: "bodyFace", face: { body: "b1", face: "f2:end" } } });
  });

  it("a curved face is refused as not flat, and the choice goes on", () => {
    expect(decidePlanePick(face(2), ctx())).toEqual({ kind: "refuse", refusal: "notPlanar" });
  });

  it("a face the shown model does not know (a preview body, a lost face) is refused as not found", () => {
    expect(decidePlanePick(face(7), ctx())).toEqual({ kind: "refuse", refusal: "notFound" });
    expect(decidePlanePick({ kind: "face", bodyId: "b9", faceId: 0 }, ctx())).toEqual({ kind: "refuse", refusal: "notFound" });
  });

  it("a flat face that the sketch's own step or a later one makes is refused when its plane is chosen again", () => {
    // The face f3:end is made by the join f3: a sketch standing at the place of f3 cannot lie on it, a new sketch at the end can.
    expect(decidePlanePick(face(1), ctx("f3"))).toEqual({ kind: "refuse", refusal: "notBefore" });
    expect(decidePlanePick(face(1), ctx(null))).toMatchObject({ kind: "choose" });
    // The body of the box is made by f2: a sketch step f2 cannot lie on it.
    expect(decidePlanePick(face(0), ctx("f2"))).toEqual({ kind: "refuse", refusal: "notBefore" });
  });

  it("anything that is no plane is ignored: edges, sketch lines, whole bodies, profiles", () => {
    const refs: EntityRef[] = [
      { kind: "edge", bodyId: "b1", edgeId: 0 },
      { kind: "sketch", sketchId: "f1", entityId: 3 },
      { kind: "body", bodyId: "b1" },
      { kind: "component", componentId: "root" },
      { kind: "profile", sketchId: "f1", regionId: "r1" },
    ];
    for (const ref of refs) expect(decidePlanePick(ref, ctx()), `${ref.kind}`).toEqual({ kind: "ignore" });
  });
});

describe("the face a new sketch starts on at once", () => {
  const base = { lookup: lookup3, doc };

  it("exactly one flat face selected: the sketch starts there", () => {
    expect(choiceFromSelection([face(0)], base)).toEqual({ kind: "bodyFace", face: { body: "b1", face: "f2:end" } });
  });

  it("nothing, several things, a curved face, an edge or a body: the user chooses", () => {
    expect(choiceFromSelection([], base)).toBeNull();
    expect(choiceFromSelection([face(0), face(1)], base)).toBeNull();
    expect(choiceFromSelection([face(2)], base)).toBeNull();
    expect(choiceFromSelection([face(0), { kind: "edge", bodyId: "b1", edgeId: 1 }], base)).toBeNull();
    expect(choiceFromSelection([{ kind: "body", bodyId: "b1" }], base)).toBeNull();
    expect(choiceFromSelection([face(9)], base)).toBeNull();
  });

  it("an origin plane in the selection does not start anything by itself", () => {
    expect(choiceFromSelection([{ kind: "plane", plane: "xy" }], base)).toBeNull();
  });
});

describe("Neue Skizze with closed areas selected: the plane of their sketch", () => {
  // f1 on xy (the box's rectangle), f5 on the top face of the box, f7 on the same top face with the same up direction, f8 on that face
  // with another up direction, f9 on xy like f1.
  const faceDoc = faceSketchDocument(faceDisc());
  const f5 = faceDoc.timeline.find((f) => f.id === "f5") as SketchFeature;
  const f1 = faceDoc.timeline.find((f) => f.id === "f1") as SketchFeature;
  const f7: SketchFeature = { ...f5, id: "f7", name: "Skizze3" };
  const f8: SketchFeature = { ...f5, id: "f8", name: "Skizze4", plane: { kind: "bodyFace", face: { body: "b1", face: "f2:end" }, up: { x: 1, y: 0, z: 0 } } };
  const f9: SketchFeature = { ...f1, id: "f9", name: "Skizze5" };
  const ctx = { lookup: lookup3, doc: { ...faceDoc, timeline: [...faceDoc.timeline, f7, f8, f9] } };
  const area = (sketchId: string, regionId = "r"): EntityRef => ({ kind: "profile", sketchId, regionId });

  it("one area, or several of the same sketch, start on the plane of that sketch", () => {
    expect(choiceFromSelection([area("f5", "c5")], ctx)).toEqual({ kind: "sketchPlane", sketch: "f5" });
    expect(choiceFromSelection([area("f5", "c5"), area("f5", "ring")], ctx)).toEqual({ kind: "sketchPlane", sketch: "f5" });
    expect(choiceFromSelection([area("f1")], ctx)).toEqual({ kind: "sketchPlane", sketch: "f1" });
  });

  it("areas of different sketches on the same plane (same face and up direction, or the same origin plane) start there too", () => {
    expect(choiceFromSelection([area("f5"), area("f7")], ctx)).toEqual({ kind: "sketchPlane", sketch: "f5" });
    expect(choiceFromSelection([area("f9"), area("f1")], ctx)).toEqual({ kind: "sketchPlane", sketch: "f9" });
  });

  it("areas on different planes, the same face with other axes, an area with something else, an unknown sketch: the user chooses", () => {
    expect(choiceFromSelection([area("f5"), area("f1")], ctx)).toBeNull();
    expect(choiceFromSelection([area("f5"), area("f8")], ctx)).toBeNull();
    expect(choiceFromSelection([area("f5"), face(0)], ctx)).toBeNull();
    expect(choiceFromSelection([area("f5"), { kind: "sketch", sketchId: "f5", entityId: 1 }], ctx)).toBeNull();
    expect(choiceFromSelection([area("f99")], ctx)).toBeNull();
    expect(choiceFromSelection([area("f2")], ctx)).toBeNull();
  });
});

describe("why a face cannot carry a sketch", () => {
  const problem = (code: Problem["code"]): Problem => ({ code, message: `engine: ${code}` });

  it("reads the refusal from the error of the model", () => {
    expect(refusalOfError(new SketchPlaneError("f5", problem("face_not_planar")))).toBe("notPlanar");
    expect(refusalOfError(new SketchPlaneError("f5", problem("face_not_found")))).toBe("notFound");
    // The engine's own words for a stored face: nothing of it is left, or an earlier step cut it into pieces.
    expect(refusalOfError(new SketchPlaneError("f5", problem("reference_lost")))).toBe("notFound");
    expect(refusalOfError(new SketchPlaneError("f5", problem("reference_ambiguous")))).toBe("ambiguous");
    // Without a problem: a face the timeline rules out, or a model that is not rebuilt yet; both say "choose a face that exists before the sketch".
    expect(refusalOfError(new SketchPlaneError("f5", null))).toBe("notBefore");
    expect(refusalOfError(new SketchPlaneError("f5", problem("upstream_failed")))).toBeNull();
    expect(refusalOfError(new Error("engine down"))).toBeNull();
    expect(refusalOfError("text")).toBeNull();
  });

  it("reads the refusal from the answer of a sketch command", () => {
    expect(refusalOfAnswer({ code: "refused", details: { reason: "face_not_planar", problem: problem("face_not_planar") } })).toBe("notPlanar");
    expect(refusalOfAnswer({ code: "refused", details: { reason: "face_not_found" } })).toBe("notFound");
    expect(refusalOfAnswer({ code: "refused", details: { reason: "reference_lost", problem: problem("reference_lost") } })).toBe("notFound");
    expect(refusalOfAnswer({ code: "refused", details: { reason: "reference_ambiguous", problem: problem("reference_ambiguous") } })).toBe("ambiguous");
    expect(refusalOfAnswer({ code: "refused", details: { reason: "reference_ambiguous" } })).toBe("ambiguous");
    expect(refusalOfAnswer({ code: "refused", details: { reason: "face_not_usable" } })).toBe("notBefore");
    // A refused sketch.edit names the lost face's problem.
    expect(refusalOfAnswer({ code: "refused", details: { reason: "upstream_failed", problem: problem("upstream_failed") } })).toBeNull();
    // Other failures are errors for the error dialog, never a status line about a face.
    expect(refusalOfAnswer({ code: "engine", details: { reason: "face_not_planar" } })).toBeNull();
    expect(refusalOfAnswer({ code: "refused" })).toBeNull();
    expect(refusalOfCode("kernel_failed")).toBeNull();
    expect(refusalOfCode(undefined)).toBeNull();
  });

  it("says it in both languages, each refusal in its own words, the not-flat one as the owner worded it", () => {
    const refusals: PlaneRefusal[] = ["notPlanar", "notFound", "ambiguous", "notBefore"];
    for (const t of [german, english]) {
      const texts = refusals.map((r) => t(refusalKey[r]));
      expect(new Set(texts).size).toBe(4);
      for (const text of texts) expect(text.length).toBeGreaterThan(20);
    }
    expect(german(refusalKey.notPlanar)).toBe("Diese Fläche ist nicht eben. Skizzen gehen nur auf ebenen Flächen.");
    expect(english(refusalKey.notPlanar)).toBe("This face is not flat. Sketches only work on flat faces.");
  });

  it("a sketch needs another face only when the model lost its face or it is not flat, not for a failure of an earlier step", () => {
    expect(needsNewFace({ state: "failed", problem: problem("face_not_found") })).toBe(true);
    expect(needsNewFace({ state: "failed", problem: problem("reference_lost") })).toBe(true);
    expect(needsNewFace({ state: "failed", problem: problem("reference_ambiguous") })).toBe(true);
    expect(needsNewFace({ state: "failed", problem: problem("face_not_planar") })).toBe(true);
    expect(needsNewFace({ state: "failed", problem: problem("upstream_failed") })).toBe(false);
    expect(needsNewFace({ state: "pending" })).toBe(false);
    expect(needsNewFace({ state: "resolved" })).toBe(false);
    expect(needsNewFace(null)).toBe(false);
  });
});

describe("the menu entry \"Skizzenebene neu wählen\"", () => {
  it("is off with a reason while a sketch is open or a step is running, otherwise on", () => {
    expect(menuBlock({ sketchOpen: true, extruding: false })).toBe("main.sketchPlane.menuSketchOpen");
    expect(menuBlock({ sketchOpen: false, extruding: true })).toBe("main.sketchPlane.menuStepRunning");
    expect(menuBlock({ sketchOpen: true, extruding: true })).toBe("main.sketchPlane.menuSketchOpen");
    expect(menuBlock({ sketchOpen: false, extruding: false })).toBeNull();
  });

  it("gives its reasons and its name in full, in both languages", () => {
    for (const t of [german, english]) {
      expect(t("main.sketchPlane.menuSketchOpen").length).toBeGreaterThan(20);
      expect(t("main.sketchPlane.menuStepRunning").length).toBeGreaterThan(20);
      expect(t("main.sketchPlane.menuLabel", { name: "Skizze1" })).toContain("Skizze1");
      expect(t("main.sketchPlane.repickHint", { name: "Skizze1" })).toContain("Skizze1");
    }
    expect(german("main.sketchPlane.repickMenu")).toBe("Skizzenebene neu wählen");
    expect(german("main.sketchPlane.repickHint", { name: "Skizze1" })).toBe("Neue Fläche für Skizze1 wählen");
    expect(german("main.sketchPlane.pickHint")).toContain("ebene Fläche");
  });
});
