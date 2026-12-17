// "Als Referenzmaß" / "Als treibendes Maß" (screens/sketch/dimension-mode.ts, DimensionModeCard.tsx, SketchSession.setSelectedDimensionDriving): which
// selected dimension the card acts on, what it says, that a click turns into exactly one editor call, and that a refused switch to a driving dimension
// opens the usual message without offering a reference dimension (it is one already). The real editor's side (value stays, one undo step, formulas) is
// tests/unit/model/dimension-driving.test.ts; the page is tests/e2e/specs/sketch-constraints.spec.ts.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";
import type { EditOutcome, SketchView } from "../../../app/src/model/index.ts";
import { switchableDimension, switchTexts } from "../../../app/src/screens/sketch/dimension-mode.ts";
import { rejectText } from "../../../app/src/screens/sketch/reject-model.ts";
import { SketchSession, type RejectChoice, type Rejection, type SessionState } from "../../../app/src/screens/sketch/session.ts";
import { FakeEditor, FakeLayer } from "./fakes.ts";

// The component is loaded through a variable path: the node project of the tests has no JSX setting, Vitest compiles the file itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { DimensionModeCard } = await load<{ DimensionModeCard: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/sketch/DimensionModeCard.tsx");

const translate = (language: "de" | "en") => (key: MessageKey, params?: Record<string, string | number>) => formatMessage(lookup(catalogues[language], key), params);

type DimView = SketchView["dimensions"][number];
const dim = (id: string, over: Partial<DimView> = {}): DimView => ({ id, kind: "distance", refs: ["l1"], value: { value: 40, unit: "mm" }, driving: true, label: { x: 20, y: 5 }, state: "ok", ...over });

let editor: FakeEditor;
let layer: FakeLayer;
let session: SketchSession;
let rejections: Rejection[];
let choice: RejectChoice;

function start(dimensions: DimView[]): void {
  editor = new FakeEditor();
  editor.seed({ points: [["p1", 0, 0], ["p2", 40, 0]], lines: [["l1", "p1", "p2"]] });
  editor.view.dimensions.push(...dimensions);
  layer = new FakeLayer(editor);
  rejections = [];
  choice = "cancel";
  session = new SketchSession({
    editor,
    layer,
    options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
    reject: (r) => {
      rejections.push(r);
      return Promise.resolve(choice);
    },
    decimalComma: false,
  });
}
const calls = (name: string) => editor.calls.filter((c) => c.name === name);
const refusal = (code: "sketch_conflicting" | "sketch_redundant"): EditOutcome => ({
  ok: false,
  reason: "rejected",
  problem: { code, message: "The sketch was not solved." },
  conflicting: code === "sketch_conflicting" ? ["k9"] : [],
  redundant: code === "sketch_redundant" ? ["d1"] : [],
});

describe("which dimension the card acts on", () => {
  const view = { dimensions: [dim("d1"), dim("d2", { driving: false }), dim("d3", { kind: "offset", refs: ["l1", "l2"] })] } as unknown as SketchView;

  it("exactly one selected dimension, driving or reference", () => {
    expect(switchableDimension(view, ["d1"])?.id).toBe("d1");
    expect(switchableDimension(view, ["d2"])?.id).toBe("d2");
  });

  it("nothing for no selection, several, something that is no dimension, and the offset dimension (it always drives)", () => {
    expect(switchableDimension(view, [])).toBeNull();
    expect(switchableDimension(view, ["d1", "d2"])).toBeNull();
    expect(switchableDimension(view, ["l1"])).toBeNull();
    expect(switchableDimension(view, ["d3"])).toBeNull();
  });

  it("a driving dimension is offered as reference dimension and a reference dimension as driving one", () => {
    expect(switchTexts({ driving: true })).toEqual({ label: "sketch.dim.asReference", hint: "sketch.dim.asReferenceHint" });
    expect(switchTexts({ driving: false })).toEqual({ label: "sketch.dim.asDriving", hint: "sketch.dim.asDrivingHint" });
    // The words follow the agreed dimension vocabulary in both languages.
    expect(catalogues.de.sketch.dim.asReference).toBe("Als Referenzmaß");
    expect(catalogues.de.sketch.dim.asDriving).toBe("Als treibendes Maß");
    expect(catalogues.en.sketch.dim.asReference).toBe("As reference dimension");
    expect(catalogues.en.sketch.dim.asDriving).toBe("As driving dimension");
  });
});

describe("the card", () => {
  const state = (over: Partial<SessionState>): SessionState => ({ tool: "select", prompt: "select", waiting: "select", selection: [], inProgress: false, typed: null, dimEdit: null, ghost: null, notice: null, dragBlocked: false, cursor: null, toolOptions: [], limit: null, explained: [], ...over });
  const render = (st: SessionState) => {
    start([dim("d1"), dim("d2", { driving: false })]);
    return renderToStaticMarkup(createElement(DimensionModeCard, { session, state: st, view: editor.view }));
  };

  it("shows the switch that fits the selected dimension, in both languages", () => {
    i18n.setLanguage("de");
    expect(render(state({ selection: ["d1"] }))).toContain("Als Referenzmaß");
    expect(render(state({ selection: ["d2"] }))).toContain("Als treibendes Maß");
    i18n.setLanguage("en");
    expect(render(state({ selection: ["d1"] }))).toContain("As reference dimension");
    expect(render(state({ selection: ["d2"] }))).toContain("As driving dimension");
    i18n.setLanguage("de");
    expect(render(state({ selection: ["d1"] }))).toContain('data-testid="sketch-dimension-mode-button"');
  });

  it("is not there without exactly one dimension selected, while a tool works, while a value is typed", () => {
    expect(render(state({ selection: [] }))).toBe("");
    expect(render(state({ selection: ["d1", "d2"] }))).toBe("");
    expect(render(state({ selection: ["l1"] }))).toBe("");
    expect(render(state({ selection: ["d1"], tool: "line" }))).toBe("");
    expect(render(state({ selection: ["d1"], inProgress: true }))).toBe("");
    expect(render(state({ selection: ["d1"], dimEdit: { id: "d1", dimKind: "distance", text: "40", unit: "mm", quantity: "length", error: null, at: [20, 5] } }))).toBe("");
  });
});

describe("switching", () => {
  beforeEach(() => start([dim("d1"), dim("d2", { driving: false })]));

  it("a driving dimension becomes a reference dimension: one editor call, nothing else, the selection stays", async () => {
    session.select(["d1"]);
    await session.setSelectedDimensionDriving(false);
    expect(calls("setDriving").map((c) => c.args)).toEqual([["d1", false]]);
    expect(rejections).toHaveLength(0);
    expect(session.getState().selection).toEqual(["d1"]);
  });

  it("a reference dimension becomes a driving one", async () => {
    session.select(["d2"]);
    await session.setSelectedDimensionDriving(true);
    expect(calls("setDriving").map((c) => c.args)).toEqual([["d2", true]]);
  });

  it("does nothing when the dimension is in the wanted state already or nothing fitting is selected", async () => {
    session.select(["d1"]);
    await session.setSelectedDimensionDriving(true);
    session.select(["l1"]);
    await session.setSelectedDimensionDriving(false);
    expect(calls("setDriving")).toHaveLength(0);
  });

  it("a refused switch to a driving dimension opens the message, never silently, and offers no reference dimension", async () => {
    editor.refuse = (name) => (name === "setDriving" ? refusal("sketch_redundant") : undefined);
    session.select(["d2"]);
    choice = "reference";
    await session.setSelectedDimensionDriving(true);
    expect(rejections).toHaveLength(1);
    expect(rejections[0]!.action).toMatchObject({ kind: "dimension", dimension: { existingId: "d2", switchToDriving: true } });
    // The "reference" choice cannot do anything here: no second call and no new dimension.
    expect(calls("setDriving")).toHaveLength(1);
    expect(calls("addDimension")).toHaveLength(0);
    for (const lang of ["de", "en"] as const) {
      const text = rejectText(translate(lang), rejections[0]!, false);
      expect(text.offerReference).toBe(false);
      expect(JSON.stringify(text.blocks)).toContain(lang === "de" ? "nicht als treibendes Maß übernommen" : "not applied as a driving dimension");
      expect(JSON.stringify(text.blocks)).not.toContain(catalogues[lang].sketch.reject.dimensionChoice);
    }
  });

  it("a refused switch to a reference dimension (a formula uses it) opens the message of the formula", async () => {
    editor.refuse = () => ({ ok: false, reason: "invalid", message: "A formula uses this dimension.", binding: { kind: "inUse", users: [] } as never });
    session.select(["d1"]);
    await session.setSelectedDimensionDriving(false);
    expect(rejections).toHaveLength(1);
    expect(rejections[0]!.outcome).toMatchObject({ reason: "invalid" });
  });
});
