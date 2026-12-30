// Where the lamps are, for the signs on the model: one entry per place of the part, also for a lamp that is off, none for one that has lost its place.
import { describe, expect, it } from "vitest";
import { placesOfBodies } from "../../../app/src/assembly/placed-bodies.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { lampSigns, worldLights } from "../../../app/src/lights/world-lights.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";
import { docWith } from "../render/helpers.ts";
import { changed, lampBox, lampOf, mapOf, xyz } from "./helpers.ts";

const bodies = mapOf(lampBox("b1", [0, 0, 0], [40, 20, 10]), lampBox("b2", [100, 0, 0], [10, 10, 10], "f2"));
const plain = docWith([{ id: "b1" }, { id: "b2" }]);
const seat = { body: "b1", face: "f1:side0", point: xyz(20, 10, 10) };
const signs = (doc: HalfCubeDocument, over = {}) => lampSigns({ doc, bodies, places: placesOfBodies(doc, [...bodies.keys()]), radius: 50, ...over });

describe("lampSigns", () => {
  it("a lamp that is off, dark or in a group that is off keeps its sign; without its face or its part it has none", () => {
    const { doc, id } = changed(plain, bodies, { command: "lamp.create", params: { kind: "bulb", seat } });
    const [sign] = signs(doc);
    expect(signs(doc)).toHaveLength(1);
    expect(sign).toMatchObject({ lamp: id, kind: "bulb", place: "", target: null });
    for (const params of [{ lamps: [id!], on: false }, { lamps: [id!], strength: 0 }]) {
      const dark = changed(doc, bodies, { command: "lamp.set", params }).doc;
      expect(worldLights({ doc: dark, bodies, places: placesOfBodies(dark, ["b1"]), radius: 50 })).toEqual([]);
      expect(signs(dark)[0]!.lights[0]!.position).toEqual(sign!.lights[0]!.position);
    }
    expect(signs(doc, { bodies: mapOf(lampBox("b1", [0, 0, 0], [1, 1, 1], "f9")) })).toEqual([]);
    expect(signs(doc, { places: [] })).toEqual([]);
  });

  it("gives the target in the world, and none for a lamp that shines straight ahead", () => {
    const made = changed(plain, bodies, { command: "lamp.create", params: { kind: "spot", seat, target: { body: "b2", point: xyz(105, 5, 10) } } });
    expect(signs(made.doc)[0]!.target).toEqual([105, 5, 10]);
    const straight = changed(made.doc, bodies, { command: "lamp.setTarget", params: { lamp: made.id! } }).doc;
    expect(lampOf({ ...made, doc: straight })).not.toHaveProperty("target");
    expect(signs(straight)[0]!.target).toBeNull();
  });

  it("names every place of a part that is there several times", () => {
    const doc = withCurrentFormat(occurrenceBase()), all = placesOfBodies(doc, doc.components.flatMap((c) => c.bodies.map((b) => b.id)));
    const body = [...new Set(all.map((p) => p.body))].find((b) => all.filter((p) => p.body === b).length > 1)!, paths = all.filter((p) => p.body === body).map((p) => p.path);
    const views = mapOf(lampBox(body, [0, 0, 0], [10, 10, 10]));
    const everywhere = changed(doc, views, { command: "lamp.create", params: { kind: "bulb", seat: { body, at: paths[0]!, face: "f1:side0", point: xyz(5, 5, 10) } } }).doc;
    const found = lampSigns({ doc: everywhere, bodies: views, places: all, radius: 50 });
    expect(new Set(found.map((s) => s.place)).size).toBe(found.length);
    expect(found.length).toBe(paths.length);
    const once = changed(doc, views, { command: "lamp.create", params: { kind: "bulb", onlyHere: true, seat: { body, at: paths[0]!, face: "f1:side0", point: xyz(5, 5, 10) } } }).doc;
    expect(lampSigns({ doc: once, bodies: views, places: all, radius: 50 })).toHaveLength(1);
  });
});
