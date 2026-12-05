// The dialog of the text tool in the shared frame, rendered to static markup (no browser in the unit tests): its four rows, the primary text
// field, and above all the live check: for every state of the values the message under the fields, the red fields and the state of OK. The
// typing itself (every key goes through the tool's setters, which the tool test covers) and the keyboard are in a real window (tests/e2e).
// Also the new text field of the frame.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DocumentSettings } from "../../../app/src/document/types.ts";
import { forgetFonts } from "../../../app/src/fonts/outline.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { TextTool } from "../../../app/src/screens/sketch/draw/text.ts";
import { checkFields, isTextField } from "../../../app/src/ui/feature-dialog/validate.ts";
import type { FieldSpec, TextFieldSpec } from "../../../app/src/ui/feature-dialog/types.ts";
import { registerShippedFonts } from "../fonts/font-files.ts";
import { FakeEditor, PX_PER_MM } from "../sketch/fakes.ts";

// The components are loaded through variable paths: the node project of the tests has no JSX setting, Vitest compiles the files itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { TextDialog } = await load<{ TextDialog: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/sketch/TextDialog.tsx");
const { FeatureDialog } = await load<{ FeatureDialog: ComponentType<Record<string, unknown>> }>("../../../app/src/ui/feature-dialog/FeatureDialog.tsx");

beforeAll(() => registerShippedFonts());

const mm: DocumentSettings = { lengthUnit: "mm" };
const session = { refresh: () => undefined };

/** A text tool whose baseline starts at the origin, with the values the test sets. */
function open(setup: (tool: TextTool) => void = () => undefined, settings: DocumentSettings = mm): { tool: TextTool; html: () => string } {
  const editor = new FakeEditor();
  const tool = new TextTool({
    view: () => editor.getView(),
    editor,
    run: (_a, call) => call(),
    done: () => undefined,
    selection: () => [],
    setSelection: () => undefined,
    editDimension: () => undefined,
    notify: () => undefined,
    pxPerMm: () => PX_PER_MM,
  });
  void tool.down({ x: 0, y: 0, at: [0, 0], hit: null, shift: false });
  setup(tool);
  return { tool, html: () => renderToStaticMarkup(createElement(TextDialog, { session, tool, settings })) };
}

/** The attributes of the element with this test id. */
const tag = (html: string, testId: string): string => new RegExp(`<[a-z]+[^>]*data-testid="${testId}"[^>]*>`).exec(html)?.[0] ?? "";
const hint = (html: string): string => /<p[^>]*data-testid="text-hint"[^>]*>(.*?)<\/p>/s.exec(html)?.[1] ?? "";
const okButton = (html: string): string => /<button[^>]*data-testid="text-ok"[^>]*>/.exec(html)?.[0] ?? "";
const invalid = (html: string, testId: string): boolean => tag(html, testId).includes('aria-invalid="true"');
const hintIsProblem = (html: string): boolean => /<p[^>]*data-testid="text-hint"[^>]*>/.exec(html)?.[0].includes('data-invalid="true"') ?? false;

describe("the dialog", () => {
  beforeEach(() => i18n.setLanguage("de"));

  it("is the frame's window with the four rows in the order text, font, weight, height, and OK and Cancel", () => {
    const html = open().html();
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-label="Text in die Skizze einfügen"');
    for (const id of ["text-dialog", "text-close", "text-cancel", "text-ok", "text-hint", "text-text", "text-weight", "text-height", "text-font-geist", "text-font-geist-mono"]) expect(html).toContain(`data-testid="${id}"`);
    const at = ["text-text", "text-font-geist", "text-weight", "text-height", "text-hint"].map((id) => html.indexOf(`data-testid="${id}"`));
    expect(at.every((i) => i > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    for (const label of [">Text<", ">Schrift<", ">Schriftstärke<", ">Schrifthöhe<"]) expect(html).toContain(label);
    expect(html).toContain('data-mode="create"');
  });

  it("starts with an empty text field, Geist chosen, weight 400 and 10 mm, and says what it needs without a red message", () => {
    const html = open().html();
    expect(tag(html, "text-text")).toContain('value=""');
    expect(tag(html, "text-text")).toContain('placeholder="Text eingeben"');
    expect(tag(html, "text-weight")).toContain('value="400"');
    expect(tag(html, "text-height")).toContain('value="10"');
    expect(tag(html, "text-font-geist")).toContain('aria-checked="true"');
    expect(tag(html, "text-font-geist-mono")).toContain('aria-checked="false"');
    expect(html).toMatch(/>mm<\/span>/);
    expect(hint(html)).toBe("Gib den Text ein.");
    expect(hintIsProblem(html)).toBe(false);
    expect(okButton(html)).toContain('disabled=""');
    for (const id of ["text-text", "text-weight", "text-height"]) expect(invalid(html, id)).toBe(false);
  });

  it("OK works and the message gives the width as soon as the values make a text", () => {
    const html = open((t) => t.setText("Hallo")).html();
    expect(hint(html)).toMatch(/^Breite \d+,\d+ mm\. Ein Klick in die Skizze setzt den Text neu, Ziehen dreht ihn\.$/);
    expect(hintIsProblem(html)).toBe(false);
    expect(okButton(html)).not.toContain('disabled=""');
    expect(tag(html, "text-text")).toContain('value="Hallo"');
  });

  it("shows what was typed in every field: the text, the font, the weight, the height", () => {
    const html = open((t) => {
      t.setText("Typ");
      t.setFont("Geist Mono");
      t.setWeight("650");
      t.setHeight("12,5");
    }).html();
    expect(tag(html, "text-text")).toContain('value="Typ"');
    expect(tag(html, "text-font-geist-mono")).toContain('aria-checked="true"');
    expect(tag(html, "text-weight")).toContain('value="650"');
    expect(tag(html, "text-height")).toContain('value="12,5"');
  });

  describe("live check: one concrete message, the fields that are wrong in red, OK off", () => {
    const wrong = (html: string, field: "text-text" | "text-weight" | "text-height") => {
      expect(hintIsProblem(html)).toBe(true);
      expect(okButton(html)).toContain('disabled=""');
      for (const id of ["text-text", "text-weight", "text-height"] as const) expect(invalid(html, id)).toBe(id === field);
    };

    it("a text that was typed and emptied again", () => {
      const html = open((t) => {
        t.setText("a");
        t.setText("");
      }).html();
      expect(hint(html)).toBe("Gib den Text ein.");
      wrong(html, "text-text");
    });

    it("a text of spaces only", () => {
      const html = open((t) => t.setText("   ")).html();
      expect(hint(html)).toBe("Der Text enthält nur Leerzeichen. Er braucht mindestens ein sichtbares Zeichen.");
      wrong(html, "text-text");
    });

    it("a character the font has no glyph for, named with the font", () => {
      const html = open((t) => t.setText("Preis 漢")).html();
      expect(hint(html)).toBe("Die Schrift Geist hat kein Zeichen für „漢“. Entferne es oder wähle eine andere Schrift.");
      wrong(html, "text-text");
      // The same text in the other font has the same problem, named for that font.
      expect(hint(open((t) => { t.setText("漢字"); t.setFont("Geist Mono"); }).html())).toBe("Die Schrift Geist Mono hat keine Zeichen für „漢“, „字“. Entferne sie oder wähle eine andere Schrift.");
    });

    it("a weight that is no number or out of range, and an empty weight", () => {
      const html = (weight: string) => open((t) => { t.setText("A"); t.setWeight(weight); }).html();
      expect(hint(html("950"))).toBe("Die Schriftstärke 950 liegt außerhalb von 100 bis 900.");
      wrong(html("950"), "text-weight");
      expect(hint(html("fett"))).toBe("„fett“ ist keine Schriftstärke. Erlaubt ist eine ganze Zahl von 100 bis 900.");
      wrong(html("fett"), "text-weight");
      expect(hint(html(""))).toBe("Gib eine Schriftstärke ein, eine ganze Zahl von 100 bis 900.");
      wrong(html(""), "text-weight");
    });

    it("a height of 0, a negative height, an empty height, a height that is no number", () => {
      const html = (height: string) => open((t) => { t.setText("A"); t.setHeight(height); }).html();
      expect(hint(html("0"))).toBe("Die Höhe darf nicht 0 sein. Sie ist die Höhe der Großbuchstaben.");
      wrong(html("0"), "text-height");
      expect(hint(html("-5"))).toBe("Die Höhe muss größer als 0 sein.");
      wrong(html("-5"), "text-height");
      expect(hint(html(""))).toBe("Gib die Höhe der Großbuchstaben ein.");
      wrong(html(""), "text-height");
      expect(hint(html("viel"))).toContain("viel");
      wrong(html("viel"), "text-height");
    });

    it("the first problem of the fields, number fields first: a wrong weight is told while the text has a glyph problem too", () => {
      const html = open((t) => { t.setText("漢"); t.setWeight("1"); }).html();
      expect(hint(html)).toContain("Die Schriftstärke 1");
      wrong(html, "text-weight");
    });

    it("the fonts still loading are no red message, and no OK", () => {
      forgetFonts();
      try {
        const html = open((t) => t.setText("Hallo")).html();
        expect(hint(html)).toBe("Die Schriften werden geladen …");
        expect(hintIsProblem(html)).toBe(false);
        expect(okButton(html)).toContain('disabled=""');
        for (const id of ["text-text", "text-weight", "text-height"]) expect(invalid(html, id)).toBe(false);
      } finally {
        registerShippedFonts();
      }
    });

    it("every problem goes away with its fix", () => {
      const { tool, html } = open((t) => { t.setText("A"); t.setWeight("5"); });
      expect(hintIsProblem(html())).toBe(true);
      tool.setWeight("500");
      expect(hintIsProblem(html())).toBe(false);
      expect(okButton(html())).not.toContain('disabled=""');
    });
  });

  it("writes the height in the unit of the document, with its name for the screen reader", () => {
    const inch: DocumentSettings = { lengthUnit: "in" };
    const html = open((t) => t.setText("A"), inch).html();
    expect(tag(html, "text-height")).toContain('value="0,394"');
    expect(html).toMatch(/>Zoll<\/span>|>in<\/span>/);
    expect(tag(html, "text-height")).toContain("Höhe der Großbuchstaben (Einheit: ");
    expect(hint(html)).toMatch(/^Breite /);
  });

  it("names the field Schrifthöhe and shows the hint of what the height is (the capital letters) on the field", () => {
    const html = open((t) => t.setText("A")).html();
    expect(html).toContain(">Schrifthöhe<");
    expect(html).toContain('data-tip="Die Höhe der Großbuchstaben. Kleinbuchstaben und Zeichen mit Unterlänge richten sich danach."');
    i18n.setLanguage("en");
    const english = open((t) => t.setText("A")).html();
    expect(english).toContain(">Text height<");
    expect(english).toContain('data-tip="The height of the capital letters. Lower-case letters and descenders follow it."');
  });

  it("speaks English with the English texts and the point as the decimal separator", () => {
    i18n.setLanguage("en");
    const html = open((t) => t.setText("漢")).html();
    expect(html).toContain("Insert text into the sketch");
    expect(html).toContain(">Font weight<");
    expect(hint(html)).toBe("The font Geist has no glyph for “漢”. Remove it or choose another font.");
    expect(tag(open().html(), "text-height")).toContain('data-decimal="point"');
    expect(hint(open((t) => t.setText("Hi")).html())).toMatch(/^Width \d+\.\d+ mm\./);
  });
});

describe("the text field of the frame", () => {
  const field: TextFieldSpec = { type: "text", id: "name", label: "Name", value: "Hallo", onChange: () => undefined, ariaLabel: "Der Name", placeholder: "Name eingeben", primary: true, testId: "t-name" };
  const dialog = (fields: readonly FieldSpec[]): string =>
    renderToStaticMarkup(
      createElement(FeatureDialog, {
        id: "t",
        title: "Test",
        glyph: "toolText",
        ariaLabel: "Test",
        closeLabel: "Schließen",
        fields,
        message: { text: "Hinweis", problem: false },
        focusKey: "",
        canConfirm: true,
        confirming: false,
        onConfirm: () => undefined,
        onCancel: () => undefined,
      }),
    );

  it("draws one input as wide as its row with the value, the accessible name and the placeholder", () => {
    const html = dialog([field]);
    expect(html).toContain('type="text"');
    expect(html).toContain('value="Hallo"');
    expect(html).toContain('aria-label="Der Name"');
    expect(html).toContain('placeholder="Name eingeben"');
    expect(html).toContain('data-testid="t-name"');
    expect(html).toContain('data-kind="text"');
    expect(html).toContain("w-full");
    expect(html).toContain(">Name<");
    expect(html).not.toContain("aria-invalid");
  });

  it("shows a wrong text red with aria-invalid", () => {
    const html = dialog([{ ...field, invalid: true }]);
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("border-error");
  });

  it("is a keyboard field: at most one of the text and number fields of a dialog may be primary", () => {
    expect(isTextField(field)).toBe(true);
    expect(isTextField({ ...field, type: "text" })).toBe(true);
    expect(() => checkFields("t", [field, { ...field, id: "other" }])).toThrow(/more than one primary field/);
    expect(() =>
      checkFields("t", [field, { type: "length", id: "d", label: "Abstand", value: "10", onChange: () => undefined, unit: "mm", ariaLabel: "Abstand", primary: true }]),
    ).toThrow(/more than one primary field/);
    expect(() => checkFields("t", [field, { ...field, id: "other", primary: false }])).not.toThrow();
  });
});
