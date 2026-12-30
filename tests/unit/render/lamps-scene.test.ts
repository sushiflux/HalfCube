// The lamps of the user in the scene of a picture: where they stand, how much they give off, and that a project without lit lamps gives the scene it always gave.
import { describe, expect, it } from "vitest";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { checkScene } from "../../../app/src/render/check.ts";
import { readToProgram, type SceneMessage } from "../../../app/src/render/generated/protocol.ts";
import { DEFAULT_RENDER_SETUP, withRenderSetup } from "../../../app/src/document/render-setup.ts";
import { withSurface } from "../../../app/src/materials/surface-edit.ts";
import { GLOW_AREA_SHARE } from "../../../app/src/render/glow-light.ts";
import { buildScene, sceneBounds, takeSnapshot } from "../../../app/src/render/scene.ts";
import { DEFAULT_FOV_Y, defaultView, poseOfView } from "../../../app/src/viewport/camera.ts";
import { changed, lampBox, mapOf, xyz } from "../lights/helpers.ts";
import { docWith, modelView } from "./helpers.ts";

const box = lampBox("b1", [0, 0, 0], [40, 20, 10]);
const bodies = mapOf(box), pose = poseOfView(defaultView(), { width: 800, height: 600, fovY: DEFAULT_FOV_Y });
const plain = withRenderSetup(docWith([{ id: "b1" }]), { ...DEFAULT_RENDER_SETUP, mood: "dark" });
const seat = { body: "b1", face: "f1:side0", point: xyz(20, 10, 10) };
const snapshot = (doc: HalfCubeDocument) => takeSnapshot(doc, modelView(box), pose)!;
const read = (message: SceneMessage, bytes: number): void => checkScene(readToProgram(message, bytes) as SceneMessage);
const scene = (doc: HalfCubeDocument) => buildScene(snapshot(doc), new Map(), 1);

describe("the lamps in the scene", () => {
  it("each kind is one plain shape in metres about the middle, and the reader takes it", () => {
    let doc = plain;
    for (const kind of ["bulb", "spot", "panel"] as const) doc = changed(doc, bodies, { command: "lamp.create", params: { kind, seat, strength: 50, color: "#ffffff" } }).doc;
    doc = changed(doc, bodies, { command: "lamp.create", params: { kind: "strip", seat: { body: "b1", edge: "f1:edge" }, strength: 50, color: "#ffffff" } }).doc;
    const { message, payload } = scene(doc);
    expect(() => read(message, payload.byteLength)).not.toThrow();
    expect(message.lamps!.map((l) => l.kind)).toEqual(["ball", "spot", "area", "area"]);
    const { radius, center } = sceneBounds(snapshot(doc)), square = (50 * GLOW_AREA_SHARE * radius ** 2) / 1e6;
    // A ball gives a quarter of its surface times its brightness to every side.
    expect(message.lamps!.map((l) => l.intensity.g / square)).toEqual([0.25, 0.25, 1, 1].map((v) => expect.closeTo(v, 6)));
    expect(message.lamps![0]!.center.x * 1000 + center[0]).toBeCloseTo(20, 6);
    expect(message.lamps![1]!.angle).toBeCloseTo(Math.PI / 4, 6);
    // They face up, away from the box: the normal is right x up.
    for (const { right: r, up: u } of message.lamps!.slice(0, 3)) expect(r.x * u.y - r.y * u.x).toBeCloseTo(-1, 6);
  });

  it("everything off gives exactly the scene without lights", () => {
    const glow = withSurface(plain, { kind: "bodies", targets: { bodies: ["b1"] } }, { kind: "glow", glow: { on: true, color: "#ff0000", strength: 30 } }, () => "y70");
    if (!glow.ok) throw new Error("no glow");
    let { doc } = glow;
    const made = changed(doc, bodies, { command: "lamp.create", params: { kind: "bulb", seat } });
    const lit = scene(made.doc);
    expect(lit.message.lamps).toHaveLength(1);
    doc = changed(made.doc, bodies, { command: "light.set", params: { members: [{ kind: "lamp", lamp: made.id! }, { kind: "body", body: "b1" }], on: false } }).doc;
    const byOne = scene(doc), none = scene(plain);
    expect(JSON.stringify(byOne.message)).toBe(JSON.stringify(none.message));
    expect(new Uint8Array(byOne.payload)).toEqual(new Uint8Array(none.payload));
    const group = changed(made.doc, bodies, { command: "lightGroup.create", params: { members: [{ kind: "lamp", lamp: made.id! }, { kind: "component", component: "root" }] } });
    const together = scene(changed(group.doc, bodies, { command: "lightGroup.set", params: { group: group.id!, on: false } }).doc);
    expect(JSON.stringify(together.message)).toBe(JSON.stringify(none.message));
  });

  it("refuses a lamp that is no lamp", () => {
    const { message, payload } = scene(changed(plain, bodies, { command: "lamp.create", params: { kind: "spot", seat } }).doc);
    const lamp = message.lamps![0]!;
    const bad = [{ ...lamp, width: 0 }, { ...lamp, angle: 4 }, { ...lamp, intensity: { r: -1, g: 0, b: 0 } }, { ...lamp, right: { x: 5, y: 0, z: 0 } }, { ...lamp, center: { x: Number.NaN, y: 0, z: 0 } }];
    for (const l of bad) expect(() => read({ ...message, lamps: [l] }, payload.byteLength)).toThrow(/lamps\[0\]/);
  });
});
