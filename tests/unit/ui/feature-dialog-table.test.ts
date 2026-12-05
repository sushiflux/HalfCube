// The frame's rows for a small table and for a field that takes the next click: a section heading, a row of two number fields with their column
// captions, the placeholder of a number field, a row hidden without its room, and the active pick field. Static markup (the click and the focus
// are a real window's business: tests/e2e) plus the pure rules of the list of rows.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { checkFields, isCollapsed, messageHost } from "../../../app/src/ui/feature-dialog/validate.ts";
import type { ColumnsSpec, FieldSpec, HeadingSpec, NumberFieldSpec, PairFieldSpec, PickFieldSpec } from "../../../app/src/ui/feature-dialog/types.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { FeatureDialog } = await load<{ FeatureDialog: ComponentType<Record<string, unknown>> }>("../../../app/src/ui/feature-dialog/FeatureDialog.tsx");

const noop = () => undefined;

function dialog(fields: readonly FieldSpec[], extra: Record<string, unknown> = {}): string {
  return renderToStaticMarkup(
    createElement(FeatureDialog, {
      id: "t",
      title: "Testfunktion",
      glyph: "fnExtrude",
      ariaLabel: "Testfunktion",
      closeLabel: "Fenster schließen",
      fields,
      message: { text: "Hinweis", problem: false },
      focusKey: "",
      canConfirm: true,
      confirming: false,
      onConfirm: noop,
      onCancel: noop,
      ...extra,
    }),
  );
}

const heading: HeadingSpec = { type: "heading", id: "gradient", label: "Verlauf" };
const columns: ColumnsSpec = { type: "columns", id: "cols", label: "", captions: ["Start", "Ende"] };
const cell = (testId: string, value: string, extra: Partial<NumberFieldSpec> = {}) => ({ type: "number" as const, value, onChange: noop, unit: "%", ariaLabel: testId, testId, ...extra });
const pair: PairFieldSpec = { type: "pair", id: "size", label: "Größe", first: cell("t-size-start", "100"), second: cell("t-size-end", "40") };
const number: NumberFieldSpec = { type: "length", id: "len", label: "Länge", value: "10", onChange: noop, unit: "mm", ariaLabel: "Länge", testId: "t-len" };
const pick: PickFieldSpec = { type: "pick", id: "face", label: "Fläche", kind: "face", chosen: [], emptyText: "Keine Fläche gewählt", testId: "t-face" };

describe("the section heading", () => {
  beforeAll(() => i18n.setLanguage("de"));

  it("is a band with its text over the full width and the accent line, and no control", () => {
    const html = dialog([heading, number]);
    expect(html).toContain("<h3");
    expect(html).toContain('data-testid="heading-gradient"');
    expect(html).toContain(">Verlauf</h3>");
    expect(html).toContain("-mx-3.5");
    expect(html).toContain("before:bg-primary");
  });

  it("keeps its room when hidden like any other row, and takes none when collapsed", () => {
    expect(dialog([{ ...heading, hidden: true }, number])).toContain('class="invisible"');
    expect(dialog([{ ...heading, hidden: true }, number])).toContain("Verlauf");
    expect(dialog([{ ...heading, hidden: true, collapse: true }, number])).not.toContain("Verlauf");
  });
});

describe("the row of two number fields", () => {
  it("draws both fields side by side in the columns of the captions, each with its own test id and value", () => {
    const html = dialog([columns, pair]);
    expect(html).toContain("grid-cols-[112px_112px]");
    expect(html).toContain('data-testid="t-size-start"');
    expect(html).toContain('data-testid="t-size-end"');
    expect(html).toContain('value="100"');
    expect(html).toContain('value="40"');
    expect(html.indexOf("t-size-start")).toBeLessThan(html.indexOf("t-size-end"));
    expect(html).toContain("Größe");
  });

  it("says the captions once, in the places of the fields, and hides them from a screen reader (the fields carry their own names)", () => {
    const html = dialog([columns, pair]);
    expect(html).toContain('data-testid="columns-cols"');
    expect(html).toContain(">Start<");
    expect(html).toContain(">Ende<");
    expect(html).toContain('aria-hidden="true" data-testid="columns-cols"');
    expect(html).toContain('aria-label="t-size-start"');
  });

  it("turns only the wrong cell red and links it to the message under the fields", () => {
    const html = dialog([{ ...pair, second: cell("t-size-end", "0", { invalid: true }) }]);
    expect(html.match(/aria-invalid="true"/g)).toHaveLength(1);
    expect(html).toContain('aria-describedby="t-hint"');
    // The message the frame shows is the element the field points to.
    expect(html).toContain('id="t-hint"');
    expect(dialog([pair])).not.toContain("aria-invalid");
    expect(dialog([pair])).not.toContain("aria-describedby");
  });

  it("gives every cell its own unit, tip and formula names, like a number field of its own", () => {
    const html = dialog([{ ...pair, first: cell("a", "26", { unit: "mm", tip: "Abstand am Anfang" }) }]);
    expect(html).toContain('data-tip="Abstand am Anfang"');
    expect(html).toContain(">mm<");
    expect(html).toContain(">%<");
  });

  it("keeps the room of the row when hidden and takes none when collapsed", () => {
    expect(dialog([{ ...pair, hidden: true }])).toContain('class="invisible"');
    const gone = dialog([{ ...pair, hidden: true, collapse: true }, number]);
    expect(gone).not.toContain("t-size-start");
    expect(gone).toContain("t-len");
  });

  it("counts a primary cell as the dialog's one primary field", () => {
    const primary = { ...pair, first: cell("a", "1", { primary: true }) };
    expect(() => checkFields("t", [primary])).not.toThrow();
    expect(() => checkFields("t", [primary, { ...number, primary: true }])).toThrow("more than one primary field");
    expect(() => checkFields("t", [{ ...primary, second: cell("b", "2", { primary: true }) }])).toThrow("more than one primary field");
  });
});

describe("a number field's placeholder", () => {
  it("shows its words while empty, muted, and nothing without it", () => {
    const html = dialog([{ ...number, value: "", placeholder: "Original" }]);
    expect(html).toContain('placeholder="Original"');
    expect(html).toContain("placeholder:text-muted");
    expect(dialog([number])).not.toContain("placeholder=");
  });

  it("works in the cells of a pair too", () => {
    const html = dialog([{ ...pair, first: cell("a", "", { placeholder: "Original" }) }]);
    expect(html).toContain('placeholder="Original"');
  });
});

describe("a row hidden without its room", () => {
  const rows: FieldSpec[] = [number, { ...pair, hidden: true, collapse: true }, { ...pick, id: "face2", testId: "t-face2" }];

  it("is not in the markup at all, where a row that is only hidden stays invisible", () => {
    const html = dialog(rows);
    expect(html).not.toContain("t-size-start");
    expect(html).not.toContain("invisible");
    expect(dialog([number, { ...pair, hidden: true }])).toContain("invisible");
  });

  it("does nothing while the row is shown or without hidden", () => {
    expect(isCollapsed({ ...pair, collapse: true })).toBe(false);
    expect(isCollapsed({ ...pair, hidden: false, collapse: true })).toBe(false);
    expect(isCollapsed({ ...pair, hidden: true })).toBe(false);
    expect(isCollapsed({ ...pair, hidden: true, collapse: true })).toBe(true);
    expect(dialog([{ ...pair, collapse: true }])).toContain("t-size-start");
  });

  it("keeps the message under the nearest drawn row above the one it was to stand under", () => {
    const fields: FieldSpec[] = [number, pick, { ...pair, hidden: true, collapse: true }];
    expect(messageHost(fields)).toBe("face");
    expect(messageHost(fields, "size")).toBe("face");
    expect(messageHost(fields, "len")).toBe("len");
    expect(messageHost([{ ...number, hidden: true, collapse: true }], "len")).toBeUndefined();
    // The message itself is still on the page, once.
    const html = dialog(fields, { messageAfter: "size" });
    expect(html.match(/data-testid="t-hint"/g)).toHaveLength(1);
    expect(html.indexOf("t-face")).toBeLessThan(html.indexOf("t-hint"));
  });

  it("still refuses a message under a row that is not in the list", () => {
    expect(() => checkFields("t", [number], "nope")).toThrow("which is not there");
  });
});

describe("the active pick field", () => {
  it("is a display as before without onActivate: a span, no button", () => {
    const html = dialog([pick]);
    expect(html).not.toContain("<button type=\"button\" aria-pressed");
    expect(html).not.toContain("data-active");
  });

  it("is a button that says whether it is the active one, and the active one carries the ring as an outline (no room)", () => {
    const idle = dialog([{ ...pick, onActivate: noop }]);
    expect(idle).toContain('aria-pressed="false"');
    expect(idle).toContain('data-testid="t-face"');
    expect(idle).not.toContain("data-active");
    const active = dialog([{ ...pick, onActivate: noop, active: true }]);
    expect(active).toContain('aria-pressed="true"');
    expect(active).toContain('data-active="true"');
    expect(active).toContain("outline-primary");
    // The ring never changes the field's size: it is an outline, not a border or a ring that takes room.
    expect(active).toContain("outline-2");
    expect(active).not.toContain("border-2");
  });

  it("shows the active ring on a display too (the command may mark the field without making it clickable)", () => {
    expect(dialog([{ ...pick, active: true }])).toContain('data-active="true"');
  });

  it("keeps the clear button of a chosen field next to it", () => {
    const html = dialog([{ ...pick, chosen: ["Fläche 1"], onClear: noop, onActivate: noop, active: true }]);
    expect(html).toContain("Fläche 1");
    expect(html).toContain('data-testid="t-face-clear"');
  });
});

describe("the row of the four operations", () => {
  const operation = (available: readonly ("newBody" | "join" | "cut" | "intersect")[]): FieldSpec => ({ type: "operation", id: "operation", value: "newBody", onChange: noop, available, testIdPrefix: "t" });

  it("stands its name over the bar when there are four, because the bar is wider than the column beside a name", () => {
    const four = dialog([operation(["newBody", "join", "cut", "intersect"])]);
    expect(four).toContain('<span class="mb-1 block');
    expect(four).not.toContain("grid-cols-[var(--hc-label-w,78px)_1fr]");
    const two = dialog([operation(["newBody", "join"])]);
    expect(two).toContain("grid-cols-[var(--hc-label-w,78px)_1fr]");
    expect(two).not.toContain('<span class="mb-1 block');
  });
});
