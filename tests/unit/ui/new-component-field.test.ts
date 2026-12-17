// The field "as a new component" of the function dialogs: what it says and offers for a new body, another result, an edited step and a component that lies
// as deep as it can, where it stands in the frame, that it takes the same room ticked and not ticked, and what a tick makes of the step in the document.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MAX_COMPONENT_DEPTH } from "../../../app/src/document/components.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Component } from "../../../app/src/document/types.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { commitStep, newComponentWish, setNewComponentWish } from "../../../app/src/model/new-component.ts";
import { newComponentSpec, type NewComponentInput } from "../../../app/src/steps/common/use-new-component.ts";
import type { FieldSpec, NewComponentSpec } from "../../../app/src/ui/feature-dialog/types.ts";
import { KIND_SAMPLES, NEW_BODY, STEP } from "../../fixtures/kinds/samples.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { FeatureDialog } = await load<{ FeatureDialog: ComponentType<Record<string, unknown>> }>("../../../app/src/ui/feature-dialog/FeatureDialog.tsx");
const noop = () => undefined;

beforeAll(() => i18n.setLanguage("de"));

let store: DocumentStore;
beforeEach(() => {
  store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc-field" }));
});
const spec = (input: Partial<NewComponentInput> = {}): NewComponentSpec =>
  newComponentSpec(i18n.getState().t, store, newComponentWish(store), { featureId: "f1", mode: "create", makesBody: true, ...input });

describe("what the field says", () => {
  it("is free for a new body, not ticked, with the next free name", () => {
    expect(spec()).toMatchObject({ checked: false, disabled: false, name: "Komponente1", problem: null });
  });

  it("is switched off with its reason for another result, without a copy, for an edited step and on the deepest level", () => {
    const tips = [spec({ makesBody: false }), spec({ makesBody: false, otherwise: "notCopy" }), spec({ mode: "edit" })].map((s) => [s.disabled, s.tip] as const);
    expect(tips.every(([off]) => off)).toBe(true);
    expect(new Set(tips.map(([, tip]) => tip)).size).toBe(3);
    const chain = Array.from({ length: MAX_COMPONENT_DEPTH }, (_, i): Component => ({ id: `h${i + 1}`, name: `E${i}`, ...(i > 0 ? { parent: `h${i}` } : {}), bodies: [] }));
    const doc = store.getSnapshot();
    store.commit({ ...doc, nextId: 100, components: [...doc.components, ...chain] });
    store.activateComponent(`h${MAX_COMPONENT_DEPTH}`);
    expect(spec()).toMatchObject({ disabled: true });
    expect(spec().tip).toContain("Unter der aktiven Komponente");
  });

  it("checks the name with every change: empty, too long, taken", () => {
    const doc = store.getSnapshot();
    store.commit({ ...doc, nextId: 10, components: [...doc.components, { id: "h1", name: "Halter", bodies: [] }] });
    for (const bad of ["", "x".repeat(65), "halter"]) {
      spec().onName(bad);
      expect(spec().problem).toBeTruthy();
      expect(spec().reserve).toContain(spec().problem);
    }
    spec().onName("Halter 2");
    expect(spec().problem).toBeNull();
  });
});

describe("the field in the frame", () => {
  const fields: FieldSpec[] = [
    { type: "length", id: "a", label: "Abstand", value: "10", onChange: noop, unit: "mm", ariaLabel: "Abstand", testId: "t-a", decimal: "comma" },
    { type: "operation", id: "op", value: "newBody", onChange: noop, available: ["newBody", "join"], testIdPrefix: "t" },
    { type: "length", id: "b", label: "Breite", value: "5", onChange: noop, unit: "mm", ariaLabel: "Breite", testId: "t-b", decimal: "comma" },
  ];
  const dialog = (newComponent: NewComponentSpec, list = fields) =>
    renderToStaticMarkup(
      createElement(FeatureDialog, {
        id: "t", title: "T", glyph: "fnExtrude", ariaLabel: "T", closeLabel: "Zu", fields: list, message: { text: "Hinweis", problem: false }, focusKey: "",
        canConfirm: true, confirming: false, onConfirm: noop, onCancel: noop, newComponent,
      }),
    );
  const order = (html: string) => ["t-a", "t-new-component-row", "t-b"].map((id) => html.indexOf(`data-testid="${id}"`));

  it("stands right below the result, in a dialog without a result below the last row", () => {
    const at = order(dialog(spec()));
    expect(at).toEqual([...at].sort((x, y) => x - y));
    expect(at[0]).toBeGreaterThan(0);
    const last = order(dialog(spec(), [fields[0]!, fields[2]!]));
    expect(last[1]).toBeGreaterThan(last[2]!);
  });

  it("keeps the room of the name when it is not ticked, and OK is off while the name is wrong", () => {
    const ok = (html: string) => /<button[^>]*data-testid="t-ok"[^>]*>/.exec(html)![0];
    const closed = dialog(spec());
    expect(closed).toMatch(/<input[^>]*data-testid="t-new-component-name"/);
    spec().onChange(true);
    expect(dialog(spec())).toMatch(/<input[^>]*data-testid="t-new-component-name"/);
    expect(ok(dialog(spec()))).not.toContain('disabled=""');
    spec().onName("");
    expect(ok(dialog(spec()))).toContain('disabled=""');
    // A dialog whose result makes no body any more does not mind the name.
    expect(ok(dialog(spec({ makesBody: false })))).not.toContain('disabled=""');
  });
});

describe("what the tick makes of the step", () => {
  const withBox = () => KIND_SAMPLES.box();

  it("is dropped for a step that is in the document already, and never outlives its step", () => {
    const doc = withBox();
    const full = new DocumentStore(doc);
    setNewComponentWish(full, { featureId: STEP, wanted: true, name: "X", base: "Komponente" });
    commitStep(full, { ...doc }, STEP);
    expect(full.getSnapshot().components).toHaveLength(doc.components.length);
    expect(newComponentWish(full)).toBeNull();
  });

  it("falls back to the next free name when the typed one was taken meanwhile, and never costs the step", () => {
    const doc = withBox();
    const before = { ...doc, timeline: doc.timeline.filter((f) => f.id !== STEP), components: doc.components.map((c) => ({ ...c, bodies: c.bodies.filter((b) => b.createdBy !== STEP) })) };
    const full = new DocumentStore({ ...before, nextId: 100, components: [...before.components, { id: "h50", name: "X", bodies: [] }] });
    setNewComponentWish(full, { featureId: STEP, wanted: true, name: "X", base: "Komponente" });
    commitStep(full, { ...doc, nextId: 100, components: [...doc.components, { id: "h50", name: "X", bodies: [] }] }, STEP);
    const made = full.getSnapshot().components.at(-1)!;
    expect([made.name, made.bodies.map((b) => b.id)]).toEqual(["Komponente1", [NEW_BODY]]);
    full.undo();
    expect(full.getSnapshot().timeline.some((f) => f.id === STEP)).toBe(false);
    expect(full.getSnapshot().components.some((c) => c.id === made.id)).toBe(false);
  });
});
