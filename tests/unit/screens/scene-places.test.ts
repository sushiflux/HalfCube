// At which places the 3D view shows the things of a document (screens/main/scene-places.ts): the places and their names, the eyes of occurrences, components
// and bodies, what an isolation leaves, and the spaces. The document: h1 (with h2 in it) is at i1 and, in the assembly h3, at i2; h3 is at i3 and i4.
import { describe, expect, it } from "vitest";
import { composePlacements, IDENTITY_PLACEMENT, placementsClose } from "../../../app/src/assembly/placement.ts";
import { expandPlaces } from "../../../app/src/document/occurrences.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { hiddenBodiesUnder, isolatedPlaces, isolationOf, sameTarget, type IsolationTarget } from "../../../app/src/screens/main/isolation-model.ts";
import { hiddenBodiesInSpace, hiddenStepsInSpace, PLAIN, scenePlaces, withinSpaceOf } from "../../../app/src/screens/main/scene-places.ts";
import { placedAnalysis, type ScenePlaces } from "../../../app/src/viewport/placed-content.ts";
import { sceneIdOf } from "../../../app/src/viewport/scene-id.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";

/** The base with every eye on. */
function openBase(change: (doc: HalfCubeDocument) => void = () => {}): HalfCubeDocument {
  const doc = occurrenceBase();
  for (const o of doc.occurrences!) delete o.hidden;
  change(doc);
  return doc;
}
const component = (doc: HalfCubeDocument, id: string) => doc.components.find((c) => c.id === id)!;
const shown = (scene: ScenePlaces, body: string): string[] => scene.placesOf("body", body).filter((p) => !p.hidden).map((p) => p.path);

describe("the places of a document", () => {
  it("are one and the same object without occurrences", () => {
    const { occurrences: _none, ...doc } = openBase();
    expect(scenePlaces(doc)).toBe(PLAIN);
    expect(scenePlaces({ ...doc, occurrences: [] })).toBe(PLAIN);
  });

  it("every body is shown at every place of its space, where expandPlaces says", () => {
    const doc = openBase();
    const scene = scenePlaces(doc);
    expect(scene.plain).toBe(false);
    expect(shown(scene, "b1").sort()).toEqual(["i1", "i3/i2", "i4/i2"]);
    expect(shown(scene, "b2").sort()).toEqual(["i1", "i3/i2", "i4/i2"]);
    expect(shown(scene, "b4")).toEqual([""]);
    expect(shown(scene, "b5")).toEqual([""]);
    const by = new Map(expandPlaces(doc).map((p) => [p.path, p.at]));
    for (const p of scene.placesOf("body", "b1")) expect(p.at).toEqual(by.get(p.path));
    expect(scene.placesOf("body", "b5")[0]!.at).toBeUndefined();
  });

  it("steps and components are where their bodies are, and the parts of a step too", () => {
    const scene = scenePlaces(openBase());
    const paths = (kind: "step" | "component", id: string) => scene.placesOf(kind, id).map((p) => p.path).sort();
    expect(paths("step", "f2")).toEqual(["i1", "i3/i2", "i4/i2"]);
    expect(paths("step", "f1:xy")).toEqual(["i1", "i3/i2", "i4/i2"]);
    expect(paths("step", "origin:x")).toEqual([""]);
    expect(paths("component", "h2")).toEqual(["i1", "i3/i2", "i4/i2"]);
    expect(paths("component", "h3")).toEqual(["i3", "i4"]);
    expect([scene.spaceOf("body", "b2"), scene.spaceOf("body", "b4"), scene.spaceAt("i4/i2"), scene.spaceAt("i9")]).toEqual(["h1", "root", "h1", undefined]);
  });

  it("what a running command is about to add is in the component it goes to", () => {
    const doc = openBase();
    expect(scenePlaces(doc).placesOf("body", "b99").map((p) => p.path)).toEqual([""]);
    expect(scenePlaces(doc, { draftIn: "h2" }).placesOf("body", "b99")).toHaveLength(3);
  });

  it("seen from a place, that place is the space of the view", () => {
    const doc = openBase();
    const place = expandPlaces(doc).find((p) => p.path === "i4/i2")!;
    const scene = scenePlaces(doc, { view: "i4/i2" });
    const there = scene.placesOf("body", "b1").find((p) => p.path === "i4/i2")!;
    expect(there.at).toBeUndefined();
    expect(placementsClose(composePlacements(scene.view.inverse!, place.at), IDENTITY_PLACEMENT, { distance: 1e-9, angle: 1e-9 })).toBe(true);
    // The space of the document, and what was worked out in it, lie elsewhere then; the origin is the one of the part.
    expect(placementsClose(scene.placesOf("body", "b5")[0]!.at!, scene.view.inverse!, { distance: 1e-9, angle: 1e-9 })).toBe(true);
    expect(scene.placesOf("step", "origin:x")).toEqual([{ path: "", at: undefined, hidden: false }]);
    expect(scene.spaceOf("step", "origin:x")).toBe("h1");
    expect(scenePlaces(doc, { view: "i99" }).view.path).toBe("");
    const other = scene.placesOf("body", "b1").find((p) => p.path === "i1")!, before = expandPlaces(doc).find((p) => p.path === "i1")!;
    expect(placementsClose(composePlacements(place.at, other.at!), before.at, { distance: 1e-9, angle: 1e-9 })).toBe(true);
  });
});

describe("a thing that is named by its place already", () => {
  // The checks draw an overlap or a mark under the scene id of a body at one place, in the coordinates of the document.
  const named = (body: string, path: string) => sceneIdOf(body, path) as unknown as string;
  const volume = (id: string) => ({ key: "v", bodies: [id, id] as const, positions: new Float32Array([1, 2, 3]), normals: new Float32Array([0, 0, 1]) });

  it("stays where it is, whatever component a running command works in", () => {
    for (const options of [{}, { draftIn: "h1" }, { draftIn: "h2" }]) {
      const scene = scenePlaces(openBase(), options);
      const id = named("b1", "i4/i2");
      expect(scene.placesOf("body", id)).toEqual([{ path: "", at: undefined, hidden: false }]);
      const content = placedAnalysis({ surfaces: [], combs: [], volumes: [volume(id)] } as never, scene)!;
      expect(content.volumes).toHaveLength(1);
      expect(content.volumes![0]!.bodies).toEqual([id, id]);
      expect([...content.volumes![0]!.positions]).toEqual([1, 2, 3]);
    }
  });

  it("is hidden with its place, and only with that one", () => {
    const eyes = scenePlaces(occurrenceBase());
    expect(eyes.placesOf("body", named("b1", "i4/i2"))[0]!.hidden).toBe(true);
    expect(eyes.placesOf("body", named("b1", "i3/i2"))[0]!.hidden).toBe(false);
    const doc = openBase();
    const isolated = isolatedPlaces(isolationOf(doc, { kind: "component", id: "h1", at: "i1" }), doc)!;
    const scene = scenePlaces(doc, { isolated });
    expect(scene.placesOf("body", named("b1", "i1"))[0]!.hidden).toBe(false);
    expect(scene.placesOf("body", named("b1", "i3/i2"))[0]!.hidden).toBe(true);
  });

  it("lies in the space of what it names", () => {
    const scene = scenePlaces(openBase(), { draftIn: "h4" });
    expect([scene.spaceOf("body", named("b2", "i1")), scene.spaceOf("step", named("f1:xy", "i1"))]).toEqual(["h1", "h1"]);
  });
});

describe("what a new step may start from", () => {
  it("is what of the selection lies in the space of its component", () => {
    const refs = [{ kind: "body", bodyId: "b1" }, { kind: "edge", bodyId: "b2", edgeId: 1 }, { kind: "face", bodyId: "b4", faceId: 2 }, { kind: "construction", stepId: "f5" }] as const;
    expect(withinSpaceOf(openBase(), "h2", refs)).toEqual([refs[0], refs[1]]);
    expect(withinSpaceOf(openBase(), "h4", refs)).toEqual([refs[2], refs[3]]);
    const { occurrences: _none, ...plain } = openBase();
    expect(withinSpaceOf(plain, "h2", refs)).toBe(refs);
  });
});

describe("the eyes", () => {
  it("that of an occurrence hides only its places", () => {
    const scene = scenePlaces(occurrenceBase());
    expect(shown(scene, "b1").sort()).toEqual(["i1", "i3/i2"]);
    expect(scene.placesOf("component", "h3").filter((p) => p.hidden).map((p) => p.path)).toEqual(["i4"]);
  });

  it("that of a component hides it at every place, with what is placed in it", () => {
    const part = openBase((d) => void (component(d, "h1").hidden = true));
    expect(hiddenBodiesInSpace(part).sort()).toEqual(["b1", "b2"]);
    expect([...hiddenStepsInSpace(part)].sort()).toEqual(["f1", "f2"]);
    const assembly = openBase((d) => void (component(d, "h3").hidden = true));
    expect(shown(scenePlaces(assembly), "b1")).toEqual(["i1"]);
    expect(hiddenBodiesInSpace(assembly)).toEqual([]);
  });

  it("that of a body hides it at every place and nothing else", () => {
    expect(hiddenBodiesInSpace(openBase((d) => void (component(d, "h1").bodies[0]!.visible = false)))).toEqual(["b1"]);
  });
});

describe("an isolation", () => {
  const under = (doc: HalfCubeDocument, target: IsolationTarget): Record<string, string[]> => {
    const isolation = isolationOf(doc, target)!;
    const isolated = isolatedPlaces(isolation, doc);
    const scene = scenePlaces(doc, isolated ? { isolated } : {});
    const gone = new Set(hiddenBodiesUnder(isolation, hiddenBodiesInSpace(doc)));
    return Object.fromEntries(["b1", "b2", "b4", "b5"].filter((b) => !gone.has(b)).map((b) => [b, shown(scene, b).sort()]));
  };

  it("of an assembly shows its parts in it, not where they also are", () => {
    expect(under(openBase(), { kind: "component", id: "h3" })).toEqual({ b1: ["i3/i2", "i4/i2"], b2: ["i3/i2", "i4/i2"] });
  });

  it("of a part shows it wherever it is, also with the eyes around it off", () => {
    expect(under(openBase((d) => void (component(d, "h1").hidden = true)), { kind: "component", id: "h1" })).toEqual({ b1: ["i1", "i3/i2", "i4/i2"], b2: ["i1", "i3/i2", "i4/i2"] });
  });

  it("of one place shows that place, though its eye is off", () => {
    expect(under(occurrenceBase(), { kind: "component", id: "h3", at: "i4" })).toEqual({ b1: ["i4/i2"], b2: ["i4/i2"] });
    expect(under(occurrenceBase(), { kind: "body", id: "b2", at: "i4/i2" })).toEqual({ b2: ["i4/i2"] });
  });

  it("at another place is another one", () => {
    expect(sameTarget({ kind: "body", id: "b1", at: "i1" }, { kind: "body", id: "b1", at: "i3/i2" })).toBe(false);
    expect(sameTarget({ kind: "body", id: "b1", at: "i1" }, { kind: "body", id: "b1", at: "i1" })).toBe(true);
  });
});
