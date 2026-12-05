// The move and the align dialog as the frame draws them: the rows of each kind of motion (what belongs to another kind takes no room), the pick fields
// with their words, the messages in both languages, and that a failed step says what it is about. Static markup of the real panels over made-up states
// (a frame that gets an invalid field list throws, so rendering also checks the fields).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GeomRef, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { AlignCommand, AlignState } from "../../../app/src/steps/align/command.ts";
import { AlignPanel } from "../../../app/src/steps/align/Dialog.tsx";
import type { MoveCommand, MoveState } from "../../../app/src/steps/move/command.ts";
import { MovePanel } from "../../../app/src/steps/move/Dialog.tsx";
import { IDENTITY_MATRIX } from "../../../app/src/steps/move/draft.ts";
import { defaultForm } from "../../../app/src/steps/move/form.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";

const doc: HalfCubeDocument = document(rectangle(3));
const axisZ: GeomRef = { kind: "originAxis", axis: "z" };
const origin: GeomRef = { kind: "originPoint" };
const corner: GeomRef = { kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:end:p3" } };
const plane: GeomRef = { kind: "originPlane", plane: "xy" };

const move: MoveState = {
  phase: "dialog",
  mode: "create",
  featureId: "f11",
  name: "Verschieben1",
  objects: ["b1"],
  copy: false,
  invalid: null,
  pending: false,
  confirming: false,
  failure: null,
  kind: "translate",
  form: defaultForm({ settings: doc.settings, decimalComma: true }),
  axis: null,
  from: null,
  to: null,
  matrix: IDENTITY_MATRIX,
  active: null,
  errors: [],
  touched: false,
};
const align: AlignState = {
  phase: "dialog",
  mode: "create",
  featureId: "f11",
  name: "Ausrichten1",
  objects: ["b1"],
  copy: false,
  invalid: null,
  pending: false,
  confirming: false,
  failure: null,
  from: null,
  to: null,
  flip: false,
  active: null,
};

const moveCommand = new Proxy({}, { get: () => () => undefined }) as unknown as MoveCommand;
const alignCommand = new Proxy({}, { get: () => () => undefined }) as unknown as AlignCommand;
const moveHtml = (state: MoveState) => renderToStaticMarkup(createElement(MovePanel, { command: moveCommand, state, doc, objectTexts: state.objects.length > 0 ? ["Körper1"] : [] }));
const alignHtml = (state: AlignState) => renderToStaticMarkup(createElement(AlignPanel, { command: alignCommand, state, doc, objectTexts: state.objects.length > 0 ? ["Körper1"] : [] }));
/** The message line as the user sees it (the reserved copies of every other message are invisible and not part of it). */
const hintOf = (markup: string, id: "move" | "align"): string => new RegExp(`data-testid="${id}-hint"[^>]*>([^<]*)<`).exec(markup)?.[1] ?? "";
const ids = (markup: string, prefix: string) => [...markup.matchAll(new RegExp(`data-testid="(${prefix}-[a-z-]+)"`, "g"))].map((m) => m[1]);

describe("the move dialog", () => {
  beforeAll(() => i18n.setLanguage("de"));
  afterAll(() => i18n.setLanguage("de"));

  it("draws the three length rows for a move and nothing of the other kinds, which take no room", () => {
    const out = moveHtml(move);
    for (const id of ["move-x", "move-y", "move-z", "move-objects", "move-copy"]) expect(out).toContain(`data-testid="${id}"`);
    for (const id of ["move-angle", "move-axis", "move-from", "move-to", "move-free"]) expect(out).not.toContain(`data-testid="${id}"`);
    expect(hintOf(out, "move")).toContain("Gib den Abstand in X, Y und Z ein");
    // The values the form starts with.
    expect(out).toMatch(/data-testid="move-x"[^>]*value="10"/);
  });

  it("draws the axis and the angle for a turn, the two points for a move from point to point, and a text for a free motion", () => {
    const turn = moveHtml({ ...move, kind: "rotate", axis: axisZ });
    for (const id of ["move-axis", "move-angle"]) expect(turn).toContain(`data-testid="${id}"`);
    for (const id of ["move-x", "move-from", "move-free"]) expect(turn).not.toContain(`data-testid="${id}"`);
    expect(turn).toContain("Z-Achse");
    expect(hintOf(turn, "move")).toContain("Wähle die Achse");
    const points = moveHtml({ ...move, kind: "pointToPoint", from: corner, to: origin });
    for (const id of ["move-from", "move-to"]) expect(points).toContain(`data-testid="${id}"`);
    expect(points).toContain("Ursprung");
    expect(points).toContain("Ecke");
    const free = moveHtml({ ...move, kind: "free", matrix: [1, 0, 0, 5, 0, 1, 0, 0, 0, 0, 1, 0] });
    expect(free).toContain('data-testid="move-free"');
    expect(free).toContain("Mit den Griffen in der Ansicht gemacht");
    expect(free).toContain('data-testid="move-kind-free"');
    // The kind bar offers "Frei" only while the step has a free motion.
    expect(moveHtml(move)).not.toContain('data-testid="move-kind-free"');
    for (const kind of ["translate", "rotate", "pointToPoint"]) expect(moveHtml(move)).toContain(`data-testid="move-kind-${kind}"`);
  });

  it("names the chosen bodies by their names, never by an id", () => {
    const out = moveHtml(move);
    expect(out).toContain("Körper1");
    expect(out).not.toContain(">b1<");
    const empty = moveHtml({ ...move, objects: [], invalid: { kind: "noObject" } });
    expect(empty).toContain("Kein Körper gewählt");
    // What is only not chosen yet is said by the pick field, not scolded in the message line.
    expect(hintOf(empty, "move")).toContain("Gib den Abstand");
  });

  it("says a field that does not read once it was used, and a move by 0, in the words of the field", () => {
    const quiet = moveHtml({ ...move, errors: [{ key: "x", parse: null, zeroVector: true }] });
    expect(hintOf(quiet, "move")).toContain("Gib den Abstand");
    const zero = moveHtml({ ...move, touched: true, errors: [{ key: "x", parse: null, zeroVector: true }] });
    expect(hintOf(zero, "move")).toBe("Mit 0 in allen drei Richtungen bewegt sich nichts. Gib in mindestens einer Richtung einen Abstand ein.");
    const bad = moveHtml({ ...move, touched: true, errors: [{ key: "y", parse: { ok: false, error: "notANumber", text: "abc" } }] });
    expect(hintOf(bad, "move")).toContain("abc");
    const angle = moveHtml({ ...move, kind: "rotate", axis: axisZ, touched: true, errors: [{ key: "angle", parse: { ok: false, error: "zero", text: "0" } }] });
    expect(hintOf(angle, "move").length).toBeGreaterThan(0);
  });

  it("says why OK is off, but not what is only not chosen yet", () => {
    const inUse = moveHtml({ ...move, copy: true, invalid: { kind: "bodyInUse", body: "b1", steps: ["f2"] } });
    expect(hintOf(inUse, "move")).toContain("Körper1");
    expect(hintOf(inUse, "move")).toContain("Extrusion1");
    expect(hintOf(inUse, "move")).not.toMatch(/\bb1\b|\bf2\b/);
    expect(hintOf(moveHtml({ ...move, kind: "rotate", invalid: { kind: "noAxis" } }), "move")).toContain("Wähle die Achse");
  });

  it("marks a lost reference at its field and says it once, and a reference that does not fit once in the message line", () => {
    const base: MoveState = { ...move, kind: "rotate", axis: { kind: "bodyEdge", edge: { body: "b1", edge: "f2:side:l1" } } };
    const problem = (code: "reference_lost" | "reference_unsuitable", field: string) => ({ code, message: "english", reference: { step: "f11", field, kind: "edge" as const, body: "b1", name: "f2:side:l1" } });
    const lost = moveHtml({ ...base, failure: { kind: "preview", problem: problem("reference_lost", "transform.axis") } });
    expect(lost).toContain('data-lost-kind="lost"');
    expect(lost).toContain("Bezug verloren");
    expect(hintOf(lost, "move")).toContain("Die gewählte Achse gibt es an dieser Stelle der Zeitleiste nicht mehr");
    const unsuitable = moveHtml({ ...base, failure: { kind: "preview", problem: problem("reference_unsuitable", "transform.axis") } });
    expect(unsuitable).not.toContain("data-lost-kind");
    expect(hintOf(unsuitable, "move")).toContain("keine Achse");
  });

  it("shows the notice of a failed preview with the code of the step, in both languages", () => {
    const problem = { code: "extent_exceeded" as const, message: "english", refs: ["b1"] };
    const failed = moveHtml({ ...move, failure: { kind: "preview", problem } });
    expect(failed).toContain("Vorschau nicht möglich");
    expect(failed).toContain("HC-MOVE-EXTENT_EXCEEDED");
    i18n.setLanguage("en");
    try {
      const en = moveHtml({ ...move, failure: { kind: "rejected", problem } });
      expect(en).toContain("Move not applied");
      expect(hintOf(en, "move")).toContain("Enter the distance in X, Y and Z");
      expect(en).toContain("Copy instead of move");
    } finally {
      i18n.setLanguage("de");
    }
  });

  it("lights the field that takes the next click, and OK follows the state", () => {
    expect(moveHtml(move)).toMatch(/data-testid="move-objects"[^>]*data-active="true"|data-active="true"[^>]*data-testid="move-objects"/);
    const next = moveHtml({ ...move, kind: "rotate" });
    expect(next).toMatch(/data-testid="move-axis"[^>]*data-active="true"|data-active="true"[^>]*data-testid="move-axis"/);
    expect(moveHtml({ ...move, invalid: { kind: "noObject" } })).toMatch(/<button[^>]* disabled=""[^>]*data-testid="move-ok"/);
    expect(moveHtml(move)).not.toMatch(/<button[^>]* disabled=""[^>]*data-testid="move-ok"/);
    expect(moveHtml({ ...move, touched: true, errors: [{ key: "x", parse: null, zeroVector: true }] })).toMatch(/<button[^>]* disabled=""[^>]*data-testid="move-ok"/);
  });
});

describe("the align dialog", () => {
  beforeAll(() => i18n.setLanguage("de"));
  afterAll(() => i18n.setLanguage("de"));

  it("draws the bodies, from, to, the direction and the copy; its words follow the kind of from", () => {
    const empty = alignHtml(align);
    for (const id of ["align-objects", "align-from", "align-to", "align-flip", "align-copy"]) expect(empty).toContain(`data-testid="${id}"`);
    expect(hintOf(empty, "align")).toContain("Wähle die Körper, dann was ausgerichtet wird");
    expect(hintOf(alignHtml({ ...align, from: plane, to: null }), "align")).toContain("Die erste Fläche wird auf die zweite gelegt");
    expect(hintOf(alignHtml({ ...align, from: axisZ, to: null }), "align")).toContain("Die erste Achse wird auf die zweite gelegt");
    expect(hintOf(alignHtml({ ...align, from: origin, to: null }), "align")).toContain("Der erste Punkt wird auf den zweiten verschoben");
  });

  it("keeps the room of the direction row and hides it until there is a direction to flip, with the words of a plane or of an axis", () => {
    // The flip row is the only row of the align dialog that keeps its room while hidden: the frame wraps it in an invisible, aria-hidden block.
    const hidden = (markup: string) => markup.includes('<div class="invisible" aria-hidden="true">');
    expect(hidden(alignHtml(align))).toBe(true);
    expect(hidden(alignHtml({ ...align, from: origin, to: corner }))).toBe(true);
    expect(hidden(alignHtml({ ...align, from: plane, to: plane }))).toBe(false);
    expect(alignHtml({ ...align, from: plane, to: plane })).toContain("Gleichgerichtet statt aufeinander");
    expect(alignHtml({ ...align, from: axisZ, to: axisZ })).toContain("Richtung umkehren");
  });

  it("names what is chosen by its name and says what is missing quietly", () => {
    const out = alignHtml({ ...align, from: plane, to: origin });
    expect(out).toContain("XY");
    expect(out).toContain("Ursprung");
    expect(alignHtml(align)).toContain("Nichts gewählt");
    expect(hintOf(alignHtml({ ...align, invalid: { kind: "noFrom" } }), "align")).toContain("Wähle die Körper, dann was ausgerichtet wird");
    expect(hintOf(alignHtml({ ...align, copy: true, from: plane, to: plane, invalid: { kind: "bodyInUse", body: "b1", steps: ["f2"] } }), "align")).toContain("Körper1");
  });

  it("marks a lost reference at its field, and a reference that does not fit in the message line with the words of its kind", () => {
    const face: GeomRef = { kind: "bodyFace", face: { body: "b1", face: "f2:end" } };
    const problem = (code: "reference_lost" | "reference_ambiguous" | "face_not_planar", field: string) => ({ code, message: "english", reference: { step: "f11", field, kind: "face" as const, body: "b1", name: "f2:end" } });
    const lost = alignHtml({ ...align, from: face, to: plane, failure: { kind: "preview", problem: problem("reference_lost", "from") } });
    expect(lost).toContain('data-lost-kind="lost"');
    expect(hintOf(lost, "align")).toContain("Der gewählte Bezug „Von“ ist an dieser Stelle der Zeitleiste nicht mehr da");
    const ambiguous = alignHtml({ ...align, from: face, to: plane, failure: { kind: "preview", problem: problem("reference_ambiguous", "from") } });
    expect(ambiguous).toContain('data-lost-kind="ambiguous"');
    const notPlanar = alignHtml({ ...align, from: face, to: plane, failure: { kind: "preview", problem: problem("face_not_planar", "from") } });
    expect(hintOf(notPlanar, "align")).toContain("keine Ebene");
    expect(ids(lost, "align").length).toBeGreaterThan(4);
  });

  it("shows the notice of a failed preview with the code of the step, in both languages", () => {
    const problem = { code: "align_degenerate" as const, message: "english", refs: ["f11"] };
    const failed = alignHtml({ ...align, from: plane, to: plane, failure: { kind: "preview", problem } });
    expect(failed).toContain("Vorschau nicht möglich");
    expect(failed).toContain("HC-ALIGN-ALIGN_DEGENERATE");
    i18n.setLanguage("en");
    try {
      const en = alignHtml({ ...align, from: plane, to: plane, failure: { kind: "rejected", problem } });
      expect(en).toContain("Alignment not applied");
      expect(hintOf(en, "align")).toContain("The first face is laid onto the second");
    } finally {
      i18n.setLanguage("de");
    }
  });

  it("enables OK only when the bodies and both references are chosen", () => {
    expect(alignHtml({ ...align, invalid: { kind: "noFrom" } })).toMatch(/<button[^>]* disabled=""[^>]*data-testid="align-ok"/);
    expect(alignHtml({ ...align, from: plane, to: plane })).not.toMatch(/<button[^>]* disabled=""[^>]*data-testid="align-ok"/);
  });
});
