// A sheet does not claim more than is true: failed steps are said on it and before the PDF, title and material follow the part until the user writes his own, and
// answers about another state of the model are neither shown nor kept.
import { describe, expect, it, vi } from "vitest";
import type { Drawing } from "../../../app/src/document/types.ts";
import { failedSteps } from "../../../app/src/drawing/failed-steps.ts";
import { readDimension } from "../../../app/src/drawing/state.ts";
import type { SheetScene } from "../../../app/src/drawing/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { pdfNotes } from "../../../app/src/screens/main/drawing/output/pdf-export.ts";
import { okResult } from "../commands/helpers.ts";
import { drawingModel } from "./fake-drawing-engine.ts";

const english: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);
const textsOf = (scene: SheetScene, field?: string) => scene.marks.flatMap((m) => (m.kind === "text" && (field === undefined || (m.owner.kind === "title" && m.owner.id === field)) ? [m] : []));
const fieldValue = (scene: SheetScene, field: string) => textsOf(scene, field)[1]?.text ?? "";

async function opened(prepare?: (s: ReturnType<typeof drawingModel>) => void) {
  const s = drawingModel("bracket");
  prepare?.(s);
  const { drawing } = okResult<{ drawing: Drawing }>(await s.commands.run("drawing.create", {}));
  s.service.open(drawing.id);
  await vi.waitFor(() => expect(s.service.getState().phase).toBe("ready"));
  const scene = async () => {
    await vi.waitFor(() => expect(s.service.getState().phase).toBe("ready"));
    return s.service.getState().scene!;
  };
  return { ...s, id: drawing.id, scene };
}

describe("a failed step of a shown body", () => {
  it("is said on the sheet, on paper too, and as important before the PDF", async () => {
    const s = await opened((setup) => setup.engine.control.failedSteps.add("f36"));
    const scene = await s.scene();
    const name = s.store.getSnapshot().timeline.find((f) => f.id === "f36")!.name;
    expect(scene.warnings).toContainEqual({ kind: "stepFailed", step: "f36", name });
    const written = textsOf(scene).filter((m) => m.text.includes(name) && m.text.startsWith("Incomplete"));
    expect(written).toHaveLength(1);
    expect(written[0]!.screenOnly).toBeUndefined();
    expect(pdfNotes(english, scene, (v) => v)).toContainEqual({ id: "stepFailed", tone: "important", text: expect.stringContaining(name) as string });
  });

  it("counts only where it makes, changes or ends a shown body", async () => {
    const s = await opened();
    const doc = s.store.getSnapshot();
    const state = (id: string) => ({ steps: [{ featureId: id, state: "error" as const, cached: false, ms: 0 }] });
    expect(failedSteps(doc, state("f36"), [{ body: "b27" }]).map((f) => f.step)).toEqual(["f36"]);
    expect(failedSteps(doc, state("f36"), [{ body: "b99" }])).toEqual([]);
    // A sketch counts through the step that needs it, which fails then as well.
    expect(failedSteps(doc, state("f35"), [{ body: "b27" }])).toEqual([]);
    expect((await s.scene()).warnings.filter((w) => w.kind === "stepFailed")).toEqual([]);
  });
});

describe("title and material", () => {
  it("are not stored and follow the part until the user writes his own", async () => {
    const s = await opened();
    const title = () => s.store.getSnapshot().drawings![0]!.sheets[0]!.title;
    expect(title()).toEqual({});
    expect(fieldValue(await s.scene(), "material")).toBe("Stahl");

    okResult(await s.commands.run("body.setMaterial", { bodies: ["b27"], library: "al6061" }));
    expect(fieldValue(await s.scene(), "material")).toContain("6061");
    okResult(await s.commands.run("drawing.rename", { id: s.id, name: "Blatt 7" }));
    okResult(await s.commands.run("component.rename", { component: "root", name: "Halter" }));
    expect(fieldValue(await s.scene(), "title")).toBe("Halter");

    okResult(await s.commands.run("drawing.setTitle", { id: s.id, material: "Stahl verzinkt", title: "Eigener Titel" }));
    okResult(await s.commands.run("component.rename", { component: "root", name: "Winkel" }));
    expect(fieldValue(await s.scene(), "title")).toBe("Eigener Titel");
    expect(fieldValue(await s.scene(), "material")).toBe("Stahl verzinkt");

    okResult(await s.commands.run("drawing.setTitle", { id: s.id, material: null, title: null }));
    expect(title()).toEqual({});
    expect(fieldValue(await s.scene(), "title")).toBe("Winkel");
    expect(fieldValue(await s.scene(), "material")).toContain("6061");
  });
});

describe("an answer about another state of the model", () => {
  const target = { kind: "component", component: "root" } as const;
  const anchors = [{ kind: "extent", axis: "x", end: "low" }] as const;

  it("is refused to a command and not kept", async () => {
    const s = drawingModel("bracket");
    s.engine.control.revisionShift = 1;
    await expect(s.service.measureAnchors(target, anchors)).rejects.toMatchObject({ problem: { code: "model_busy" } });
    s.engine.control.revisionShift = 0;
    const before = s.engine.count("drawing.anchors");
    await s.service.measureAnchors(target, anchors);
    expect(s.engine.count("drawing.anchors")).toBe(before + 1);
  });

  it("is not stored under the state of before when the model changes during a measurement", async () => {
    const s = drawingModel("bracket");
    await vi.waitFor(() => expect(s.model.getModelView().pending).toBe(false));
    s.engine.control.hold.add("drawing.facts");
    const measuring = s.service.measureTarget(target);
    const failure = measuring.then(() => null, (error: unknown) => error);
    await vi.waitFor(() => expect(s.engine.held).toHaveLength(1));
    const revision = s.model.getModelView().revision;
    okResult(await s.commands.run("timeline.setSuppressed", { steps: ["f39"], suppressed: true }));
    await vi.waitFor(() => expect(s.model.getModelView()).toMatchObject({ pending: false }));
    expect(s.model.getModelView().revision).toBeGreaterThan(revision);
    s.engine.control.hold.clear();
    s.engine.release();
    expect(await failure).toMatchObject({ problem: { code: "model_busy" } });
    const asked = s.engine.count("drawing.anchors");
    await s.service.measureTarget(target);
    expect(s.engine.count("drawing.anchors")).toBe(asked + 1);
  });

  it("leaves the open sheet with a problem instead of a wrong number", async () => {
    const s = drawingModel("bracket");
    const { drawing } = okResult<{ drawing: Drawing }>(await s.commands.run("drawing.create", {}));
    s.engine.control.revisionShift = 1;
    s.engine.control.version = "-new";
    okResult(await s.commands.run("timeline.setSuppressed", { steps: ["f39"], suppressed: true }));
    s.service.open(drawing.id);
    await vi.waitFor(() => expect(s.service.getState()).toMatchObject({ phase: "failed", problem: { code: "broken_answer" } }));
  });
});

describe("what a sheet cannot say", () => {
  it("is not lost where a view takes no dimensions, only unknown", () => {
    const d = { id: "z9", view: "z2", kind: "distance", a: { kind: "vertex", at: { body: "b1" }, vertex: "v1" }, b: { kind: "vertex", at: { body: "b1" }, vertex: "v2" }, place: { kind: "row", side: "below", row: 0 }, was: 40 } as const;
    // Even with no body left, which in a straight view would be a lost reference.
    expect(readDimension(d, "pictorial", [], undefined)).toEqual({ state: "unknown", value: 40 });
    expect(readDimension(d, "front", [], undefined).state).toBe("lost");
  });

  it("names an opening without a depth in its own words, as important before the PDF", () => {
    const scene = { warnings: [{ kind: "openingWithoutDimension", face: "f", edges: ["e"], missing: "depth" }], dimensions: new Map() } as unknown as SheetScene;
    expect(pdfNotes(english, scene, (v) => v)).toEqual([{ id: "openingDepths", tone: "important", text: "1 cut-out does not say how deep it is. Write the depth as a note on the sheet." }]);
  });
});
