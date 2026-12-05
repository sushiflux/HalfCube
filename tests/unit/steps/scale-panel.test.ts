// The scale dialog as the frame draws it: the rows of each mode (one factor row, or one per axis, and what belongs to the other mode takes no room),
// the pick fields with their words, the messages in both languages, and that a failed step says what it is about. Static markup of the real panel
// over a made-up state (a frame that gets an invalid field set throws, so rendering also checks the field list).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { ScaleCommand, ScaleState } from "../../../app/src/steps/scale/command.ts";
import { ScalePanel } from "../../../app/src/steps/scale/Dialog.tsx";
import { defaultForm } from "../../../app/src/steps/scale/form.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";

const doc = KIND_SAMPLES.box();
const base: ScaleState = {
  phase: "dialog",
  mode: "create",
  featureId: "f11",
  name: "Skalieren1",
  bodies: ["b1"],
  point: { kind: "originPoint" },
  scaleMode: "uniform",
  form: defaultForm({ decimalComma: true }),
  errors: [],
  touched: false,
  invalid: null,
  pending: false,
  confirming: false,
  failure: null,
};
const axes: ScaleState = { ...base, scaleMode: "axes" };

const command = new Proxy({}, { get: () => () => undefined }) as unknown as ScaleCommand;
const html = (state: ScaleState) => renderToStaticMarkup(createElement(ScalePanel, { command, state, doc }));
/** The message line as the user sees it (the reserved copies of every other message are invisible and not part of it). */
const hintOf = (markup: string): string => /data-testid="scale-hint"[^>]*>([^<]*)</.exec(markup)?.[1] ?? "";
/** The test ids of the factor fields in the order of the page. */
const fieldIds = (markup: string) => [...markup.matchAll(/data-testid="(scale-factor(?:-[xyz])?)"/g)].map((m) => m[1]);

describe("the scale dialog", () => {
  beforeAll(() => i18n.setLanguage("de"));
  afterAll(() => i18n.setLanguage("de"));

  it("draws one factor row for the uniform mode and one per axis for the per-axis mode, and no room for the other", () => {
    expect(fieldIds(html(base))).toEqual(["scale-factor"]);
    expect(fieldIds(html(axes))).toEqual(["scale-factor-x", "scale-factor-y", "scale-factor-z"]);
  });

  it("names the chosen bodies and the reference point by their names, never by an id", () => {
    const out = html(base);
    expect(out).toContain("Körper");
    expect(out).toContain("Bezugspunkt");
    expect(out).toContain("Ursprung");
    expect(out).not.toContain(">b1<");
    const withCorner = html({ ...base, point: { kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:end:p3" } } });
    expect(withCorner).toContain("Ecke");
  });

  it("says what is missing quietly while nothing is chosen, and the hint of the mode otherwise", () => {
    const empty = html({ ...base, bodies: [], invalid: { kind: "noBody" } });
    expect(empty).toContain("Kein Körper gewählt");
    // The missing choice is said by the pick field, not scolded in the message line.
    expect(hintOf(empty)).toContain("Über 1 vergrößert die Körper");
    expect(hintOf(html(base))).toContain("Über 1 vergrößert die Körper");
    expect(hintOf(html(axes))).toContain("Jede Achse hat ihren eigenen Faktor");
  });

  it("says a factor that does not read once it was used, in the words of the field", () => {
    const tooSmall = html({ ...base, touched: true, errors: [{ key: "factor", kind: "tooSmall" }] });
    expect(hintOf(tooSmall)).toBe("Faktor muss mindestens 0,000001 betragen.");
    const zero = html({ ...axes, touched: true, errors: [{ key: "y", kind: "parse", parse: { ok: false, error: "zero", text: "0" } }] });
    expect(hintOf(zero)).toBe("Faktor Y muss größer als 0 sein.");
    // Before the field was used it stays calm.
    expect(hintOf(html({ ...base, touched: false, errors: [{ key: "factor", kind: "tooSmall" }] }))).toBe("Über 1 vergrößert die Körper, unter 1 verkleinert sie. Der Bezugspunkt bleibt an seinem Platz.");
  });

  it("says the failure of a preview with its code, and a lost reference point at its field", () => {
    const failed = html({ ...base, failure: { kind: "preview", problem: { code: "extent_exceeded", message: "The geometry (b1) reaches 3e9 mm.", refs: ["b1"], values: { extent: 3000000000, allowed: 500000 } } } });
    expect(failed).toContain("Vorschau nicht möglich");
    expect(failed).toContain("HC-SCALE-EXTENT_EXCEEDED");
    const lost = html({ ...base, point: { kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:end:p9" } }, failure: { kind: "preview", problem: { code: "reference_lost", message: "gone", refs: ["b1"] } } });
    expect(lost).toContain("Bezugspunkt");
    expect(lost).toContain("Neu wählen");
  });

  it("renders in English too", () => {
    i18n.setLanguage("en");
    try {
      const out = html(axes);
      expect(out).toContain("Reference point");
      expect(out).toContain("Factor X");
      expect(hintOf(html({ ...base, touched: true, errors: [{ key: "factor", kind: "tooSmall" }] }))).toBe("Factor must be at least 0.000001.");
    } finally {
      i18n.setLanguage("de");
    }
  });
});
