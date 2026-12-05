// A constraint or a dimension that says again what the sketch says already is refused by the real engine as redundant, and the engine names only
// the proposed one (never the one that already stands). The dialog names the constraint that stands, in the words of the sketch, in German and
// English; where no such twin exists it keeps saying "this constraint". Skipped, with the reason in the name, when the engine build is missing.
import { afterAll, beforeAll, expect, it } from "vitest";
import { makeState } from "../../../app/src/i18n/core.ts";
import { rejectText } from "../../../app/src/screens/sketch/reject-model.ts";
import type { EditAction, PendingDimension } from "../../../app/src/screens/sketch/tool.ts";
import type { Rejection } from "../../../app/src/screens/sketch/session.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { mirrorLineSketch, mm, openWith } from "./copy-fixture.ts";
import { realLink } from "./real-engine-link.ts";

describeUnless(skipUnlessNativeRelease, "the dialog of a redundant constraint (real engine)", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  async function sketch() {
    const s = await openWith(mirrorLineSketch(), realLink(engine));
    expect(await s.editor.addShape("line", { a: { x: 10, y: 0 }, b: { x: 40, y: 5 } })).toEqual({ ok: true });
    return { s, line: s.now().lines.find((l) => l.id !== "l9")! };
  }

  /** The words of the dialog for a refusal, one string per language. */
  function said(outcome: unknown, action: EditAction, view: Rejection["view"]): { de: string; en: string; code: string } {
    const rejection = { action, outcome, view } as Rejection;
    const de = rejectText(makeState("de").t, rejection, true);
    const en = rejectText(makeState("en").t, rejection, false);
    return { de: de.blocks.map((b) => b.text).join("\n"), en: en.blocks.map((b) => b.text).join("\n"), code: de.code };
  }

  it("the engine names the proposed constraint only: the answer holds one id and it is not in the sketch", async () => {
    const { s, line } = await sketch();
    expect(await s.editor.addConstraint("fix", [line.p1])).toEqual({ ok: true });
    const again = await s.editor.addConstraint("fix", [line.p1]);
    expect(again).toMatchObject({ ok: false, reason: "rejected", problem: { code: "sketch_redundant" } });
    const known = s.now().constraints.map((c) => c.id);
    const named = (again as { redundant: string[] }).redundant;
    expect(named).toHaveLength(1);
    expect(known).not.toContain(named[0]);
  });

  it("fix twice on a point: the constraint that stands is named, not 'this constraint'", async () => {
    const { s, line } = await sketch();
    await s.editor.addConstraint("fix", [line.p1]);
    const outcome = await s.editor.addConstraint("fix", [line.p1]);
    const action: EditAction = { kind: "constraint", constraint: { kind: "fix", refs: [line.p1] } };
    const text = said(outcome, action, s.editor.getView());
    expect(text.code).toBe("HC-SKETCH-REDUNDANT");
    expect(text.de).toContain("Beteiligt sind unter anderem: Fixiert: Linie 1.");
    expect(text.de).toContain("Schon festgelegt durch: Fixiert: Linie 1");
    expect(text.en).toMatch(/Already determined by: .*Line 1/);
    for (const shown of [text.de, text.en]) expect(shown).not.toMatch(/diese Abhängigkeit|this constraint|\b[kd]\d+\b/);
  });

  it("horizontal twice on a line, and a dimension that stands already: the twin is named", async () => {
    const { s, line } = await sketch();
    await s.editor.addConstraint("horizontal", [line.id]);
    const horizontal = said(await s.editor.addConstraint("horizontal", [line.id]), { kind: "constraint", constraint: { kind: "horizontal", refs: [line.id] } }, s.editor.getView());
    expect(horizontal.de).toContain("Schon festgelegt durch: Horizontal: Linie 1");
    expect(horizontal.de).not.toContain("diese Abhängigkeit");
    expect(horizontal.en).not.toContain("this constraint");

    await s.editor.addDimension("distance", [line.id], mm(30), { x: 20, y: 5 });
    const pending: PendingDimension = { dimKind: "distance", refs: [line.id], label: { x: 20, y: 5 }, value: mm(30) };
    const dimension = said(await s.editor.addDimension("distance", [line.id], mm(30), { x: 20, y: 5 }), { kind: "dimension", dimension: pending }, s.editor.getView());
    expect(dimension.code).toBe("HC-SKETCH-REDUNDANT");
    expect(dimension.de).toMatch(/Schon festgelegt durch: .*30 mm/);
    expect(dimension.de).not.toContain("dieses Maß");
    expect(dimension.en).not.toContain("this dimension");
  });

  it("where nothing the same stands, it still says 'this constraint'", async () => {
    const { s, line } = await sketch();
    // Both ends fixed: the line is horizontal only if the points are; a horizontal constraint on the line is then redundant, and no twin stands.
    await s.editor.addShape("line", { a: { x: 60, y: 0 }, b: { x: 90, y: 0 } });
    const flat = s.now().lines.find((l) => l.id !== "l9" && l.id !== line.id)!;
    await s.editor.addConstraint("fix", [flat.p1]);
    await s.editor.addConstraint("fix", [flat.p2]);
    const outcome = await s.editor.addConstraint("horizontal", [flat.id]);
    const text = said(outcome, { kind: "constraint", constraint: { kind: "horizontal", refs: [flat.id] } }, s.editor.getView());
    expect(text.code).toBe("HC-SKETCH-REDUNDANT");
    expect(text.de).toContain("diese Abhängigkeit");
    expect(text.en).toContain("this constraint");
  });

  it("sent and received nothing the protocol schema refuses", () => {
    expect(engine.schemaErrors).toEqual([]);
  });
});
