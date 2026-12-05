// The commands that edit the timeline: timeline.delete, timeline.setSuppressed, timeline.rollTo, timeline.rename and body.rename. Parameters,
// answers, refusals with their reason, one undo step per call, and when they are not available.
import { describe, expect, it } from "vitest";
import { fixture, sketch } from "../model/timeline-fixture.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

function loaded(doc = fixture()) {
  const s = setup();
  s.store.load(doc);
  return s;
}

describe("timeline.delete", () => {
  it("deletes a step with its dependents and its bodies as one undo step and answers what went", async () => {
    const { commands, store } = loaded();
    const base = undoDepth(store);
    const answer = okResult(await commands.run("timeline.delete", { steps: ["f2"] }));
    expect(answer).toEqual({
      deleted: ["f2", "f3", "f4"],
      requested: ["f2"],
      dependents: ["f3", "f4"],
      removedBodies: ["b1"],
      changedBodies: [],
      removedAnalyses: [],
      trimmedAnalyses: [],
    });
    expect(store.getSnapshot().timeline.map((f) => f.id)).toEqual(["f1", "f5", "f6", "f7"]);
    expect(undoDepth(store)).toBe(base + 1);
    store.undo();
    expect(store.getSnapshot().timeline).toHaveLength(7);
    expect(store.getSnapshot().components[0]?.bodies).toHaveLength(2);
  });

  it("answers not_found for an id the document does not have and changes nothing", async () => {
    const { commands, store } = loaded();
    const before = store.getSnapshot();
    expect(await commands.run("timeline.delete", { steps: ["f2", "zz"] })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "zz" } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("checks its parameters", async () => {
    const { commands } = loaded();
    expect(await commands.run("timeline.delete", {})).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("timeline.delete", { steps: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("timeline.delete", { steps: [""] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("is refused with the reason while a formula that stays uses a dimension that goes", async () => {
    const doc = fixture();
    const timeline = [...doc.timeline];
    timeline[0] = sketch("f1", "Skizze1", {}, { number: 0 });
    const { commands, store } = loaded({ ...doc, nextParameter: 1, timeline, parameters: [{ id: "q1", name: "Breite", value: { value: 12, unit: "mm" }, expression: "d0 + 2 mm" }] });
    const before = store.getSnapshot();
    const answer = await commands.run("timeline.delete", { steps: ["f1"] });
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "formula_in_use" } } });
    expect(answer.ok ? "" : answer.error.message).toContain("Breite");
    expect(store.getSnapshot()).toBe(before);
  });

  it("waits while a sketch is open and answers busy during a gesture", async () => {
    const { commands, store } = loaded();
    expect(okResult(await commands.run("sketch.edit", { sketch: "f1" }))).toBeDefined();
    expect(await commands.run("timeline.delete", { steps: ["f5"] })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "sketch_open" } } });
    expect(commands.availability("timeline.delete")).toMatchObject({ available: false, reason: "sketch_open" });
    expect(commands.availability("timeline.rollTo")).toMatchObject({ available: false });
    expect(commands.availability("timeline.setSuppressed")).toMatchObject({ available: false });
    expect(commands.availability("timeline.rename")).toEqual({ available: true });
    okResult(await commands.run("sketch.finish", {}));
    const group = store.beginGroup();
    expect(await commands.run("timeline.delete", { steps: ["f5"] })).toMatchObject({ ok: false, error: { code: "busy" } });
    group.close();
    expect(store.getSnapshot().timeline).toHaveLength(7);
  });
});

describe("timeline.setSuppressed", () => {
  it("switches steps off and on, one undo step each, and names the steps that follow", async () => {
    const { commands, store } = loaded();
    const base = undoDepth(store);
    expect(okResult(await commands.run("timeline.setSuppressed", { steps: ["f1"], suppressed: true }))).toEqual({ steps: ["f1"], suppressed: true, changed: true, alsoSuppressed: ["f2", "f3", "f4"] });
    expect(store.getSnapshot().timeline[0]).toMatchObject({ suppressed: true });
    expect(undoDepth(store)).toBe(base + 1);
    expect(okResult(await commands.run("timeline.setSuppressed", { steps: ["f1"], suppressed: true }))).toMatchObject({ changed: false });
    expect(undoDepth(store)).toBe(base + 1);
    expect(okResult(await commands.run("timeline.setSuppressed", { steps: ["f1"], suppressed: false }))).toMatchObject({ changed: true, alsoSuppressed: [] });
    expect(store.getSnapshot().timeline[0]).not.toHaveProperty("suppressed");
  });

  it("answers not_found and checks its parameters", async () => {
    const { commands } = loaded();
    expect(await commands.run("timeline.setSuppressed", { steps: ["zz"], suppressed: true })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("timeline.setSuppressed", { steps: ["f1"] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("timeline.setSuppressed", { steps: [], suppressed: true })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });
});

describe("timeline.rollTo", () => {
  it("puts the marker before a step and at the end", async () => {
    const { commands, store } = loaded();
    expect(okResult(await commands.run("timeline.rollTo", { before: "f5" }))).toEqual({ before: "f5", changed: true });
    expect(store.getSnapshot().rollbackBefore).toBe("f5");
    expect(okResult(await commands.run("timeline.rollTo", { before: "f5" }))).toMatchObject({ changed: false });
    expect(okResult(await commands.run("timeline.rollTo", {}))).toEqual({ before: null, changed: true });
    expect(store.getSnapshot()).not.toHaveProperty("rollbackBefore");
  });

  it("answers not_found, and a new sketch is inserted at the marker with the marker staying before the same step", async () => {
    const { commands, store } = loaded();
    expect(await commands.run("timeline.rollTo", { before: "zz" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    await commands.run("timeline.rollTo", { before: "f5" });
    okResult(await commands.run("sketch.create", { plane: "xy" }));
    const timeline = store.getSnapshot().timeline;
    expect(timeline.map((f) => f.id)).toEqual(["f1", "f2", "f3", "f4", expect.stringMatching(/^f\d+$/), "f5", "f6", "f7"]);
    expect(timeline[4]?.type).toBe("sketch");
    expect(timeline[4]?.name).toBe("Skizze4");
    expect(store.getSnapshot().rollbackBefore).toBe("f5");
  });
});

describe("timeline.rename and body.rename", () => {
  it("renames a step and a body as one undo step each", async () => {
    const { commands, store } = loaded();
    const base = undoDepth(store);
    expect(okResult(await commands.run("timeline.rename", { step: "f1", name: " Grundriss " }))).toEqual({ name: "Grundriss", changed: true });
    expect(okResult(await commands.run("body.rename", { body: "b1", name: "Platte" }))).toEqual({ name: "Platte", changed: true });
    expect(store.getSnapshot().timeline[0]?.name).toBe("Grundriss");
    expect(store.getSnapshot().components[0]?.bodies[0]?.name).toBe("Platte");
    expect(undoDepth(store)).toBe(base + 2);
  });

  it("refuses a name that is empty, too long, has a line break or is taken, and says which", async () => {
    const { commands, store } = loaded();
    const before = store.getSnapshot();
    const cases = [
      ["", "name_empty"],
      ["x".repeat(65), "name_tooLong"],
      ["a\nb", "name_control"],
      ["skizze2", "name_duplicate"],
    ] as const;
    for (const [name, reason] of cases) {
      expect(await commands.run("timeline.rename", { step: "f1", name })).toMatchObject({ ok: false, error: { code: "refused", details: { reason } } });
    }
    expect(await commands.run("body.rename", { body: "b1", name: "körper2" })).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "name_duplicate" } } });
    expect(await commands.run("timeline.rename", { step: "zz", name: "x" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("body.rename", { body: "zz", name: "x" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(store.getSnapshot()).toBe(before);
  });
});

describe("the commands in the list", () => {
  it("are all there with their undo behaviour", () => {
    const { commands } = loaded();
    const list = commands.list();
    for (const id of ["timeline.delete", "timeline.setSuppressed", "timeline.rollTo", "timeline.rename", "body.rename"]) expect(list.map((c) => c.id)).toContain(id);
    expect(list.find((c) => c.id === "timeline.delete")?.undo).toBe("group");
  });
});
