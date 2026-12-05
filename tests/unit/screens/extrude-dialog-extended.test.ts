// The extrude dialog with the extended fields, rendered to markup: which rows show for which extent, what the message says, and the
// choices of the operation and the target bodies. The rows that do not apply keep their room (invisible), like in every function dialog.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { ExtrudeFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { ExtrudeState } from "../../../app/src/steps/extrude/extrude-command.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { ExtrudeDialog } = await load<{ ExtrudeDialog: ComponentType<Record<string, unknown>> }>("../../../app/src/steps/extrude/ExtrudeDialog.tsx");

const makes = (id: string, name: string, body: string): ExtrudeFeature => ({
  id,
  type: "extrude",
  name,
  component: "root",
  profile: { sketch: "f1", region: "r1" },
  extent: "oneSide",
  distance: { value: 5, unit: "mm" },
  operation: "newBody",
  body,
});
const doc = (): HalfCubeDocument => {
  const base = createEmptyDocument({ rootName: "Teil" });
  return {
    ...base,
    components: [{ ...base.components[0]!, bodies: [{ id: "b1", name: "Körper1", createdBy: "f2", visible: true }, { id: "b2", name: "Körper2", createdBy: "f3", visible: true }] }],
    timeline: [makes("f2", "Extrusion1", "b1"), makes("f3", "Extrusion2", "b2")],
  };
};

const state = (patch: Partial<ExtrudeState>): ExtrudeState => ({
  phase: "dialog",
  mode: "create",
  featureId: "f9",
  name: "Extrusion9",
  bodyId: "b9",
  sketchId: "f1",
  profile: { sketchId: "f1", regionId: "r1" },
  face: null,
  operation: "newBody",
  target: null,
  moreTargets: [],
  toObject: null,
  regions: [],
  extraErrors: [],
  facePlane: null,
  invalid: null,
  form: { text: "10", reversed: false, extent: "oneSide" },
  distance: { ok: true, value: { value: 10, unit: "mm" } },
  distanceTouched: false,
  pending: false,
  confirming: false,
  failure: null,
  profileGone: false,
  repicking: false,
  ...patch,
});

const command = { repick: () => undefined, setText: () => undefined, setExtent: () => undefined, flip: () => undefined, setOperation: () => undefined, setTargets: () => undefined, setExtra: () => undefined, setToObject: () => undefined, confirm: () => undefined, cancel: () => undefined };
const render = (s: ExtrudeState, extra: Record<string, unknown> = {}): string =>
  renderToStaticMarkup(createElement(ExtrudeDialog, { command, state: s, profileLabel: "Fläche 1 · Skizze1", settings: createEmptyDocument({ rootName: "Teil" }).settings, doc: doc(), ...extra }));

/**
 * What a row of the dialog is in the markup: "absent" (hidden for a deliberate switch of the layout, it takes no room), "reserved" (hidden but keeping
 * its room: invisible and aria-hidden) or "shown". Rows that can come and go sit in a wrapper (the frame marks it with `invisible` and aria-hidden while
 * hidden); the wrapper nearest before the control is the row's own (or the second cell's, for the second side of a pair).
 */
type Room = "absent" | "reserved" | "shown";
const room = (html: string, testId: string): Room => {
  const at = html.indexOf(`data-testid="${testId}"`);
  if (at === -1) return "absent";
  const wrappers = [...html.matchAll(/<div class="(invisible)?"( aria-hidden="true")?><(?:div|label|span)/g)].filter((m) => m.index < at);
  const own = wrappers.at(-1);
  expect(own, `the row of ${testId} has a wrapper`).toBeDefined();
  return own![1] !== undefined ? "reserved" : "shown";
};

describe("the rows of the dialog by extent", () => {
  beforeAll(() => i18n.setLanguage("de"));

  it("one side: the taper and the offset show, the second side keeps its cell unseen (the pair stays one row), the object has no row", () => {
    const html = render(state({}));
    expect(room(html, "extrude-taper")).toBe("shown");
    expect(room(html, "extrude-start-offset")).toBe("shown");
    expect(room(html, "extrude-distance2")).toBe("reserved");
    expect(room(html, "extrude-taper2")).toBe("reserved");
    expect(room(html, "extrude-to-object-field")).toBe("absent");
    expect(room(html, "extrude-distance")).toBe("shown");
  });

  it("two sides: the second side's length and taper show", () => {
    const html = render(state({ form: { text: "10", reversed: false, extent: "twoSides", extras: { texts: { distance2: "6" }, written: {} } } }));
    expect(room(html, "extrude-distance2")).toBe("shown");
    expect(room(html, "extrude-taper2")).toBe("shown");
    expect(html).toContain("Abstand zurück");
    expect(html).toContain("Die Fläche wird auf beiden Seiten der Skizze gezogen");
    // The arrow button has nothing to reverse for two sides.
    expect(/<button[^>]*data-testid="extrude-flip"[^>]*>/.exec(html)?.[0]).toContain(' disabled=""');
  });

  it("up to an object: the object row shows, the distance row is gone, and an empty object is a hint, not a problem; OK stays off", () => {
    const html = render(state({ form: { text: "10", reversed: false, extent: "toObject" }, invalid: "Choose the plane or face the extrusion runs up to." }));
    expect(room(html, "extrude-to-object-field")).toBe("shown");
    expect(room(html, "extrude-distance")).toBe("absent");
    expect(html).toContain("Keine Ebene oder Fläche gewählt");
    expect(html).toContain("Die Fläche wird bis zur gewählten Ebene gezogen.");
    expect(html).not.toContain("data-invalid");
    expect(/<button[^>]*data-testid="extrude-ok"[^>]*>/.exec(html)?.[0]).toContain(' disabled=""');
  });

  it("a face input offers the plain extents only", () => {
    const html = render(state({ profile: null, sketchId: null, face: { body: "b1", face: "f2:end" } }), { faceLabel: "Fläche · Körper1" });
    expect(html).toContain("Zwei Seiten");
    expect(/<button[^>]*data-testid="extrude-two-sides"[^>]*>/.exec(html)?.[0]).toContain("disabled");
    expect(/<button[^>]*data-testid="extrude-to-object"[^>]*>/.exec(html)?.[0]).toContain("disabled");
    // A face input has no taper and no offset: those rows are not drawn at all.
    expect(room(html, "extrude-taper")).toBe("absent");
    expect(room(html, "extrude-start-offset")).toBe("absent");
  });
});

describe("the message and the choices", () => {
  beforeAll(() => i18n.setLanguage("de"));

  it("says a taper outside the range as a problem, with the name of the field", () => {
    const html = render(state({ form: { text: "10", reversed: false, extent: "oneSide", extras: { texts: { taper: "95" }, written: {} } }, extraErrors: [{ key: "taper", parse: null, range: true }] }));
    expect(html).toContain("Verjüngung muss zwischen -90° und 90° liegen.");
    expect(html).toContain("data-invalid");
  });

  it("offers all four operations, the bodies as check boxes for a cut, and the first body chosen", () => {
    const html = render(state({ operation: "cut", target: "b1", moreTargets: ["b2"] }));
    for (const id of ["extrude-new-body", "extrude-join", "extrude-cut", "extrude-intersect"]) expect(html).toContain(`data-testid="${id}"`);
    expect(html).toContain('data-testid="extrude-target-list"');
    expect(html).toContain('data-testid="extrude-target-b1"');
    expect(html).toContain('data-testid="extrude-target-b2"');
    expect(room(html, "extrude-target-list")).toBe("shown");
  });

  it("offers one body at a time for a join, and no bodies for a new body (the row is not drawn)", () => {
    const join = render(state({ operation: "join", target: "b1" }));
    expect(join).not.toContain('data-testid="extrude-target-list"');
    expect(join).toContain('data-testid="extrude-target-b2"');
    const made = render(state({}));
    expect(room(made, "extrude-target-b1")).toBe("absent");
  });

  it("names the further areas next to the first", () => {
    const html = render(state({ regions: ["r2"] }), { regionLabels: ["Fläche 2 · Skizze1"] });
    expect(html).toContain("2 gewählt");
  });
});
