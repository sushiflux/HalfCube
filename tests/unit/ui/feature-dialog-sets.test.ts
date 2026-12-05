// The additions of the dialog frame ("Körper ändern"): the field "Sätze" (a list of sets, each a band of the standard rows with its own
// value: the edges of a fillet and their radius), the operation field typed without newBody (the combine), and the direction pick (a draft's pull). Rendered to
// static markup like the rest of the frame (the typing, the focus and the layout of a real window are in tests/e2e). The rules are the frame's: a row
// that comes and goes keeps its room, ids are unique in the whole dialog, a lost reference is said first.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { EntityRef } from "../../../app/src/viewport/types.ts";
import type { GeomRef } from "../../../app/src/document/types.ts";
import { DIRECTION_PICK_KINDS, geomPickField, pickDirectionRef, pickGeomRef, type GeomPickHost } from "../../../app/src/ui/feature-dialog/geom-pick.ts";
import { lostMessageOf } from "../../../app/src/ui/feature-dialog/pick.ts";
import type { FieldSpec, NumberFieldSpec, OperationFieldSpec, PickFieldSpec, SetsFieldSpec, SetSpec, TargetOperation } from "../../../app/src/ui/feature-dialog/types.ts";
import { checkFields, flattenFields, isCollapsed, messageHost, primaryField, shownFields } from "../../../app/src/ui/feature-dialog/validate.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { FeatureDialog } = await load<{ FeatureDialog: ComponentType<Record<string, unknown>> }>("../../../app/src/ui/feature-dialog/FeatureDialog.tsx");

const noop = () => undefined;

/** The standard rows of a fillet set: its edges and its radius. */
const edges = (id: string, over: Partial<PickFieldSpec> = {}): PickFieldSpec => ({ type: "pick", id: `edges-${id}`, label: "Kanten", kind: "edge", multiple: true, chosen: [], emptyText: "Keine Kante gewählt", testId: `t-edges-${id}`, ...over });
const radius = (id: string, over: Partial<NumberFieldSpec> = {}): NumberFieldSpec => ({ type: "length", id: `radius-${id}`, label: "Radius", value: "2", onChange: noop, unit: "mm", ariaLabel: `Radius ${id}`, testId: `t-radius-${id}`, decimal: "comma", ...over });
const set = (id: string, over: Partial<SetSpec> = {}): SetSpec => ({ id, title: `Satz ${id}`, fields: [edges(id), radius(id)], ...over });
const sets = (list: readonly SetSpec[], over: Partial<SetsFieldSpec> = {}): SetsFieldSpec => ({ type: "sets", id: "sets", label: "Sätze", sets: list, add: { onAdd: noop }, testId: "t-sets", ...over });

function dialog(fields: readonly FieldSpec[], props: Record<string, unknown> = {}): string {
  return renderToStaticMarkup(
    createElement(FeatureDialog, {
      id: "t",
      title: "Abrunden",
      glyph: "fnFillet",
      ariaLabel: "Abrunden",
      closeLabel: "Fenster schließen",
      fields,
      message: { text: "Hinweis", problem: false },
      focusKey: "",
      canConfirm: true,
      confirming: false,
      onConfirm: noop,
      onCancel: noop,
      ...props,
    }),
  );
}

describe("language", () => {
  beforeAll(() => i18n.setLanguage("de"));

  describe("the list of sets", () => {
    it("draws a band per set with its name and its own standard rows, and the button that adds one more", () => {
      const html = dialog([sets([set("1"), set("2", { onRemove: noop })])]);
      expect(html).toContain('role="group"');
      expect(html).toContain('aria-label="Sätze"');
      expect(html).toContain('data-testid="t-sets"');
      expect(html).toContain('data-count="2"');
      for (const id of ["1", "2"]) {
        expect(html).toContain(`data-testid="t-sets-set-${id}"`);
        expect(html).toContain(`aria-label="Satz ${id}"`);
        // The rows of the set are the frame's own rows: the pick field and the number field with their test ids and names.
        expect(html).toContain(`data-testid="t-edges-${id}"`);
        expect(html).toContain(`data-testid="t-radius-${id}"`);
      }
      expect(html).toContain("Kanten");
      expect(html).toContain("Radius");
      // The frame's own words for the buttons; the first set cannot be taken out (the kind gives it no `onRemove`).
      expect(html).toContain("Weiteren Satz hinzufügen");
      expect(html).toContain('data-testid="t-sets-add"');
      expect(html).toContain("Satz entfernen");
      expect(html).toContain('data-testid="t-sets-set-2-remove"');
      expect(html).not.toContain('data-testid="t-sets-set-1-remove"');
    });

    it("takes the words of a kind for the buttons where it has its own, in English too", () => {
      const html = dialog([sets([set("1", { onRemove: noop })], { add: { onAdd: noop, label: "Weiterer Radius" }, removeLabel: "Radius entfernen" })]);
      expect(html).toContain("Weiterer Radius");
      expect(html).toContain("Radius entfernen");
      expect(html).not.toContain("Weiteren Satz hinzufügen");
      i18n.setLanguage("en");
      try {
        const english = dialog([sets([set("1", { onRemove: noop })])]);
        expect(english).toContain("Add another set");
        expect(english).toContain("Remove set");
      } finally {
        i18n.setLanguage("de");
      }
    });

    it("shows the add button disabled with its tip while the kind says so", () => {
      const html = dialog([sets([set("1")], { add: { onAdd: noop, disabled: true, tip: "Wähle zuerst Kanten im ersten Satz." } })]);
      expect(/<button[^>]*data-testid="t-sets-add"[^>]*>/.exec(html)?.[0]).toContain('disabled=""');
      expect(dialog([sets([set("1")])])).not.toMatch(/<button[^>]*disabled=""[^>]*data-testid="t-sets-add"/);
    });

    it("marks the set that receives the next click, and makes its name a button only when the kind lets the user aim at it", () => {
      const html = dialog([sets([set("1", { onActivate: noop, active: true }), set("2", { onActivate: noop }), set("3")])]);
      expect(html).toMatch(/data-testid="t-sets-set-1"[^>]*data-active=""/);
      expect(html).not.toMatch(/data-testid="t-sets-set-2"[^>]*data-active/);
      expect(/<button[^>]*data-testid="t-sets-set-1-activate"[^>]*>/.exec(html)?.[0]).toContain('aria-pressed="true"');
      expect(/<button[^>]*data-testid="t-sets-set-2-activate"[^>]*>/.exec(html)?.[0]).toContain('aria-pressed="false"');
      // A set without `onActivate` is a plain name, not a button.
      expect(html).not.toContain('data-testid="t-sets-set-3-activate"');
    });

    it("keeps the room of a row inside a set that is hidden, and draws none of a row that is collapsed, like any other row", () => {
      const html = dialog([sets([set("1", { fields: [edges("1"), radius("1", { hidden: true }), edges("x", { hidden: true, collapse: true })] })])]);
      expect(html).toMatch(/<div class="invisible" aria-hidden="true">.*data-testid="t-radius-1"/);
      expect(html).not.toContain('data-testid="t-edges-x"');
    });

    it("draws a list of no set as the add button alone, and the message of the dialog under it when it is the last row", () => {
      const html = dialog([sets([])], { message: { text: "Wähle Kanten.", problem: false } });
      expect(html).toContain('data-count="0"');
      expect(html).toContain('data-testid="t-sets-add"');
      expect(html.indexOf("t-sets-add")).toBeLessThan(html.indexOf('data-testid="t-hint"'));
    });

    it("says a lost reference of a row inside a set in the dialog\x27s line, first, with its field red", () => {
      const lost: PickFieldSpec["lost"] = { onRepick: noop, text: "Eine gewählte Kante gibt es nicht mehr. Wähle sie neu." };
      const html = dialog([sets([set("1", { fields: [edges("1", { chosen: ["Kante 1"], lost }), radius("1")] })])], { message: { text: "Hinweis", problem: false } });
      expect(html).toContain("Eine gewählte Kante gibt es nicht mehr. Wähle sie neu.");
      expect(html).toContain('data-source="lost"');
      expect(html).toContain('data-lost="true"');
    });
  });

  describe("the rules of a list of sets", () => {
    const fields = (): FieldSpec[] => [sets([set("1"), set("2")])];

    it("lists every row of the dialog, the rows inside the sets after their list, in the order they are drawn", () => {
      expect(flattenFields([radius("top"), ...fields()]).map((f) => f.id)).toEqual(["radius-top", "sets", "edges-1", "radius-1", "edges-2", "radius-2"]);
      expect(flattenFields([])).toEqual([]);
    });

    it("counts only the rows that can be seen: a list that is hidden or collapsed takes its rows with it", () => {
      expect(shownFields(fields()).map((f) => f.id)).toEqual(["sets", "edges-1", "radius-1", "edges-2", "radius-2"]);
      expect(shownFields([sets([set("1")], { hidden: true })]).map((f) => f.id)).toEqual(["sets"]);
      expect(shownFields([sets([set("1")], { hidden: true, collapse: true })]).map((f) => f.id)).toEqual([]);
      expect(isCollapsed(sets([], { hidden: true, collapse: true }))).toBe(true);
    });

    it("accepts the rows of sets with their own ids", () => {
      expect(() => checkFields("t", fields(), "sets")).not.toThrow();
    });

    it("refuses an id used twice anywhere in the dialog, a row of a set included", () => {
      expect(() => checkFields("t", [radius("1"), ...fields()])).toThrow('The dialog "t" has the field "radius-1" twice.');
      expect(() => checkFields("t", [sets([set("1"), set("1b", { fields: [radius("1")] })])])).toThrow('has the field "radius-1" twice');
    });

    it("refuses a set id used twice in one list", () => {
      expect(() => checkFields("t", [sets([set("1"), set("1", { fields: [] })])])).toThrow('The dialog "t" has the set "1" twice in the list "sets".');
    });

    it("refuses more than one primary field, a primary field inside a set counted", () => {
      expect(() => checkFields("t", [radius("top", { primary: true }), sets([set("1", { fields: [radius("1", { primary: true })] })])])).toThrow("more than one primary field");
      expect(() => checkFields("t", [sets([set("1", { fields: [radius("1", { primary: true })] }), set("2", { fields: [radius("2", { primary: true })] })])])).toThrow("more than one primary field");
      expect(() => checkFields("t", [sets([set("1", { fields: [radius("1", { primary: true })] }), set("2")])])).not.toThrow();
    });

    it("finds the primary field inside a set", () => {
      expect(primaryField([sets([set("1", { fields: [radius("1", { primary: true })] })])])?.id).toBe("radius-1");
      expect(primaryField(fields())).toBeUndefined();
    });

    it("puts the message under a row of the dialog, never under one inside a set", () => {
      expect(() => checkFields("t", fields(), "edges-1")).toThrow('stand under the field "edges-1", which is not there');
      expect(messageHost(fields())).toBe("sets");
      expect(messageHost([radius("top"), sets([], { hidden: true, collapse: true })])).toBe("radius-top");
    });

    it("says the lost reference of a row inside a shown list first, and none of a list that is not shown", () => {
      const lost: PickFieldSpec["lost"] = { onRepick: noop, text: "Weg." };
      const inside = (over: Partial<SetsFieldSpec> = {}) => [sets([set("1", { fields: [edges("1", { lost })] })], over)];
      expect(lostMessageOf(inside())).toEqual({ text: "Weg.", problem: true });
      expect(lostMessageOf(inside({ hidden: true }))).toBeNull();
      expect(lostMessageOf(inside({ hidden: true, collapse: true }))).toBeNull();
      expect(lostMessageOf([sets([set("1", { fields: [edges("1", { lost, hidden: true })] })])])).toBeNull();
    });
  });

  describe("the operation field without a new body (the combine)", () => {
    const combine = (over: Partial<OperationFieldSpec<TargetOperation>> = {}): OperationFieldSpec<TargetOperation> => ({
      type: "operation",
      id: "operation",
      value: "join",
      onChange: noop,
      available: ["join", "cut", "intersect"],
      testIdPrefix: "t-op",
      ...over,
    });

    it("offers only join, cut and intersect, and is a field of the dialog like any other", () => {
      const onChange = vi.fn<(operation: TargetOperation) => void>();
      // The compiler holds the type: a field of the combine is a field of the list, and its handler takes no newBody.
      const field: FieldSpec = combine({ onChange });
      const html = dialog([field]);
      for (const part of ["join", "cut", "intersect"]) expect(html).toContain(`data-testid="t-op-${part}"`);
      expect(html).not.toContain('data-testid="t-op-new-body"');
      expect(html).toContain("Verbinden");
      expect(html).toContain("Abziehen");
      expect(html).toContain("Schneiden");
    });

    it("stands beside its name with three operations and under it with four, and the kind can decide that itself", () => {
      const stacked = (html: string) => html.includes('<span class="mb-1 block');
      expect(stacked(dialog([combine()]))).toBe(false);
      expect(stacked(dialog([combine({ stacked: true })]))).toBe(true);
      const four: OperationFieldSpec = { type: "operation", id: "operation", value: "newBody", onChange: noop, available: ["newBody", "join", "cut", "intersect"], testIdPrefix: "t-op" };
      expect(stacked(dialog([four]))).toBe(true);
      expect(stacked(dialog([{ ...four, stacked: false }]))).toBe(false);
    });

    it("takes the words of the kind for an operation", () => {
      const html = dialog([combine({ labels: { join: "Verbinden", cut: "Subtrahieren" }, tips: { intersect: "Nur das Gemeinsame bleibt." } })]);
      expect(html).toContain("Verbinden");
      expect(html).toContain("Subtrahieren");
      expect(html).toContain("Schneiden");
    });
  });

  describe("the direction pick (a draft\x27s pull direction)", () => {
    const host = (steps: Record<string, string> = {}): GeomPickHost => ({
      bodies: [],
      stepType: (id) => steps[id],
      lookup: (ref) => (ref.kind === "face" ? { kind: "bodyFace", face: { body: ref.bodyId, face: `f2:face${ref.faceId}` } } : ref.kind === "edge" ? { kind: "bodyEdge", edge: { body: ref.bodyId, edge: `f2:edge${ref.edgeId}` } } : null),
    });
    const geom = (ref: EntityRef, steps?: Record<string, string>): GeomRef | string => {
      const result = pickDirectionRef(ref, host(steps));
      return result.ok ? result.geom : result.refusal;
    };

    it("takes a plane, a face, an axis or an edge: a plane first, else an axis", () => {
      expect(geom({ kind: "plane", plane: "xy" })).toEqual({ kind: "originPlane", plane: "xy" });
      expect(geom({ kind: "face", bodyId: "b1", faceId: 3 })).toEqual({ kind: "bodyFace", face: { body: "b1", face: "f2:face3" } });
      expect(geom({ kind: "edge", bodyId: "b1", edgeId: 2 })).toEqual({ kind: "bodyEdge", edge: { body: "b1", edge: "f2:edge2" } });
      const steps = { f5: "constructionPlane", f6: "constructionAxis", f7: "constructionPoint" };
      expect(geom({ kind: "construction", stepId: "f5" }, steps)).toEqual({ kind: "construction", step: "f5" });
      expect(geom({ kind: "construction", stepId: "f6" }, steps)).toEqual({ kind: "construction", step: "f6" });
    });

    it("refuses a construction point, a body and a thing the host cannot name, with the reason of the plane reading", () => {
      const steps = { f7: "constructionPoint" };
      expect(geom({ kind: "construction", stepId: "f7" }, steps)).toBe("wrongConstruction");
      expect(geom({ kind: "body", bodyId: "b1" })).toBe("wrongKind");
      // A corner that the model shown has is a point, which is no direction; one it does not have the host cannot name.
      const withCorner: GeomPickHost = { ...host(), bodies: [{ id: "b1", vertices: [{ name: "f2:start:p1", point: { x: 0, y: 0, z: 0 } }] }] };
      expect(pickDirectionRef({ kind: "vertex", bodyId: "b1", vertexId: 0 }, withCorner)).toEqual({ ok: false, refusal: "wrongKind" });
      expect(geom({ kind: "vertex", bodyId: "b1", vertexId: 0 })).toBe("unknown");
      expect(geom({ kind: "construction", stepId: "f99" })).toBe("unknown");
    });

    it("reads an origin axis as an axis, as the single readings of the frame do", () => {
      const axis: EntityRef = { kind: "construction", stepId: "origin:z" };
      expect(pickGeomRef(axis, "axis", host())).toEqual({ ok: true, geom: { kind: "originAxis", axis: "z" } });
      expect(geom(axis)).toEqual({ kind: "originAxis", axis: "z" });
    });

    it("offers what a plane field and an axis field offer together, as the field of a direction", () => {
      expect([...DIRECTION_PICK_KINDS]).toEqual(["plane", "face", "axis", "edge", "curve"]);
      const field = geomPickField({ id: "pull", label: "Zugrichtung", want: "plane", accepts: DIRECTION_PICK_KINDS, chosen: [], emptyText: "Keine Richtung gewählt" });
      expect(field.kind).toBe("plane");
      expect(field.accepts).toEqual(["plane", "face", "axis", "edge", "curve"]);
    });
  });
});
