// The lamps in the 3D view: only while a view is attached, at the places the bodies are drawn at, and with the word which lamps it leaves out.
import { expect, it, vi } from "vitest";
import type { Placement } from "../../../app/src/assembly/placement.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { LampsInView } from "../../../app/src/lights/lamps-in-view.ts";
import { sceneIdOf, type SceneId } from "../../../app/src/viewport/scene-id.ts";
import type { ViewGroup } from "../../../app/src/viewport/view-group.ts";
import { MAX_VIEW_LIGHTS, type ViewLight } from "../../../app/src/viewport/view-lights.ts";
import { docWith } from "../render/helpers.ts";
import { at, changed, lampBox, mapOf, QUARTER, xyz } from "./helpers.ts";

type Moved = (placements: ReadonlyMap<SceneId, Placement> | null, whole?: Placement) => void;
function fakeView(bodies = [{ id: sceneIdOf("b1", ""), at: undefined }] as ReturnType<ViewGroup["bodiesGiven"]>) {
  let moved: Moved = () => undefined;
  const setLights = vi.fn<(lights: readonly ViewLight[]) => void>(), off = vi.fn<() => void>();
  let given = bodies;
  return { setLights, off, bodiesGiven: () => given, give: (next: typeof given) => ((given = next), moved(null)), onMoved: (listener: Moved) => ((moved = listener), off), move: (...args: Parameters<Moved>) => moved(...args), last: () => setLights.mock.lastCall![0] };
}
const bodies = mapOf(lampBox("b1", [-20, -10, 0], [40, 20, 10]));
const plain = docWith([{ id: "b1" }]);
const lamps = (count: number): HalfCubeDocument => {
  let doc = plain;
  for (let i = 0; i < count; i++) ({ doc } = changed(doc, bodies, { command: "lamp.create", params: { kind: "bulb", seat: { body: "b1", face: "f1:side0", point: xyz(10, 5, 10) }, strength: 1 + (i % 100) } }));
  return doc;
};
const shown = (doc: HalfCubeDocument) => ({ doc, bodies });

it("without lamps nothing is told to the view", () => {
  const view = fakeView(), inView = new LampsInView();
  const off = inView.attach(view);
  inView.show(shown(plain));
  view.move(new Map(), undefined);
  inView.show(null);
  off();
  expect(view.setLights).not.toHaveBeenCalled();
  expect(view.off).toHaveBeenCalledOnce();
});

it("lights the view while it is attached and goes along with the bodies", () => {
  const view = fakeView(), inView = new LampsInView();
  inView.show(shown(lamps(1)));
  expect(view.setLights).not.toHaveBeenCalled();
  const off = inView.attach(view);
  const [x, y, z] = view.last()[0]!.position;
  expect([x, y]).toEqual([10, 5]);
  const turned = at([0, 0, 0], QUARTER);
  view.move(new Map([[sceneIdOf("b1", ""), turned]]), turned);
  [-5, 10, z].forEach((v, i) => expect(view.last()[0]!.position[i]).toBeCloseTo(v, 9));
  view.move(null, undefined);
  expect(view.last()[0]!.position).toEqual([x, y, z]);
  off();
  expect(view.last()).toEqual([]);
});

it("a body that comes after the document, or goes, takes its lamp with it", () => {
  const view = fakeView([]), inView = new LampsInView();
  inView.attach(view);
  inView.show(shown(lamps(1)));
  expect(view.setLights).not.toHaveBeenCalled();
  view.give([{ id: sceneIdOf("b1", "") }]);
  expect(view.last()).toHaveLength(1);
  view.give([]);
  expect(view.last()).toEqual([]);
});

it("says which lamps the view leaves out, the weakest", () => {
  const view = fakeView(), inView = new LampsInView(), heard = vi.fn<() => void>(), doc = lamps(MAX_VIEW_LIGHTS + 2);
  inView.subscribe(heard);
  const off = inView.attach(view);
  inView.show(shown(doc));
  expect(view.last()).toHaveLength(MAX_VIEW_LIGHTS);
  expect(inView.getState().left).toHaveLength(2);
  expect(heard).toHaveBeenCalledOnce();
  inView.show(shown(doc));
  expect(heard).toHaveBeenCalledOnce();
  off();
  expect(inView.getState().left).toEqual([]);
});
