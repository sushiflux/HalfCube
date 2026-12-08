// OK (and Enter, which calls the same function) never stores a step from a field that does not read: a crossing number or a position that is
// invalid keeps the dialog open and the document unchanged, instead of storing the last value that did read.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GeomRef } from "../../../app/src/document/types.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { DatumCommand } from "../../../app/src/steps/construction-common/datum-command.ts";
import { startVerdict } from "../../../app/src/steps/construction-common/use-datum-step.tsx";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, undoDepth } from "../commands/helpers.ts";

const l1: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "l1" };
const xy: GeomRef = { kind: "originPlane", plane: "xy" };
const settle = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const model = new HalfCubeModelImpl(fakeEngine().link, faceJoinDocument(), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  const command = new DatumCommand(model, { type: "constructionPoint", defaultName: (n) => `Punkt${n}`, settings: () => model.document.getSnapshot().settings, decimalComma: true }, null);
  return { command, store: model.document };
}

describe("confirming a construction step with a field that does not read", () => {
  it("does not store the old crossing number after an invalid one was typed, and stores the new one once it reads", async () => {
    const { command, store } = setup();
    command.begin("curvePlane");
    command.setRef("curve", l1);
    command.setRef("plane", xy);
    command.setWhichText("2");
    command.setWhichText("abc");
    await settle();
    const depth = undoDepth(store);
    const timeline = store.getSnapshot().timeline.length;
    expect(await command.confirm()).toBe(false);
    expect(command.getState()).toMatchObject({ phase: "dialog", whichOk: false, confirming: false });
    expect([undoDepth(store), store.getSnapshot().timeline.length]).toEqual([depth, timeline]);
    command.setWhichText("3");
    await settle();
    expect(await command.confirm()).toBe(true);
    command.cancel();
  });

  it("does not store a share outside 0 to 1", async () => {
    const { command, store } = setup();
    command.begin("pointAlongPath");
    command.setPath([l1]);
    command.setText("1,2");
    await settle();
    const depth = undoDepth(store);
    expect(await command.confirm()).toBe(false);
    expect(command.getState().phase).toBe("dialog");
    expect(undoDepth(store)).toBe(depth);
    command.cancel();
  });
});

describe("pressing the tool of a way", () => {
  const idle = { active: false, method: null, mode: "create" } as const;
  afterEach(() => {
    vi.doUnmock("../../../app/src/steps/construction-common/ready-planes.ts");
    vi.doUnmock("../../../app/src/steps/construction-common/ready-axes.ts");
    vi.doUnmock("../../../app/src/steps/construction-common/ready-points.ts");
    vi.resetModules();
  });
  it("starts every way that is switched on, as shipped", () => {
    expect(startVerdict("tangent", idle)).toBe("start");
    expect(startVerdict("twoCurves", idle)).toBe("start");
    expect(startVerdict("offset", idle)).toBe("start");
  });
  it("does not start a way its package has not switched on, and starts the others", async () => {
    vi.resetModules();
    vi.doMock("../../../app/src/steps/construction-common/ready-planes.ts", () => ({ READY_PLANE_METHODS: [] }));
    vi.doMock("../../../app/src/steps/construction-common/ready-axes.ts", () => ({ READY_AXIS_METHODS: [] }));
    vi.doMock("../../../app/src/steps/construction-common/ready-points.ts", () => ({ READY_POINT_METHODS: ["at"] }));
    const { startVerdict: verdict } = await import("../../../app/src/steps/construction-common/use-datum-step.tsx");
    expect(verdict("tangent", idle)).toBe("refuse");
    expect(verdict("twoCurves", idle)).toBe("refuse");
    expect(verdict("at", idle)).toBe("start");
    expect(verdict("offset", idle)).toBe("start");
  });
  it("ends the running new step on the same tool and ignores any other press while a command runs", () => {
    expect(startVerdict("offset", { active: true, method: "offset", mode: "create" })).toBe("end");
    expect(startVerdict("offset", { active: true, method: "offset", mode: "edit" })).toBe("ignore");
    expect(startVerdict("angle", { active: true, method: "offset", mode: "create" })).toBe("ignore");
  });
});
