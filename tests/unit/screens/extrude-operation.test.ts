// The target bodies of a join and the words for why OK is off.
import { describe, expect, it } from "vitest";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { faceBodyOffered, invalidText, joinPreviewHidesTarget, joinTargets } from "../../../app/src/steps/extrude/extrude-operation.ts";

const t: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const extrude = (id: string, body: string, operation: "newBody" | "join", face?: { body: string; face: string }) => ({
  id,
  type: "extrude",
  name: `Extrusion ${id}`,
  operation,
  body,
  ...(face ? { face } : { profile: { sketch: "s", region: "r" } }),
});
const doc = {
  timeline: [extrude("f2", "b1", "newBody"), extrude("f3", "b1", "join", { body: "b1", face: "f2:end" }), extrude("f4", "b2", "newBody")],
  components: [{ bodies: [{ id: "b1", name: "Körper1", createdBy: "f2" }, { id: "b2", name: "Körper2", createdBy: "f4" }] }],
} as never;

describe("joinTargets", () => {
  it("offers the bodies made before the step, by name", () => {
    expect(joinTargets(doc, "f4", null)).toEqual([{ id: "b1", name: "Körper1" }]);
    expect(joinTargets(doc, null, null)).toEqual([{ id: "b1", name: "Körper1" }, { id: "b2", name: "Körper2" }]);
    expect(joinTargets(doc, "f2", null)).toEqual([]);
  });
});

describe("invalidText", () => {
  const base = { operation: "join" as const, target: null, invalid: "x", featureId: null, mode: "create" as const };

  it("says nothing when the values can become a step", () => {
    expect(invalidText(t, { ...base, invalid: null }, doc)).toBeNull();
  });

  it("a join without a body asks for one", () => {
    expect(invalidText(t, base, doc)).toBe(lookup(catalogues.de, "steps.extrude.invalidNoTarget"));
  });

  it("a step whose body later steps build on cannot stop making it: the words name the body and the steps", () => {
    const text = invalidText(t, { operation: "join", target: "b2", invalid: "x", featureId: "f2", mode: "edit" }, doc);
    expect(text).toContain("Körper1");
    expect(text).toContain("Extrusion f3");
    expect(text).not.toMatch(/\bb1\b/);
  });

  it("another reason of the editor is shown as it is", () => {
    expect(invalidText(t, { ...base, target: "b1", invalid: "The sketch is gone." }, doc)).toBe("The sketch is gone.");
  });
});

describe("faceBodyOffered", () => {
  it("a step may start from a face of a body made before it; a new step from any body", () => {
    // f4 makes b2: its own result is not offered to it, and b2 is not there yet for f3.
    expect(faceBodyOffered(doc, "f4", "b1", null)).toBe(true);
    expect(faceBodyOffered(doc, "f4", "b2", null)).toBe(false);
    expect(faceBodyOffered(doc, "f3", "b2", null)).toBe(false);
    expect(faceBodyOffered(doc, "f2", "b1", null)).toBe(false);
    expect(faceBodyOffered(doc, null, "b1", null)).toBe(true);
    expect(faceBodyOffered(doc, null, "b2", null)).toBe(true);
    expect(faceBodyOffered(doc, null, "b9", null)).toBe(false);
  });
});

describe("joinPreviewHidesTarget", () => {
  const join = { phase: "dialog" as const, operation: "join" as const, target: "b1" };
  const bodies = [{ id: "b1", preview: true }, { id: "b2", preview: false }];

  it("is true while the preview of a join marks the body it joins into", () => {
    expect(joinPreviewHidesTarget(join, bodies)).toBe(true);
  });

  it("is false for a new body, without a target, while no preview runs (0 mm), or for a body the preview does not touch", () => {
    expect(joinPreviewHidesTarget({ ...join, operation: "newBody" }, bodies)).toBe(false);
    expect(joinPreviewHidesTarget({ ...join, target: null }, bodies)).toBe(false);
    expect(joinPreviewHidesTarget(join, [{ id: "b1", preview: false }, ...bodies.slice(1)])).toBe(false);
    expect(joinPreviewHidesTarget({ ...join, target: "b2" }, bodies)).toBe(false);
    expect(joinPreviewHidesTarget({ ...join, phase: "pick" }, bodies)).toBe(false);
    expect(joinPreviewHidesTarget({ ...join, phase: "idle" }, bodies)).toBe(false);
  });
});
