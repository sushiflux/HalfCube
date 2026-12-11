// What the dialog "Darstellung" works on: faces of one body or the bodies and components of the selection, the rows of the two lists, what the target has
// now, and the document with a previewed choice laid over the target (only ever drawn, never stored).
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { lookOf } from "../../../app/src/materials/appearance.ts";
import type { Appearance, Body, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { shippedLibrary } from "../../../app/src/materials/shipped.ts";
import {
  appearanceGroups,
  choiceOf,
  currentChoice,
  documentValue,
  libraryValue,
  listValues,
  looksForView,
  lookOfChoice,
  nameOfChoice,
  NO_APPEARANCE,
  PREVIEW_APPEARANCE_ID,
  previewedDocument,
  targetCount,
  targetOfAppearance,
} from "../../../app/src/screens/main/appearance-model.ts";

const brass: Appearance = { id: "y1", name: "Messing", baseColor: "#c8a23a", metalness: 1, roughness: 0.3, source: "custom" };
const red: Appearance = { id: "y2", name: "Rot", baseColor: "#c0392b", metalness: 0, roughness: 0.6, source: "custom" };
const body = (id: string, extra: Partial<Body> = {}): Body => ({ id, name: `Körper ${id}`, createdBy: "f1", visible: true, ...extra });
const make = (extra: Partial<Record<"b1" | "b2" | "b3", Partial<Body>>> = {}): HalfCubeDocument => ({
  ...createEmptyDocument({ rootName: "Teil", documentId: "doc-appearance" }),
  appearances: [brass, red],
  components: [
    { id: "root", name: "Teil", bodies: [body("b1", extra.b1), body("b2", extra.b2)] },
    { id: "c2", name: "Halter", bodies: [body("b3", extra.b3)] },
  ],
});
const faces = (...names: string[]) => names.map((name) => ({ name }));
const view = [
  { id: "b1", faces: faces("f1:a", "f1:b", "f1:c") },
  { id: "b2", faces: faces("f2:a") },
  { id: "b3", faces: faces("f3:a") },
];
const library = shippedLibrary();

describe("targetOfAppearance", () => {
  it("is the faces of one body when only faces of that body are selected, by their names", () => {
    const t = targetOfAppearance(make(), [{ kind: "face", bodyId: "b1", faceId: 2 }, { kind: "face", bodyId: "b1", faceId: 0 }, { kind: "face", bodyId: "b1", faceId: 2 }], null, view);
    expect(t).toEqual({ mode: "faces", bodyId: "b1", bodyName: "Körper b1", faces: ["f1:c", "f1:a"] });
    expect(targetCount(t)).toBe(2);
  });
  it("is the bodies when faces of two bodies, or a face and a body, are selected", () => {
    expect(targetOfAppearance(make(), [{ kind: "face", bodyId: "b1", faceId: 0 }, { kind: "face", bodyId: "b2", faceId: 0 }], null, view).mode).toBe("bodies");
    const t = targetOfAppearance(make(), [{ kind: "face", bodyId: "b1", faceId: 0 }, { kind: "body", bodyId: "b2" }], null, view);
    expect(t).toMatchObject({ mode: "bodies", bodyIds: ["b1", "b2"] });
  });
  it("is the body or component of the tree row while nothing is selected in the view, and nothing for nothing", () => {
    expect(targetOfAppearance(make(), [], { kind: "body", bodyId: "b2" }, view)).toMatchObject({ mode: "bodies", bodyIds: ["b2"] });
    expect(targetOfAppearance(make(), [], { kind: "component", componentId: "c2" }, view)).toMatchObject({ mode: "bodies", bodyIds: ["b3"] });
    expect(targetCount(targetOfAppearance(make(), [], null, view))).toBe(0);
  });
  it("is the bodies for a face the view does not know", () => {
    expect(targetOfAppearance(make(), [{ kind: "face", bodyId: "b1", faceId: 99 }], null, view).mode).toBe("bodies");
  });
});

describe("the choices of the list", () => {
  it("writes and reads a list value", () => {
    expect(choiceOf(documentValue("y1"))).toEqual({ from: "document", id: "y1" });
    expect(choiceOf(libraryValue("brass"))).toEqual({ from: "library", key: "brass" });
    expect(choiceOf(NO_APPEARANCE)).toEqual({ from: "none" });
    expect(choiceOf("")).toBeNull();
    expect(choiceOf("doc:")).toBeNull();
  });
  it("lists the document's appearances in their order and the library's in its order, narrowed by the search", () => {
    const doc = make();
    expect(appearanceGroups(doc, library, "", "de").document.map((r) => r.name)).toEqual(["Messing", "Rot"]);
    expect(appearanceGroups(doc, library, "  ROT ", "de").document.map((r) => r.value)).toEqual([documentValue("y2")]);
    const all = appearanceGroups(doc, library, "", "en").library;
    expect(all.length).toBe(library.appearances.length);
    expect(all[0]!.value).toBe(libraryValue(library.appearances[0]!.key));
    const none = appearanceGroups(doc, library, "zzzz-nothing", "de");
    expect(none.document).toEqual([]);
    expect(none.library).toEqual([]);
  });
  it("searches both groups at once, so the counts of the group heads follow the search", () => {
    const doc = make();
    const first = library.appearances[0]!;
    const groups = appearanceGroups(doc, library, first.name.de, "de");
    expect(groups.library.map((r) => r.value)).toContain(libraryValue(first.key));
    expect(groups.document).toEqual([]);
  });
  it("tells how many bodies use an entry of the document, whether the user made it, and nothing for the library", () => {
    const doc = make({ b1: { appearance: "y1" }, b2: { appearance: "y1" }, b3: { faceAppearances: [{ face: "f3:a", appearance: "y1" }] } });
    const groups = appearanceGroups(doc, library, "", "de");
    expect(groups.document.map((r) => [r.name, r.usage, r.own])).toEqual([["Messing", 3, true], ["Rot", 0, true]]);
    expect(groups.library.every((r) => r.usage === 0 && !r.own)).toBe(true);
    const copied: HalfCubeDocument = { ...doc, appearances: [{ ...brass, source: "library", libraryId: "brass" }] };
    expect(appearanceGroups(copied, library, "", "de").document[0]!.own).toBe(false);
  });
  it("orders the values for the keys: none, the document's group, the library's group", () => {
    const values = listValues(appearanceGroups(make(), library, "", "de"));
    expect(values.slice(0, 3)).toEqual([NO_APPEARANCE, documentValue("y1"), documentValue("y2")]);
    expect(values[3]).toBe(libraryValue(library.appearances[0]!.key));
    expect(values.length).toBe(3 + library.appearances.length);
  });
  it("finds the values and the name of a choice, none for none", () => {
    const doc = make();
    expect(lookOfChoice(doc, library, documentValue("y1"))).toEqual(lookOf(brass));
    expect(nameOfChoice(doc, library, documentValue("y2"), "de")).toBe("Rot");
    const first = library.appearances[0]!;
    expect(lookOfChoice(doc, library, libraryValue(first.key))).toEqual(lookOf(first));
    expect(nameOfChoice(doc, library, libraryValue(first.key), "en")).toBe(first.name.en);
    expect(lookOfChoice(doc, library, NO_APPEARANCE)).toBeNull();
    expect(lookOfChoice(doc, library, documentValue("gone"))).toBeNull();
    expect(nameOfChoice(doc, library, "", "de")).toBe("");
  });
});

describe("currentChoice", () => {
  it("is the appearance all bodies share, none when none has one, and nothing chosen for a mixture", () => {
    const doc = make({ b1: { appearance: "y1" }, b2: { appearance: "y1" } });
    const t = (ids: string[]) => ({ mode: "bodies" as const, targets: { bodies: ids, components: [] }, bodyIds: ids, names: ids });
    expect(currentChoice(doc, t(["b1", "b2"]))).toBe(documentValue("y1"));
    expect(currentChoice(doc, t(["b3"]))).toBe(NO_APPEARANCE);
    expect(currentChoice(doc, t(["b1", "b3"]))).toBe("");
  });
  it("reads the faces' own appearances for a faces target", () => {
    const doc = make({ b1: { faceAppearances: [{ face: "f1:a", appearance: "y2" }, { face: "f1:b", appearance: "y2" }] } });
    expect(currentChoice(doc, { mode: "faces", bodyId: "b1", bodyName: "x", faces: ["f1:a", "f1:b"] })).toBe(documentValue("y2"));
    expect(currentChoice(doc, { mode: "faces", bodyId: "b1", bodyName: "x", faces: ["f1:a", "f1:c"] })).toBe("");
    expect(currentChoice(doc, { mode: "faces", bodyId: "b1", bodyName: "x", faces: ["f1:c"] })).toBe(NO_APPEARANCE);
  });
});

describe("previewedDocument", () => {
  const bodiesTarget = (ids: string[]) => ({ mode: "bodies" as const, targets: { bodies: ids, components: [] }, bodyIds: ids, names: ids });
  it("lays the previewed values over the target's bodies without touching the document", () => {
    const doc = make({ b3: { appearance: "y2" } });
    const shown = previewedDocument(doc, bodiesTarget(["b1"]), lookOf(brass));
    expect(doc.appearances).toHaveLength(2);
    const looks = looksForView(shown, view);
    expect(looks.get("b1")?.body).toEqual(lookOf(brass));
    expect(looks.get("b3")?.body).toEqual(lookOf(red));
    expect(looks.has("b2")).toBe(false);
    expect(shown.appearances?.some((a) => a.id === PREVIEW_APPEARANCE_ID)).toBe(true);
  });
  it("takes the own appearance away for the choice none, so the material's shows again", () => {
    const doc: HalfCubeDocument = { ...make({ b1: { appearance: "y2", material: "m1" } }), materials: [{ id: "m1", name: "Stahl", density: 7.85, source: "custom", appearance: "y1" }] };
    const shown = previewedDocument(doc, bodiesTarget(["b1"]), "none");
    expect(looksForView(doc, view).get("b1")?.body).toEqual(lookOf(red));
    expect(looksForView(shown, view).get("b1")?.body).toEqual(lookOf(brass));
  });
  it("lays the values over single faces and leaves the body's look", () => {
    const doc = make({ b1: { appearance: "y2" } });
    const shown = previewedDocument(doc, { mode: "faces", bodyId: "b1", bodyName: "x", faces: ["f1:b"] }, lookOf(brass));
    const look = looksForView(shown, view).get("b1")!;
    expect(look.body).toEqual(lookOf(red));
    expect([...look.faces.keys()]).toEqual([1]);
    expect(look.faces.get(1)).toEqual(lookOf(brass));
  });
  it("is the document itself for no target", () => {
    const doc = make();
    expect(previewedDocument(doc, bodiesTarget([]), lookOf(brass))).toBe(doc);
  });
});

describe("looksForView", () => {
  it("lists only bodies that have a look and resolves the faces against the view's face names", () => {
    const doc = make({ b2: { faceAppearances: [{ face: "f2:a", appearance: "y1" }, { face: "gone", appearance: "y2" }] } });
    const looks = looksForView(doc, view);
    expect([...looks.keys()]).toEqual(["b2"]);
    expect(looks.get("b2")?.body).toBeNull();
    expect([...looks.get("b2")!.faces.keys()]).toEqual([0]);
  });
});
