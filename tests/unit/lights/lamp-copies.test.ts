// A lamp on a body that a pattern or a mirror step repeats: it shines on every copy, at the matching place, and the document still has the one lamp. So a changed count, a
// place left out, an undo and a switch need nothing done to the copies. What the real engine makes of such steps: tests/unit/engine/lamp-copies-engine.test.ts.
import { describe, expect, it } from "vitest";
import { placesOfBodies } from "../../../app/src/assembly/placed-bodies.ts";
import { composePlacements } from "../../../app/src/assembly/placement.ts";
import { repeatsOfBody } from "../../../app/src/document/body-copies.ts";
import { bodyOrigin } from "../../../app/src/document/kinds/reconcile.ts";
import { settleLights } from "../../../app/src/document/lights.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Feature, HalfCubeDocument, PatternFeature } from "../../../app/src/document/types.ts";
import { motionFileBytes } from "../../../app/src/film/files.ts";
import { takeFilm } from "../../../app/src/film/prepare.ts";
import { DEFAULT_FILM_SETTINGS } from "../../../app/src/film/settings.ts";
import { LampsInView } from "../../../app/src/lights/lamps-in-view.ts";
import { lightList } from "../../../app/src/lights/light-list.ts";
import { lampSigns, worldLights, type AreaWorldLight, type PointWorldLight, type WorldLight } from "../../../app/src/lights/world-lights.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { MAX_RENDER_OWN_LAMPS } from "../../../app/src/render/generated/protocol.ts";
import { buildScene, sceneBounds, takeSnapshot } from "../../../app/src/render/scene.ts";
import { DEFAULT_FOV_Y, defaultView, poseOfView } from "../../../app/src/viewport/camera.ts";
import { sceneIdOf } from "../../../app/src/viewport/scene-id.ts";
import type { ViewLight } from "../../../app/src/viewport/view-lights.ts";
import { degQ, mmQ } from "../../fixtures/engine/cases.ts";
import { prepared, POSE } from "../film/helpers.ts";
import { docWith, modelView } from "../render/helpers.ts";
import { at, changed, lampBox, mapOf, movedBox, QUARTER, xyz } from "./helpers.ts";

type P = [number, number, number];
const SIZE: P = [40, 20, 10], R = 100;
const common = { name: "", component: "root", source: "bodies" as const, objects: ["b1"], operation: "newBody" as const, body: "b2" };
const rows = (count: number, over: Partial<PatternFeature> = {}): Feature => ({ ...common, id: "f2", type: "pattern", layout: "rectangular", direction1: { kind: "originAxis", axis: "x" }, count1: { value: count }, distribution: "spacing", spacing1: mmQ(100), ...over });
const round: Feature = { ...common, id: "f2", type: "pattern", layout: "circular", axis: { kind: "originAxis", axis: "z" }, count1: { value: 4 }, distribution: "extent", spacing1: degQ(360) };
const mirror = (id = "f2", over = {}): Feature => ({ ...common, id, type: "mirror", plane: { kind: "originPlane", plane: "yz" }, ...over });
const move: Extract<Feature, { type: "move" }> = { id: "f3", name: "", component: "root", type: "move", objects: ["b2"], transform: { kind: "translate", vector: { x: mmQ(0), y: mmQ(50), z: mmQ(0) } }, copy: true };

/** The bodies by the step that makes them, b1 first. */
const documentOf = (timeline: Feature[], ...made: { step: string; count: number }[]): HalfCubeDocument => ({
  ...docWith([{ id: "b1" }, ...made.flatMap(({ step, count }) => Array.from({ length: count }, () => step)).map((createdBy, i) => ({ id: `b${i + 2}`, createdBy }))]),
  timeline,
});
const original = lampBox("b1", [0, 0, 0], SIZE);
const copy = (id: string, suffix: string, x: number, y = 0): BodyView => lampBox(id, [x, y, 0], SIZE, "f1", suffix);
/** What a point or a direction is on the mirror image at the plane x = 0. */
const image = ([x, y, z]: P): P => [-x + 0, y, z];
/** Another body with other names has another mesh too: what is worked out is kept by the mesh. */
const renamed = (b: BodyView, over: Partial<BodyView>): BodyView => ({ ...b, mesh: { ...b.mesh }, ...over });
const mirrored = (id: string, from: BodyView, suffix: string): BodyView => {
  const named = <T extends { name: string }>(list: readonly T[]): T[] => list.map((p) => ({ ...p, name: p.name + suffix }));
  return { ...movedBox({ ...from, faces: named(from.faces), edges: named(from.edges), vertices: named(from.vertices!) }, image, image), id };
};
const inRow = mapOf(original, copy("b2", "@f2.1", 100), copy("b3", "@f2.2", 200));

const seat = { body: "b1", face: "f1:side0", point: xyz(30, 15, 10) }, target = { point: xyz(60, 15, -20) };
const spot = { command: "lamp.create", params: { kind: "spot", seat, target } } as const;
const bulb = { command: "lamp.create", params: { kind: "bulb", seat, size: 4 } } as const;
const lights = (doc: HalfCubeDocument, bodies: ReadonlyMap<string, BodyView>, over = {}) => worldLights({ doc, bodies, places: placesOfBodies(doc, [...bodies.keys()]), radius: R, ...over });
const close = (a: readonly number[], b: readonly number[], digits = 6) => b.forEach((v, i) => expect(a[i]).toBeCloseTo(v, digits));
const xOf = (list: readonly WorldLight[]): number[] => list.map((l) => Math.round(l.position[0]));

describe("the copies of a body", () => {
  const names = (doc: HalfCubeDocument, body = "b1") => repeatsOfBody(doc, body).map((c) => `${c.body}${c.suffix}${c.mirrored ? " mirrored" : ""}`);

  it("have the word of their step and place behind every name, in two directions with both numbers", () => {
    expect(names(documentOf([rows(3)], { step: "f2", count: 2 }))).toEqual(["b2@f2.1", "b3@f2.2"]);
    const two = rows(3, { direction2: { kind: "originAxis", axis: "y" }, count2: { value: 2 }, spacing2: mmQ(50), skipped: [{ index1: 1 }] });
    expect(names(documentOf([two], { step: "f2", count: 4 }))).toEqual(["b2@f2.2", "b3@f2.0.1", "b4@f2.1.1", "b5@f2.2.1"]);
    expect(names(documentOf([mirror()], { step: "f2", count: 1 }))).toEqual(["b2@f2.m mirrored"]);
  });

  it("copies of copies have one word behind the other, and two mirrors are none", () => {
    const doc = documentOf([rows(2), mirror("f3", { objects: ["b1", "b2"], body: "b3" }), mirror("f4", { objects: ["b4"], body: "b5" })], { step: "f2", count: 1 }, { step: "f3", count: 2 }, { step: "f4", count: 1 });
    expect(names(doc)).toEqual(["b2@f2.1", "b3@f3.m mirrored", "b4@f2.1@f3.m mirrored", "b5@f2.1@f3.m@f4.m"]);
    expect(names(doc, "b2")).toEqual(["b4@f3.m mirrored", "b5@f3.m@f4.m"]);
  });

  it("a copy that a move makes stands for itself, but one of a copy belongs to the original", () => {
    const doc = documentOf([rows(2), move], { step: "f2", count: 1 }, { step: "f3", count: 1 });
    expect(names(doc)).toEqual(["b2@f2.1", "b3@f2.1@f3"]);
    expect(names(doc, "b2")).toEqual([]);
  });

  it("nothing of a step that makes no bodies of its own, copies steps, or has other bodies than its values say", () => {
    expect(names(documentOf([rows(3, { operation: "join", body: "b1" })]))).toEqual([]);
    expect(names(documentOf([rows(2, { source: "steps", objects: ["f1"] })], { step: "f2", count: 1 }))).toEqual([]);
    expect(names(documentOf([rows(3)], { step: "f2", count: 1 }))).toEqual([]);
  });
});

describe("a lamp on copies", () => {
  it("in rows: the same lamp at every copy, shining the same way", () => {
    const made = changed(documentOf([rows(3)], { step: "f2", count: 2 }), inRow, spot), all = lights(made.doc, inRow);
    expect(made.doc.lamps).toHaveLength(1);
    expect(new Set(all.map((l) => l.lamp))).toEqual(new Set([made.id]));
    all.forEach((l, i) => {
      close(l.position, [30 + 100 * i, 15, all[0]!.position[2]]);
      close(l.direction, all[0]!.direction);
      expect((l as PointWorldLight).intensity).toEqual((all[0] as PointWorldLight).intensity);
    });
  });

  it("around an axis: turned with the copy, a panel with its width, a strip along its edge", () => {
    const turn = ([x, y, z]: P): P => [-y + 0, x, z], suffix = (b: BodyView, id: string, s: string): BodyView => ({ ...b, id, faces: b.faces.map((f, i) => ({ ...f, name: `f1:side${i}${s}` })), edges: b.edges.map((e) => ({ ...e, name: `f1:edge${s}` })), vertices: b.vertices!.map((v, i) => ({ ...v, name: `f1:v${i}${s}` })) });
    const b2 = movedBox(original, turn, turn), b3 = movedBox(b2, turn, turn), b4 = movedBox(b3, turn, turn);
    const bodies = mapOf(original, suffix(b2, "b2", "@f2.1"), suffix(b3, "b3", "@f2.2"), suffix(b4, "b4", "@f2.3"));
    const doc = documentOf([round], { step: "f2", count: 3 });
    for (const params of [spot.params, { kind: "panel", seat, target, width: 8, height: 4, turn: 30 }, { kind: "strip", seat: { body: "b1", edge: "f1:edge" } }] as const) {
      const all = lights(changed(doc, bodies, { command: "lamp.create", params } as never).doc, bodies);
      expect(all).toHaveLength(4);
      for (let i = 1; i < 4; i++) {
        close(all[i]!.position, turn([...all[i - 1]!.position]));
        close(all[i]!.direction, turn([...all[i - 1]!.direction]));
        if (params.kind !== "spot") close((all[i] as AreaWorldLight).right, turn([...(all[i - 1] as AreaWorldLight).right]));
      }
    }
  });

  it("mirrored: the place, the way it shines and the width of a panel are the mirror image", () => {
    const bodies = mapOf(original, mirrored("b2", original, "@f2.m")), doc = documentOf([mirror()], { step: "f2", count: 1 });
    const [a, b] = lights(changed(doc, bodies, { command: "lamp.create", params: { kind: "panel", seat, target, width: 8, height: 4, turn: 30 } }).doc, bodies) as AreaWorldLight[];
    expect(a!.direction[0]).toBeGreaterThan(0.3);
    close(b!.position, image([...a!.position]));
    close(b!.direction, image([...a!.direction]));
    close(b!.right, image([...a!.right]));
    const [c, d] = lights(changed(doc, bodies, { command: "lamp.create", params: { kind: "strip", seat: { body: "b1", edge: "f1:edge" } } }).doc, bodies);
    close(d!.position, image([...c!.position]));
    close(d!.direction, image([...c!.direction]));
  });

  it("a point on another part is mirrored and moved too, so every copy shines as the original does", () => {
    const table = lampBox("b9", [60, 0, -40], [40, 40, 5], "f9"), bodies = mapOf(...inRow.values(), table), doc = documentOf([rows(3)], { step: "f2", count: 2 });
    const root = doc.components[0]!, full = { ...doc, components: [{ ...root, bodies: [...root.bodies, { id: "b9", name: "", createdBy: "f9", visible: true }] }] };
    const all = lights(changed(full, bodies, { command: "lamp.create", params: { kind: "spot", seat, target: { body: "b9", point: xyz(70, 10, -35) } } }).doc, bodies);
    expect(all).toHaveLength(3);
    for (const l of all) close(l.direction, all[0]!.direction);
  });

  it("a face cut before or after the copying: the piece the light belongs on", () => {
    const cut = (b: BodyView, name: string): BodyView => renamed(b, { faces: b.faces.map((f, i) => (i === 0 ? { ...f, name } : f)) });
    const doc = documentOf([rows(3)], { step: "f2", count: 2 });
    const bodies = mapOf(cut(original, "f1:side0#2"), cut(inRow.get("b2") as BodyView, "f1:side0@f2.1"), cut(inRow.get("b3") as BodyView, "f1:side0@f2.2#1"));
    expect(xOf(lights(changed(doc, bodies, spot).doc, bodies))).toEqual([30, 130, 230]);
  });

  it("nothing is guessed: a copy without that face, or with nothing that says how it lies, is dark, and a lost lamp is dark everywhere", () => {
    const doc = documentOf([rows(3)], { step: "f2", count: 2 }), made = changed(doc, inRow, spot), b2 = inRow.get("b2") as BodyView, b3 = inRow.get("b3") as BodyView;
    const without = mapOf(original, renamed(b2, { faces: b2.faces.map((f, i) => (i === 0 ? { ...f, name: "f7:side" } : f)) }), b3);
    expect(xOf(lights(made.doc, without))).toEqual([30, 230]);
    const bare = mapOf(original, renamed(b2, { vertices: [], edges: [], faces: b2.faces.map((f, i) => (i === 0 ? { ...f, triangleCount: 1 } : { ...f, name: `f7:${i}` })) }), b3);
    expect(xOf(lights(made.doc, bare))).toEqual([30, 230]);
    const lost = mapOf(renamed(original, { faces: original.faces.map((f) => ({ ...f, name: `f8:${f.name}` })) }), b2, b3);
    expect(lights(made.doc, lost)).toEqual([]);
  });
});

describe("nothing is kept for the copies", () => {
  const formula = (count: number): HalfCubeDocument => documentOf([rows(count)], { step: "f2", count: count - 1 });
  const bodies = (count: number) => mapOf(original, ...Array.from({ length: count - 1 }, (_, i) => copy(`b${i + 2}`, `@f2.${i + 1}`, 100 * (i + 1))));

  it("another count, a place left out, and the bodies of the model from before", () => {
    const { lamps } = changed(formula(3), bodies(3), spot).doc, with_ = (doc: HalfCubeDocument): HalfCubeDocument => ({ ...doc, lamps: lamps! });
    expect(xOf(lights(with_(formula(5)), bodies(5)))).toEqual([30, 130, 230, 330, 430]);
    expect(xOf(lights(with_(formula(2)), bodies(2)))).toEqual([30, 130]);
    const skipped = documentOf([rows(3, { skipped: [{ index1: 1 }] })], { step: "f2", count: 1 });
    // The engine has not built the change yet: b2 is still the copy at the first place, so nothing shines where nothing will be.
    expect(xOf(lights(with_(skipped), bodies(2)))).toEqual([30]);
    expect(xOf(lights(with_(skipped), mapOf(original, copy("b2", "@f2.2", 200))))).toEqual([30, 230]);
    // The step is switched off: the engine makes no copies.
    expect(xOf(lights(with_(formula(3)), mapOf(original)))).toEqual([30]);
  });

  it("a hidden copy is dark; the copies of a hidden body shine as before", () => {
    const { doc } = changed(formula(3), bodies(3), spot), root = doc.components[0]!, all = lights(doc, bodies(3));
    const hiding = (id: string): HalfCubeDocument => ({ ...doc, components: [{ ...root, bodies: root.bodies.map((b) => (b.id === id ? { ...b, visible: false } : b)) }] });
    expect(xOf(lights(hiding("b2"), bodies(3)))).toEqual([30, 230]);
    const others = lights(hiding("b1"), bodies(3));
    expect(others.map(({ position, direction }) => [position, direction])).toEqual(all.slice(1).map(({ position, direction }) => [position, direction]));
  });

  it("switched off, dimmed by its group, deleted and brought back by undo", () => {
    const store = new DocumentStore(formula(3), { validate: false }), three = bodies(3);
    const run = (change: Parameters<typeof changed>[2]): string | undefined => {
      const edit = changed(store.getSnapshot(), three, change);
      store.commit(edit.doc);
      return edit.id ?? undefined;
    };
    const strength = (): number[] => lights(store.getSnapshot(), three).map((l) => (l as PointWorldLight).intensity[0]);
    const id = run(bulb)!, [full] = strength();
    expect(strength()).toEqual([full, full, full]);
    run({ command: "lamp.set", params: { lamps: [id], on: false } });
    expect(strength()).toEqual([]);
    store.undo();
    const group = run({ command: "lightGroup.create", params: { members: [{ kind: "lamp", lamp: id }], brightness: 0.5 } })!;
    expect(strength()).toEqual([full, full, full].map((v) => expect.closeTo(v! / 2, 9)));
    run({ command: "lightGroup.set", params: { group, on: false } });
    expect(strength()).toEqual([]);
    store.undo();
    store.undo();
    run({ command: "lamp.delete", params: { lamps: [id] } } as never);
    expect(strength()).toEqual([]);
    store.undo();
    expect(strength()).toEqual([full, full, full]);
  });

  it("the list has one row and the model one sign, however many copies there are", () => {
    const { doc } = changed(formula(3), bodies(3), spot);
    expect(lightList(doc, bodies(3)).lights).toHaveLength(1);
    expect(lampSigns({ doc, bodies: bodies(3), places: placesOfBodies(doc, ["b1", "b2", "b3"]), radius: R })).toHaveLength(1);
  });

  it("a copy that a move makes has its own lamp and is not lit twice; one of a copy has that of the original", () => {
    const own = changed(documentOf([]), mapOf(original), spot).doc, root = own.components[0]!;
    const with_ = (timeline: Feature[], ids: [string, string][]): HalfCubeDocument => ({ ...own, timeline, components: [{ ...root, bodies: [...root.bodies, ...ids.map(([id, createdBy]) => ({ id, name: id, createdBy, visible: true }))] }] });
    let next = 900;
    const settled = (doc: HalfCubeDocument, before: HalfCubeDocument) => settleLights(doc, before, bodyOrigin, () => `z${next++}`);
    const direct = settled(with_([{ ...move, objects: ["b1"] }], [["b2", "f3"]]), own);
    expect(direct.lamps).toHaveLength(2);
    expect(lights(direct, mapOf(original, copy("b2", "@f3", 0, 50)))).toHaveLength(2);
    const row = settled(with_([rows(2)], [["b2", "f2"]]), own), of = settled(with_([rows(2), move], [["b2", "f2"], ["b3", "f3"]]), row);
    expect(of.lamps).toHaveLength(1);
    expect(lights(of, mapOf(original, copy("b2", "@f2.1", 100), copy("b3", "@f2.1@f3", 100, 50)))).toHaveLength(3);
  });
});

describe("in a part that is there several times", () => {
  it("every copy at every place, turned with it", () => {
    const base = documentOf([{ ...rows(2), component: "h1" }]), root = base.components[0]!;
    const doc: HalfCubeDocument = {
      ...base,
      components: [{ ...root, bodies: [] }, { id: "h1", name: "Teil", parent: "root", bodies: [...root.bodies, { id: "b2", name: "", createdBy: "f2", visible: true }] }],
      occurrences: [{ id: "i1", component: "h1", in: "root" }, { id: "i2", component: "h1", in: "root" }],
    };
    const two = mapOf(original, copy("b2", "@f2.1", 100)), turned = at([0, 500, 0], QUARTER);
    const places = ["b1", "b2"].flatMap((body) => [{ body, path: "i1", at: at([0, 0, 0]) }, { body, path: "i2", at: turned }]);
    const all = lights(changed(doc, two, { command: "lamp.create", params: { ...spot.params, seat: { ...seat, at: "i1" } } } as never).doc, two, { places });
    expect(all).toHaveLength(4);
    close(all[2]!.position, [130, 15, all[0]!.position[2]]);
    close(all[3]!.position, [-15, 630, all[0]!.position[2]]);
    close(all[3]!.direction, all[1]!.direction);
    // On a turntable everything turns together.
    const whole = at([0, 0, 0], QUARTER), after = lights(changed(doc, two, { command: "lamp.create", params: { ...spot.params, seat: { ...seat, at: "i1" } } } as never).doc, two, { places: places.map((p) => ({ ...p, at: composePlacements(whole, p.at) })), whole });
    after.forEach((l, i) => close(l.position, [-all[i]!.position[1], all[i]!.position[0], all[i]!.position[2]]));
  });
});

describe("how many", () => {
  const many = (count: number) => mapOf(original, ...Array.from({ length: count - 1 }, (_, i) => copy(`b${i + 2}`, `@f2.${i + 1}`, 100 * (i + 1))));

  it("the view draws the brightest and names the one lamp whose copies it leaves out", () => {
    const bodies = many(40), { doc, id } = changed(documentOf([rows(40)], { step: "f2", count: 39 }), bodies, bulb), inView = new LampsInView();
    let drawn: readonly ViewLight[] = [];
    inView.show({ doc, bodies });
    const off = inView.attach({ setLights: (l) => void (drawn = l), onMoved: () => () => undefined, bodiesGiven: () => [...bodies.keys()].map((b) => ({ id: sceneIdOf(b, "") })) as never });
    expect(drawn).toHaveLength(32);
    expect(inView.getState().left).toEqual([id]);
    off();
  });

  it("a picture ends just beyond what it takes, within a moment", { timeout: 15_000 }, () => {
    const bodies = many(1000), base = changed(documentOf([rows(1000)], { step: "f2", count: 999 }), bodies, bulb).doc;
    const doc = { ...base, lamps: Array.from({ length: 200 }, (_, i) => ({ ...base.lamps![0]!, id: `z${i}` })) }, { length } = lights(doc, bodies);
    expect(length).toBe(MAX_RENDER_OWN_LAMPS + 1);
  });
});

describe("the view, a picture and a film show the same", () => {
  const doc = documentOf([rows(3)], { step: "f2", count: 2 }), pose = poseOfView(defaultView(), { width: 800, height: 600, fovY: DEFAULT_FOV_Y });

  it("lamps at the same places", () => {
    const lit = changed(doc, inRow, bulb).doc, snapshot = takeSnapshot(lit, modelView(...(inRow.values() as Iterable<BodyView>)), pose)!, { center } = sceneBounds(snapshot);
    const lamps = buildScene(snapshot, new Map(), 1).message.lamps!, inView = new LampsInView();
    let drawn: readonly ViewLight[] = [];
    inView.show({ doc: lit, bodies: inRow });
    inView.attach({ setLights: (l) => void (drawn = l), onMoved: () => () => undefined, bodiesGiven: () => [...inRow.keys()].map((b) => ({ id: sceneIdOf(b, "") })) as never });
    expect(lamps).toHaveLength(3);
    expect(drawn).toHaveLength(3);
    lamps.forEach((l, i) => close([l.center.x * 1000 + center[0], l.center.y * 1000 + center[1], l.center.z * 1000 + center[2]], drawn[i]!.position, 3));
  });

  it("and a film has them in every picture", async () => {
    const meshes = [...inRow.values()].map((b) => ({ ...b, kind: "mesh" as const })), lit = changed(doc, inRow, bulb).doc;
    const film = await prepared(takeFilm({ ...DEFAULT_FILM_SETTINGS, quality: "draft", size: "hd", seconds: 3 }, { pose: POSE, project: "" }, lit, modelView(...meshes)));
    expect(film.motionBytes).toBe(motionFileBytes(film.facts.count, 3, 3));
    // It throws when a picture has another number of lamps.
    expect([...film.motion(1 << 20)].reduce((n, piece) => n + (piece?.byteLength ?? 0), 0)).toBe(film.motionBytes);
    film.dispose();
  });
});
