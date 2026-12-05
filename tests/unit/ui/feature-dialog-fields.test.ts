// The select field, the read-only value row and the tip of a choice option of the shared dialog frame, rendered to static markup (the open list and
// the focus are a real window's business: tests/e2e). Same rules as the other fields: the row keeps its height and its place, a field that
// is not right is red, a row that comes and goes keeps its room.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { checkFields } from "../../../app/src/ui/feature-dialog/validate.ts";
import type { ChoiceFieldSpec, FieldSpec, SelectFieldSpec, ValueRowSpec } from "../../../app/src/ui/feature-dialog/types.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { FeatureDialog } = await load<{ FeatureDialog: ComponentType<Record<string, unknown>> }>("../../../app/src/ui/feature-dialog/FeatureDialog.tsx");

const noop = () => undefined;

const select: SelectFieldSpec = {
  type: "select",
  id: "size",
  label: "Größe",
  ariaLabel: "Größe des Gewindes",
  value: "M6",
  onChange: noop,
  options: [
    { value: "M5", label: "M5", testId: "o-m5" },
    { value: "M6", label: "M6 (Regelgewinde)", testId: "o-m6", tip: "Steigung 1 mm" },
    { value: "M7", label: "M7", disabled: true, hint: "Nicht genormt" },
  ],
  placeholder: "Keine Größe gewählt",
  testId: "t-size",
};
const value: ValueRowSpec = { type: "value", id: "minor", label: "Kerndurchmesser", text: "4,917 mm", testId: "t-minor" };

function dialog(fields: readonly FieldSpec[]): string {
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
    }),
  );
}

describe("the select field", () => {
  beforeAll(() => i18n.setLanguage("de"));

  it("shows the chosen entry on a field of the height of the others, closed, with its chevron and without the list", () => {
    const html = dialog([select]);
    expect(html).toContain('data-testid="t-size"');
    expect(html).toContain('data-kind="select"');
    expect(html).toContain('data-value="M6"');
    expect(html).toContain('aria-label="Größe des Gewindes"');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("M6 (Regelgewinde)");
    expect(html).toContain("h-7");
    // The list is not on the page until the field is opened, and the other entries are not drawn.
    expect(html).not.toContain('data-testid="o-m5"');
    expect(html).not.toContain("Nicht genormt");
  });

  it("says its placeholder, muted, while the value is none of the options", () => {
    const html = dialog([{ ...select, value: "" }]);
    expect(html).toContain("Keine Größe gewählt");
    expect(html).not.toContain('data-value="');
    expect(html).toContain("text-muted");
  });

  it("is red and says so to a reader of the DOM while the choice is not acceptable", () => {
    const bad = dialog([{ ...select, invalid: true }]);
    expect(bad).toContain('aria-invalid="true"');
    expect(bad).toContain("border-error");
    expect(dialog([select])).not.toContain("aria-invalid");
  });

  it("has its own tooltip when it has a tip, and none otherwise", () => {
    expect(dialog([{ ...select, tip: "Die Größe aus der Norm" }])).toContain('data-tip="Die Größe aus der Norm"');
    expect(dialog([select])).not.toContain("data-tip=");
  });

  it("says why there is nothing to choose instead of an empty field", () => {
    const html = dialog([{ ...select, options: [], empty: { text: "Keine Größen", testId: "t-none" } }]);
    expect(html).toContain('data-testid="t-none"');
    expect(html).toContain("Keine Größen");
    expect(html).not.toContain('data-kind="select"');
  });

  it("keeps its room when hidden: invisible and out of the reading order", () => {
    const html = dialog([{ ...select, hidden: true }]);
    expect(html).toContain('class="invisible"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('data-testid="t-size"');
  });

  it("is refused as a mistake of the kind when two entries have the same value", () => {
    const twice: SelectFieldSpec = { ...select, options: [{ value: "a", label: "A" }, { value: "a", label: "A2" }] };
    expect(() => checkFields("t", [twice])).toThrow('The dialog "t" has the option "a" twice in the select "size".');
    expect(() => checkFields("t", [select])).not.toThrow();
    expect(() => dialog([twice])).toThrow("twice in the select");
  });
});

describe("the read-only value row", () => {
  it("shows the text in a box of the height of an input, with the name of the row, and nothing to type into", () => {
    const html = dialog([value]);
    expect(html).toContain("Kerndurchmesser");
    expect(html).toContain('data-testid="t-minor"');
    expect(html).toContain('data-kind="value"');
    expect(html).toContain("4,917 mm");
    expect(html).toContain("h-7");
    expect(html).not.toContain("<input");
  });

  it("can draw its digits monospaced, carries a tip, and keeps its room when hidden", () => {
    const html = dialog([{ ...value, mono: true, tip: "Aus der Größe berechnet", hidden: true }]);
    expect(html).toContain("mono");
    expect(html).toContain('data-tip="Aus der Größe berechnet"');
    expect(html).toContain('class="invisible"');
  });

  it("counts for the rules of the frame like every field: its id is unique", () => {
    expect(() => checkFields("t", [value, { ...value }])).toThrow('has the field "minor" twice');
  });
});

describe("the tip of a choice option", () => {
  const choice: ChoiceFieldSpec = {
    type: "choice",
    id: "side",
    label: "Seite",
    ariaLabel: "Seite",
    value: "a",
    onChange: noop,
    options: [
      { value: "a", label: "Außen", testId: "o-a", tip: "Außengewinde auf einem Bolzen" },
      { value: "b", label: "Innen", testId: "o-b" },
      { value: "c", label: "Beides", testId: "o-c", disabled: true, hint: "Kommt später", tip: "wird nicht gezeigt" },
    ],
  };

  it("is the tooltip of that one segment; a segment without a tip has none", () => {
    const html = dialog([choice]);
    expect(html).toContain('data-tip="Außengewinde auf einem Bolzen"');
    expect(html.match(/data-tip="/g)).toHaveLength(2);
  });

  it("gives way to the reason of a disabled option", () => {
    const html = dialog([choice]);
    expect(html).toContain('data-tip="Kommt später"');
    expect(html).not.toContain("wird nicht gezeigt");
  });

  it("changes nothing for a choice without tips (the markup of a segment is the same)", () => {
    const plain = dialog([{ ...choice, options: [{ value: "a", label: "Außen", testId: "o-a" }, { value: "b", label: "Innen", testId: "o-b" }] }]);
    expect(plain).not.toContain("data-tip=");
    expect(plain).toContain('data-testid="o-a"');
  });
});
