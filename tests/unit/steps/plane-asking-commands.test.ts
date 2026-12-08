// Every command that asks for a plane shows and offers the planes of a user coordinate system from the start: the view shows them when the pick kinds
// contain "construction" or setPlaneChoice(true) is on, and it lets a click pick them only when the kinds contain "construction". This lists the commands
// and checks each one's kinds; the two commands that stand on a plane (the primitives, the coil) read the pick back through constructionPlaneOf.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Feature } from "../../../app/src/document/types.ts";
import type { StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { alignViewKinds } from "../../../app/src/steps/move/pick.ts";
import { MIRROR_PICK_KINDS } from "../../../app/src/steps/mirror/mirror-pick.ts";
import { constructionPlaneOf } from "../../../app/src/steps/primitive-common/construction-plane.ts";
import { AXIS_METHODS, entitiesOf, PLANE_METHODS, POINT_METHODS } from "../../../app/src/steps/construction-common/methods.ts";
import { DIRECTION_PICK_KINDS, entityKindsOf } from "../../../app/src/ui/feature-dialog/geom-pick.ts";
import { coordinateSystemPartId } from "../../../app/src/viewport/construction-pick.ts";

const ALL_METHODS = [...PLANE_METHODS, ...AXIS_METHODS, ...POINT_METHODS];
const source = (path: string): string => readFileSync(resolve(__dirname, "../../../app/src", path), "utf8");

describe("the commands that ask for a plane offer the construction planes", () => {
  it("offer 'construction' (the planes of a coordinate system) through the kinds the field takes", () => {
    expect(MIRROR_PICK_KINDS).toContain("construction");
    expect(alignViewKinds("to", "plane")).toContain("construction");
    expect(alignViewKinds("to", null)).toContain("construction");
    expect(entityKindsOf(["plane", "face"])).toContain("construction"); // the neutral plane of the draft, the target of the face replacement
    expect(entityKindsOf(DIRECTION_PICK_KINDS)).toContain("construction"); // the directions of the draft, the splits and the other direction fields
    // Every plane field of a construction method (planes and the methods that take one) takes the construction planes too.
    const planeFieldMethods = ALL_METHODS.filter((method) => entitiesOf(method).includes("plane"));
    expect(planeFieldMethods.length).toBeGreaterThan(0);
    expect(planeFieldMethods.filter((method) => !entitiesOf(method).includes("construction"))).toEqual([]);
  });

  it.each([
    ["new sketch", "screens/main/use-sketch-plane-pick.ts"],
    ["primitives (box, cylinder, sphere, torus)", "steps/primitive-common/ui-hook.tsx"],
    ["coil", "steps/coil/ui.tsx"],
    ["split body (tool plane)", "steps/splitBody/ui.tsx"],
    ["split face (tool plane)", "steps/splitFace/ui.tsx"],
    ["emboss", "steps/emboss/ui.tsx"],
    ["revolve", "steps/revolve/ui.tsx"],
    ["loft", "steps/loft/ui.tsx"],
    ["pattern", "steps/pattern/ui.tsx"],
  ])("%s lists 'construction' in its pick kinds", (_name, file) => {
    const text = source(file);
    const call = /setPickKinds\(([^;]*)\);/s.exec(text);
    expect(call).not.toBeNull();
    expect(text).toMatch(/setPickKinds\([^;]*"construction"/s);
  });

  it.each([
    ["new sketch", "screens/main/use-sketch-plane-pick.ts"],
    ["primitives", "steps/primitive-common/ui-hook.tsx"],
    ["coil", "steps/coil/ui.tsx"],
  ])("%s, a plane chooser, also switches on the plane choice of the view", (_name, file) => {
    expect(source(file)).toContain("setPlaneChoice(true)");
  });
});

describe("the plane a construction pick stands for (the primitives and the coil)", () => {
  const step = (featureId: string, extra: Partial<StepStatus> = {}): StepStatus => ({ featureId, state: "ok", cached: false, ms: 0, ...extra });
  const frame = { origin: { x: 0, y: 0, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 0, z: 1 } };
  const timeline = [{ id: "f4", type: "constructionPlane" }, { id: "f5", type: "constructionAxis" }] as unknown as Feature[];

  it("is a plane of a coordinate system that was built", () => {
    const steps = [step("f7", { frame })];
    expect(constructionPlaneOf(timeline, steps, coordinateSystemPartId("f7", "xz"))).toEqual({ kind: "coordinateSystem", step: "f7", part: "xz" });
  });

  it("is nothing for a coordinate system that failed, one of its axes or its origin point", () => {
    expect(constructionPlaneOf(timeline, [step("f7", { state: "error" })], coordinateSystemPartId("f7", "xy"))).toBeNull();
    expect(constructionPlaneOf(timeline, [step("f7", { frame })], coordinateSystemPartId("f7", "x"))).toBeNull();
    expect(constructionPlaneOf(timeline, [step("f7", { frame })], coordinateSystemPartId("f7", "origin"))).toBeNull();
  });

  it("is a construction plane that was built, and nothing for an axis step or a plane that is not built", () => {
    const steps = [step("f4", { datum: { kind: "plane", origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 1 } } }), step("f5", { datum: { kind: "axis", origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 1 } } })];
    expect(constructionPlaneOf(timeline, steps, "f4")).toMatchObject({ kind: "construction", step: "f4" });
    expect(constructionPlaneOf(timeline, steps, "f5")).toBeNull();
    expect(constructionPlaneOf(timeline, [step("f4")], "f4")).toBeNull();
  });
});
