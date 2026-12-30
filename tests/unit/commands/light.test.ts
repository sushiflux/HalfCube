// The commands of the lamps, lights and light groups through the real model layer: one undo step each, none when nothing changes, a refusal that says why, and a
// preview that touches the document only at its end.
import { describe, expect, it, vi } from "vitest";
import type { BodyView, ModelView } from "../../../app/src/model/editors.ts";
import type { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { boxView } from "../render/helpers.ts";
import { lampBox, xyz } from "../lights/helpers.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

const BODY = { id: "b900", name: "Block", createdBy: "f900", visible: true };
const STEP = { id: "f900", type: "box", name: "Block", component: "root", plane: { kind: "originPlane", plane: "xy" }, center: { x: 0, y: 0 }, width: { value: 40, unit: "mm" }, depth: { value: 20, unit: "mm" }, height: { value: 10, unit: "mm" }, operation: "newBody", body: "b900" };
const seat = { body: "b900", face: "f900:side0", point: xyz(20, 10, 10) };

/** The model shows this body, as if an engine had built it. */
function showing(model: HalfCubeModelImpl, body: BodyView): void {
  const { sync } = model as unknown as { sync: { getView(): ModelView } };
  const view = { ...sync.getView(), bodies: [body] };
  sync.getView = () => view;
}

function withBox() {
  const s = setup();
  s.store.commit((d) => ({ ...d, timeline: [STEP as never], components: d.components.map((c) => ({ ...c, bodies: [BODY] })) }));
  showing(s.model, lampBox("b900", [0, 0, 0], [40, 20, 10], "f900"));
  const depth = undoDepth(s.store);
  const run = async <R = { id?: string; changed: boolean }>(id: string, params: object): Promise<R> => okResult<R>((await s.commands.run(id, params)));
  return { ...s, run, steps: () => undoDepth(s.store) - depth };
}
const refusal = async (s: ReturnType<typeof withBox>, id: string, params: object) => {
  const answer = await s.commands.run(id, params);
  if (answer.ok) throw new Error("It was not refused.");
  return answer.error;
};

describe("the commands", () => {
  it("each is one undo step, and none when nothing changes", async () => {
    const s = withBox();
    const { id: lamp } = await s.run("lamp.create", { kind: "spot", seat });
    const { id: group } = await s.run("lightGroup.create", { members: [{ kind: "lamp", lamp }] });
    const calls: [string, object][] = [
      ["lamp.set", { lamps: [lamp], strength: 9, cone: 30 }],
      ["lamp.rename", { lamp, name: "Strahler" }],
      ["lamp.setTarget", { lamp, target: { point: xyz(0, 0, 40) } }],
      ["lamp.setSeat", { lamp, seat: { ...seat, point: xyz(5, 5, 10) } }],
      ["light.set", { members: [{ kind: "lamp", lamp }], on: false }],
      ["lightGroup.rename", { group, name: "Oben" }],
      ["lightGroup.set", { group, brightness: 0.5, on: false }],
      ["lightGroup.setColor", { group, color: "#ff0000" }],
      ["lightGroup.setGradient", { group, gradient: { colors: ["#ffa200", "#2f7bff"] } }],
      ["lightGroup.remove", { members: [{ kind: "lamp", lamp }] }],
      ["lightGroup.add", { group, members: [{ kind: "lamp", lamp }] }],
    ];
    let steps = 2;
    for (const [id, params] of calls) {
      expect([id, (await s.run(id, params)).changed, s.steps()]).toEqual([id, true, ++steps]);
      expect([id, (await s.run(id, params)).changed, s.steps()]).toEqual([id, false, steps]);
      expect(documentProblems(s.store.getSnapshot())).toEqual([]);
    }
    expect(s.store.getSnapshot().lamps).toMatchObject([{ name: "Strahler", cone: 30, strength: 9, color: "#ff0000", off: true }]);
    await s.run("lightGroup.delete", { group });
    await s.run("lamp.delete", { lamps: [lamp] });
    expect(s.steps()).toBe(steps + 2);
    expect(s.store.getSnapshot()).not.toHaveProperty("lamps");
    expect(s.store.getSnapshot().format).toBeLessThan(11);
    s.store.undo();
    expect(s.store.getSnapshot().lamps).toHaveLength(1);
  });

  it("say why something cannot be", async () => {
    const s = withBox();
    expect(await refusal(s, "lamp.create", { kind: "bulb", seat: { ...seat, face: "f900:gone" } })).toMatchObject({ code: "not_found", details: { reason: "not_there", kind: "face" } });
    expect(await refusal(s, "lamp.create", { kind: "strip", seat })).toMatchObject({ code: "invalid_params" });
    expect(await refusal(s, "lamp.set", { lamps: ["z1"], strength: 5 })).toMatchObject({ code: "not_found", details: { kind: "lamp" } });
    expect(await refusal(s, "lamp.set", { lamps: ["z1"], strength: 500 })).toMatchObject({ code: "invalid_params" });
    expect(await refusal(s, "light.set", { members: [{ kind: "face", body: "b900" }], on: true })).toMatchObject({ code: "invalid_params" });
    expect(s.steps()).toBe(0);
  });

  it("put a light on a body that has no such face only as missing, never by a crash", async () => {
    const s = withBox();
    const { id } = await s.run("lamp.create", { kind: "bulb", seat });
    showing(s.model, boxView("b900", [0, 0, 0], [1, 1, 1]));
    expect(await s.run("lamp.set", { lamps: [id], strength: 3 })).toMatchObject({ changed: true });
    expect(await s.run("lamp.delete", { lamps: [id] })).toMatchObject({ changed: true });
  });
});

describe("the preview", () => {
  it("shows a drag without a step and stores it as one at the end", async () => {
    const s = withBox();
    const { id: lamp } = await s.run("lamp.create", { kind: "spot", seat, strength: 10 });
    const steps = s.steps(), before = s.store.getSnapshot(), editor = s.model.lightEditor;
    expect(editor.shown(before)).toBe(before);
    for (const strength of [20, 30, 40]) expect(editor.preview({ command: "lamp.set", params: { lamps: [lamp!], strength } })).toBeNull();
    expect(editor.shown(before).lamps![0]!.strength).toBe(40);
    expect(editor.shown(before)).toBe(editor.shown(before));
    expect(s.store.getSnapshot()).toBe(before);
    expect(await editor.commit()).toMatchObject({ ok: true });
    expect(s.steps()).toBe(steps + 1);
    expect(s.store.getSnapshot().lamps![0]!.strength).toBe(40);
    expect(editor.getState()).toMatchObject({ current: null, waiting: [] });
    expect(await editor.commit()).toBeNull();
  });

  it("is taken back by cancel, shows nothing for a refusal, and can show a lamp that is not there yet", async () => {
    const s = withBox(), before = s.store.getSnapshot(), editor = s.model.lightEditor, heard = vi.fn<() => void>();
    editor.subscribe(heard);
    expect(editor.preview({ command: "lamp.create", params: { kind: "bulb", seat } })).toBeNull();
    expect(editor.shown(before).lamps).toHaveLength(1);
    expect(editor.preview({ command: "lamp.create", params: { kind: "bulb", seat: { ...seat, face: "gone" } } })).toMatchObject({ reason: "not_there" });
    expect(editor.shown(before).lamps).toHaveLength(1);
    editor.cancel();
    expect(editor.shown(before)).toBe(before);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(s.steps()).toBe(0);
  });

  it("ends when undo takes away what is dragged, and does not come back with it; another change leaves it", async () => {
    const s = withBox(), editor = s.model.lightEditor;
    const { id: other } = await s.run("lamp.create", { kind: "bulb", seat });
    const { id: lamp } = await s.run("lamp.create", { kind: "spot", seat, strength: 10 });
    editor.preview({ command: "lamp.set", params: { lamps: [lamp!], strength: 90 } });
    await s.run("lamp.set", { lamps: [other], strength: 7 });
    expect(editor.getState().current).not.toBeNull();
    // A body the model does not show at the moment is still there.
    editor.preview({ command: "lamp.setSeat", params: { lamp: lamp!, seat: { ...seat, point: xyz(1, 1, 10) } } });
    showing(s.model, boxView("b901", [0, 0, 0], [1, 1, 1]));
    s.store.undo();
    expect(editor.getState().current).not.toBeNull();
    s.store.undo();
    expect(editor.getState().current).toBeNull();
    s.store.redo();
    expect(editor.shown(s.store.getSnapshot())).toBe(s.store.getSnapshot());
    expect(s.store.getSnapshot().lamps!.find((l) => l.id === lamp)!.strength).toBe(10);
  });
});
