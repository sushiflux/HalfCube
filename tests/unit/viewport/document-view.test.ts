// The 3D view in the ids of the document (viewport/document-view.ts): what goes in is shown at every place, what comes out is named without its place and in
// the coordinates of its space, a click selects the place that was clicked, only what lies in the space of a running step can be taken, and places are moved
// without a change of the document. The view below it is a stand-in that records what it was given.
import { describe, expect, it, vi } from "vitest";
import { applyPlacement, type Placement } from "../../../app/src/assembly/placement.ts";
import { boxBody } from "../../../app/src/dev/viewport-sample.ts";
import { expandPlaces } from "../../../app/src/document/occurrences.ts";
import { PLAIN, scenePlaces } from "../../../app/src/screens/main/scene-places.ts";
import { createDocumentView, inDocument, liesInRoom } from "../../../app/src/viewport/document-view.ts";
import { bakedBody, placedBodies } from "../../../app/src/viewport/placed-content.ts";
import { sceneIdOf, sceneRefOf, type SceneId, type SceneRef } from "../../../app/src/viewport/scene-id.ts";
import type { BodyData, EntityRef, PickResult, SketchData, Viewport } from "../../../app/src/viewport/types.ts";
import type { ViewGroup } from "../../../app/src/viewport/view-group.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";

type Listener = (...args: unknown[]) => void;

/** What the view below was given last, and the events it can tell. */
class FakeScene {
  readonly got = new Map<string, unknown[]>();
  readonly counts = new Map<string, number>();
  private readonly listeners = new Map<string, Set<Listener>>();
  selection: readonly SceneRef[] = [];
  hit: PickResult<SceneId> | null = null;
  bodies: readonly BodyData<SceneId>[] = [];
  readonly proxy = new Proxy(this, {
    get: (self, name: string) => {
      if (name in self) {
        const own = self[name as keyof FakeScene] as unknown;
        return typeof own === "function" ? (own as Listener).bind(self) : own;
      }
      return (...args: unknown[]) => {
        self.got.set(name, args);
        self.counts.set(name, (self.counts.get(name) ?? 0) + 1);
        return self.hit !== null && (name === "pick" || name === "pickAny") ? self.hit : null;
      };
    },
  }) as unknown as ViewGroup;
  setBodies(bodies: readonly BodyData<SceneId>[]) { this.bodies = bodies; }
  bodyIds() { return this.bodies.map((b) => b.id); }
  setSelection(refs: readonly SceneRef[]) { this.selection = refs; }
  getSelection() { return this.selection; }
  on(event: string, l: Listener) {
    const set = this.listeners.get(event) ?? this.listeners.set(event, new Set()).get(event)!;
    set.add(l);
    return () => set.delete(l);
  }
  emit(event: string, ...args: unknown[]) { for (const l of this.listeners.get(event) ?? []) l(...args); }
}

/** A scene id as the text it is while the program runs. */
const text = (id: SceneId): string => id as unknown as string;

const doc = occurrenceBase();
for (const o of doc.occurrences!) delete o.hidden;
const places = scenePlaces(doc);
const PART = boxBody("b1", [0, 0, 0], [4, 3, 2]);
const ROOT = boxBody("b5", [0, 0, 0], [1, 1, 1]);
const body = (id: string): EntityRef => ({ kind: "body", bodyId: id });
const at = (ref: EntityRef, path: string) => sceneRefOf(ref, path);
const pickOf = (ref: SceneRef, point: readonly [number, number, number] = [0, 0, 0]) => ({ ref, point, depth: 1 }) as unknown as PickResult<SceneId>;
function setup(p = places) {
  const below = new FakeScene();
  const view = createDocumentView(below.proxy, p);
  view.setBodies([PART, ROOT]);
  return { below, view };
}

describe("a document without occurrences", () => {
  it("goes through unchanged: the same objects, the same ids", () => {
    const { below, view } = setup(PLAIN);
    expect(below.bodies[0]).toBe(PART);
    view.setSelection([body("b1")]);
    expect(below.selection).toEqual([body("b1")]);
    const heard = vi.fn<(...args: unknown[]) => void>();
    view.on("pick", heard);
    below.emit("pick", pickOf(body("b1") as SceneRef, [1, 2, 3]), {});
    expect(heard.mock.calls[0]![0]).toMatchObject({ ref: body("b1"), point: [1, 2, 3] });
    view.setRoom("root");
    expect(below.got.get("setPickScope")).toEqual([null]);
  });
});

describe("things at several places", () => {
  it("bodies share their arrays, each with its place", () => {
    const { below } = setup();
    expect(below.bodyIds().map(text).sort()).toEqual(["b1@i1", "b1@i3/i2", "b1@i4/i2", "b5"]);
    for (const b of below.bodies.slice(0, 3)) expect([b.positions, b.indices, b.edges]).toEqual([PART.positions, PART.indices, PART.edges]);
    expect(below.bodies[0]!.positions).toBe(PART.positions);
    const moved = bakedBody(placedBodies([PART], places).find((b) => text(b.id) === "b1@i4/i2")!);
    const to = expandPlaces(doc).find((p) => p.path === "i4/i2")!.at;
    const corner = applyPlacement(to, [PART.positions[3]!, PART.positions[4]!, PART.positions[5]!]);
    for (let k = 0; k < 3; k++) expect(moved.positions[3 + k]).toBeCloseTo(corner[k]!, 4);
  });

  it("a mark goes to every place, a click to the one that was clicked", () => {
    const { below, view } = setup();
    view.setSelection([body("b1")]);
    expect(below.selection).toHaveLength(3);
    expect(view.getSelection()).toEqual([body("b1")]);
    view.on("pick", (pick) => view.setSelection(pick ? [pick.ref] : []));
    below.emit("pick", pickOf(at(body("b1"), "i3/i2")), {});
    expect(below.selection).toEqual([at(body("b1"), "i3/i2")]);
    view.setSelection([body("b1")]);
    expect(below.selection).toHaveLength(3);
  });

  it("a point comes back in the coordinates of the part", () => {
    const { below, view } = setup();
    const heard = vi.fn<(...args: unknown[]) => void>();
    view.on("hover", heard);
    const to = expandPlaces(doc).find((p) => p.path === "i4/i2")!.at;
    below.emit("hover", pickOf(at(body("b1"), "i4/i2"), applyPlacement(to, [4, 3, 2])));
    const found = heard.mock.calls[0]![0] as PickResult;
    found.point.forEach((v, i) => expect(v).toBeCloseTo([4, 3, 2][i]!, 9));
  });

  it("new places get what the view was given before", () => {
    const { below, view } = setup();
    view.setSelection([body("b1")]);
    view.setBodyOpacity("b1", 0.4);
    view.setPlaces(scenePlaces({ ...doc, occurrences: doc.occurrences!.slice(0, 1).concat({ id: "i8", component: "h1", in: "root" }) }));
    expect(below.bodyIds().map(text).sort()).toEqual(["b1@i1", "b1@i8", "b5"]);
    expect(below.selection).toHaveLength(2);
    expect(below.got.get("setBodyOpacity")).toEqual([sceneIdOf("b1", "i8"), 0.4]);
  });
});

describe("the space of a running step", () => {
  it("is the only one things can be taken from", () => {
    const { below, view } = setup();
    const heard = vi.fn<(...args: unknown[]) => void>();
    view.on("pick", heard);
    view.setRoom("h1");
    const scope = below.got.get("setPickScope")![0] as (ref: SceneRef) => boolean;
    expect([scope(at(body("b1"), "i1")), scope(at(body("b5"), "")), scope({ kind: "plane", plane: "xy" })]).toEqual([true, false, false]);
    below.emit("pick", pickOf(at(body("b5"), "")), {});
    expect(heard.mock.calls[0]![0]).toBeNull();
    expect(view.offerPick(body("b5"))).toBe(false);
    view.setRoom(null);
    expect(below.got.get("setPickScope")).toEqual([null]);
  });

  it("belongs to the component a thing lies in, not to the one it is named by", () => {
    expect(liesInRoom(body("b2"), "h1", places)).toBe(true);
    expect(liesInRoom(body("b2"), "h2", places)).toBe(false);
    expect(liesInRoom({ kind: "plane", plane: "xy" }, "root", places)).toBe(true);
  });
});

describe("places that are being moved", () => {
  const to: Placement = { move: [7, 8, 9], turn: [0, 0, 0, 1] };

  it("take what lies in them along and give the view no new bodies", () => {
    const { below, view } = setup();
    const before = below.bodies;
    view.showMoved(new Map([["i4", to]]));
    const live = below.got.get("setLivePlacements")![0] as Map<SceneId, Placement>;
    expect([...live.keys()].map(text)).toEqual(["b1@i4/i2"]);
    // i2 lies at (10, 0, -5) in the assembly.
    live.get(sceneIdOf("b1", "i4/i2"))!.move.forEach((v, i) => expect(v).toBeCloseTo([17, 8, 4][i]!, 9));
    expect(below.bodies).toBe(before);
    view.showMoved(null);
    expect(below.got.get("setLivePlacements")).toEqual([null]);
  });

  it("a body that is drawn fainter for the moment is so at every place it is shown at", () => {
    const { below, view } = setup();
    view.setLiveFades(new Map([["b1", 0.25]]));
    const fades = below.got.get("setLiveFades")![0] as Map<SceneId, number>;
    expect(fades.size).toBe(places.placesOf("body", "b1").length);
    expect(new Set(fades.values())).toEqual(new Set([0.25]));
    view.setLiveFades(null);
    expect(below.got.get("setLiveFades")).toEqual([null]);
  });

  it("a sketch in a moved place follows, one that stays is not given again", () => {
    const sketch = (id: string): SketchData => ({ id, plane: { origin: [0, 0, 0], xAxis: [1, 0, 0], yAxis: [0, 1, 0] }, entities: [] });
    const { below, view } = setup();
    view.setSketches([sketch("f1")]);
    const origin = () => (below.got.get("setSketches")![0] as SketchData<SceneId>[]).find((s) => text(s.id) === "f1@i1")!.plane.origin;
    view.showMoved(new Map([["i1", to]]));
    expect(origin()).toEqual([7, 8, 9]);
    const count = below.counts.get("setSketches");
    view.showMoved(new Map([["i1", to]]));
    expect(below.counts.get("setSketches")).toBe(count);
    view.showMoved(null);
    expect(origin()).toEqual([0, 0, 0]);
    view.setSketches([sketch("f5")]);
    const stays = below.counts.get("setSketches");
    view.showMoved(new Map([["i1", to]]));
    expect(below.counts.get("setSketches")).toBe(stays);
  });
});

describe("a view that works in the coordinates of a part", () => {
  const there = expandPlaces(doc).find((p) => p.path === "i4/i2")!.at;
  const inPart = scenePlaces(doc, { view: "i4/i2", worked: "i4/i2" });
  const close = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 9));

  it("gives the camera its new numbers before any content, and back again", () => {
    const { below, view } = setup();
    const order: string[] = [];
    below.setBodies = (list) => { order.push("bodies"); below.bodies = list; };
    (below as unknown as { changeFrame: Listener }).changeFrame = (...args) => { order.push("frame"); below.got.set("changeFrame", args); };
    view.setPlaces(inPart);
    expect(order).toEqual(["frame", "bodies"]);
    const [turn] = below.got.get("changeFrame") as [Placement];
    close(applyPlacement(turn, applyPlacement(there, [1, 2, 3])), [1, 2, 3]);
    expect(below.bodies.find((b) => text(b.id) === "b1@i4/i2")!.at).toBeUndefined();
    view.setPlaces(places);
    const [back] = below.got.get("changeFrame") as [Placement];
    close(applyPlacement(back, [1, 2, 3]), applyPlacement(there, [1, 2, 3]));
    // The same coordinates again: the camera is left alone.
    order.length = 0;
    view.setPlaces(scenePlaces({ ...doc }));
    expect(order).toEqual(["bodies"]);
  });

  it("offers the origin of the part to its steps, and that of the document to nobody", () => {
    const { below, view } = setup(inPart);
    view.setRoom("h1");
    const scope = below.got.get("setPickScope")![0] as (ref: SceneRef) => boolean;
    expect([scope({ kind: "plane", plane: "xy" }), scope({ kind: "construction", stepId: "origin:x" } as unknown as SceneRef), scope(at(body("b5"), ""))]).toEqual([true, true, false]);
    // The part itself at its other place is pale and offers nothing.
    expect([scope(at(body("b1"), "i4/i2")), scope(at(body("b1"), "i1"))]).toEqual([true, false]);
    below.hit = pickOf({ kind: "plane", plane: "xy" }, [4, 5, 0]);
    expect(view.pick(1, 1)!.point).toEqual([4, 5, 0]);
    expect(view.placeOf({ kind: "plane", plane: "xy" })).toBe("i4/i2");
  });

  it("says where anything under the pointer lies, also what the room leaves out, and keeps the room", () => {
    const { below, view } = setup(inPart);
    view.setRoom("h1");
    below.hit = pickOf(at(body("b1"), "i1"));
    expect(view.pickAnywhere(1, 1)).toMatchObject({ ref: body("b1"), path: "i1", foreign: true });
    expect(below.got.get("setPickScope")![0]).not.toBeNull();
    below.hit = pickOf(at(body("b1"), "i4/i2"));
    expect(view.pickAnywhere(1, 1)).toMatchObject({ path: "i4/i2", foreign: false });
  });

  it("speaks the coordinates of the document to whoever works with several parts", () => {
    const { below, view } = setup(inPart);
    view.inDocument.worldToClient(applyPlacement(there, [1, 2, 3]));
    close(below.got.get("worldToClient")![0] as number[], [1, 2, 3]);
    const pose = { eye: [10, 0, 0], target: [0, 0, 0], up: [0, 0, 1], projection: "perspective" } as never;
    view.inDocument.setCameraPose(pose);
    const given = below.got.get("setCameraPose")![0] as { eye: [number, number, number] };
    close(applyPlacement(there, given.eye), [10, 0, 0]);
    expect(inDocument(view)).toBe(view.inDocument);
    expect(inDocument({} as Viewport)).toEqual({});
  });

  it("a moved place is shown where it goes in the document", () => {
    const { below, view } = setup(inPart);
    view.showMoved(new Map([["i1", { move: [7, 8, 9], turn: [0, 0, 0, 1] }]]));
    const live = below.got.get("setLivePlacements")![0] as Map<SceneId, Placement>;
    expect(live.has(sceneIdOf("b1", "i1"))).toBe(true);
    close(applyPlacement(there, applyPlacement(live.get(sceneIdOf("b1", "i1"))!, [0, 0, 0])), [7, 8, 9]);
  });

  it("the other places of the part are pale, its own is not", () => {
    const { below, view } = setup(inPart);
    view.setPale({ bodies: new Set(["b5"]), sketches: new Set() });
    const { bodies } = below.got.get("setPale")![0] as { bodies: ReadonlySet<SceneId> };
    expect([...bodies].map(text).filter((id) => /^b[15]/.test(id)).sort()).toEqual(["b1@i1", "b1@i3/i2", "b5"]);
  });
});
