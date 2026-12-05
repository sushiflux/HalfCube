// The pattern dialog as the owner chose it (decision E122, mockup "Start und Ende getrennt"): the rows of the progression table, which rows each
// layout has, and that what belongs to another layout takes no room. Static markup of the real panel over a made-up state.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { PatternPanel } from "../../../app/src/steps/pattern/PatternPanel.tsx";
import type { PatternCommand, PatternState } from "../../../app/src/steps/pattern/pattern-command.ts";
import { formOf, typed } from "../../../app/src/steps/pattern/pattern-form.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";

const doc = faceJoinDocument();
const ctx = { settings: doc.settings, decimalComma: true };
const mm = (value: number) => ({ value, unit: "mm" as const });
const values = { count1: { value: 6 }, count2: { value: 2 }, spacing1: mm(26), spacing2: mm(40), sizeStart: { value: 100 }, sizeEnd: { value: 40 }, spacingEnd: null, radiusStart: null, radiusEnd: null };
const base: PatternState = {
  phase: "dialog",
  mode: "create",
  featureId: null,
  name: null,
  source: "bodies",
  objects: ["b1"],
  layout: "rectangular",
  direction1: { kind: "originAxis", axis: "x" },
  direction2: null,
  axis: null,
  path: [],
  orientation: "identical",
  distribution: "spacing",
  form: formOf(values, ctx),
  skipped: [],
  operation: "newBody",
  targets: [],
  errors: [],
  touched: false,
  sourceRadius: null,
  ghostId: null,
  ghostBodies: [],
  invalid: null,
  pending: false,
  confirming: false,
  failure: null,
};
const circular: PatternState = { ...base, layout: "circular", axis: { kind: "originAxis", axis: "z" }, form: formOf({ ...values, spacing1: { value: 36, unit: "deg" }, sizeEnd: { value: 45 } }, ctx) };

const command = new Proxy({}, { get: () => () => undefined }) as unknown as PatternCommand;
const html = (state: PatternState) => renderToStaticMarkup(createElement(PatternPanel, { command, state, doc, objectTexts: ["Körper 1"] }));
/** The test ids of the number fields in the order of the page. */
const fieldIds = (markup: string) => [...markup.matchAll(/data-testid="(pattern-(?:count|spacing|size|radius)[A-Za-z0-9]*)"/g)].map((m) => m[1]);

describe("the progression table of the pattern dialog", () => {
  beforeAll(() => i18n.setLanguage("de"));

  it("has the heading, the captions Start | Ende and a row per quantity in rows, and the first distance is the start of the distance row", () => {
    const out = html(base);
    expect(out).toContain("Verlauf · Richtung 1");
    expect(out).toContain(">Start<");
    expect(out).toContain(">Ende<");
    // Four numbers of the progression, all drawn: size start and end, distance start (the first distance) and end.
    expect(fieldIds(out)).toEqual(["pattern-count1", "pattern-sizeStart", "pattern-sizeEnd", "pattern-spacing1", "pattern-spacingEnd"]);
    expect(out).not.toContain("pattern-radiusStart");
    expect(out).not.toContain(`class="invisible"`);
  });

  it("has the radius row around an axis, with the empty start saying it is the original's distance, and the angle beside the count", () => {
    const out = html(circular);
    expect(out).toContain(">Verlauf<");
    expect(fieldIds(out)).toEqual(["pattern-count1", "pattern-spacing1", "pattern-sizeStart", "pattern-sizeEnd", "pattern-radiusStart", "pattern-radiusEnd"]);
    expect(out).toContain('placeholder="Original"');
    expect(out).toContain('placeholder="wie Start"');
    expect(out).not.toContain("pattern-spacingEnd");
  });

  it("has no table along a path, and a total in rows leaves the distance row to the count's row", () => {
    const path = html({ ...base, layout: "path" });
    expect(path).not.toContain("Verlauf");
    expect(fieldIds(path)).toEqual(["pattern-count1", "pattern-spacing1"]);
    const total = html({ ...base, distribution: "extent" });
    expect(fieldIds(total)).toEqual(["pattern-count1", "pattern-spacing1", "pattern-sizeStart", "pattern-sizeEnd"]);
    expect(total).not.toContain("pattern-spacingEnd");
  });

  it("shows the second row of copies (count and distance in one row) only with a second direction", () => {
    expect(fieldIds(html(base))).not.toContain("pattern-count2");
    const two = html({ ...base, direction2: { kind: "originAxis", axis: "y" } });
    expect(fieldIds(two)).toContain("pattern-count2");
    expect(fieldIds(two)).toContain("pattern-spacing2");
  });

  it("has no row of origin axes: they are clicked in the view like every other axis", () => {
    expect(html(circular)).not.toContain("pattern-origin-");
    expect(html(circular)).not.toContain(">Ursprungsachse<");
  });

  it("takes no room for what belongs to another layout, to the second row or to a result without bodies to work on", () => {
    for (const state of [base, circular, { ...base, layout: "path" as const }]) {
      const out = html(state);
      expect(out).not.toContain(`class="invisible"`);
      expect(out).not.toContain("pattern-target");
    }
    expect(html({ ...base, operation: "join" })).toMatch(/pattern-target-|pattern-no-target/);
  });

  it("puts the name of the four-way result over its bar, and keeps the message once, under the last row of the table in use", () => {
    const out = html(base);
    expect(out.match(/data-testid="pattern-hint"/g)).toHaveLength(1);
    expect(out.indexOf('data-testid="pattern-spacingEnd"')).toBeLessThan(out.indexOf('data-testid="pattern-hint"'));
    expect(out.indexOf('data-testid="pattern-hint"')).toBeLessThan(out.indexOf("pattern-new-body"));
    const circ = html(circular);
    expect(circ.indexOf('data-testid="pattern-radiusEnd"')).toBeLessThan(circ.indexOf('data-testid="pattern-hint"'));
  });

  it("turns only the wrong cell of a pair red and says which one in the message", () => {
    const form = typed(base.form, "sizeEnd", "0");
    const out = html({ ...base, form, touched: true, errors: [{ key: "sizeEnd", small: 0 }] });
    expect(out.match(/aria-invalid="true"/g)).toHaveLength(1);
    expect(out).toContain('aria-describedby="pattern-hint"');
    expect(out).toContain("Größe Ende muss mindestens");
  });

  it("fills the radius at the start with the distance the engine measured, until the user types into it", () => {
    const shown = html({ ...circular, sourceRadius: 52.5 });
    expect(shown).toContain('data-testid="pattern-radiusStart"');
    expect(shown).toContain('data-prefilled="true"');
    expect(shown).toContain('value="52,5"');
    // The text of the form is empty, so the filling is no value of the step; the placeholder is still there for when it is emptied.
    expect(shown).toContain('placeholder="Original"');
    // Typed: the typed text, no filling.
    const typedOut = html({ ...circular, sourceRadius: 52.5, form: typed(circular.form, "radiusStart", "40") });
    expect(typedOut).toContain('value="40"');
    expect(typedOut).not.toContain("data-prefilled");
    expect(typedOut).not.toContain('value="52,5"');
    // Emptied by the user: empty, not filled again.
    const emptied = html({ ...circular, sourceRadius: 52.5, form: typed(circular.form, "radiusStart", "") });
    expect(emptied).not.toContain("data-prefilled");
    expect(emptied).not.toContain('value="52,5"');
  });

  it("shows no filling when the engine has not said, or in another layout", () => {
    expect(html(circular)).not.toContain("data-prefilled");
    expect(html({ ...base, sourceRadius: 52 })).not.toContain("data-prefilled");
  });
});

describe("the pair header around an axis", () => {
  beforeAll(() => i18n.setLanguage("de"));
  /** The two captions of the row over the count and the angle, or undefined while it is not drawn. */
  const header = (markup: string): string[] | undefined => {
    const at = markup.indexOf('data-testid="columns-countColumns"');
    if (at < 0) return undefined;
    return [...markup.slice(at, markup.indexOf("</div></div>", at)).matchAll(/<span>([^<]*)<\/span>/g)].map((m) => m[1]!).filter((text) => text !== "");
  };

  it("says Anzahl | Winkel over the count and the angle, and Anzahl | Gesamtwinkel when the angle is spread over a total", () => {
    expect(header(html(circular))).toEqual(["Anzahl", "Winkel"]);
    expect(header(html({ ...circular, distribution: "extent" }))).toEqual(["Anzahl", "Gesamtwinkel"]);
    i18n.setLanguage("en");
    expect(header(html(circular))).toEqual(["Count", "Angle"]);
    expect(header(html({ ...circular, distribution: "extent" }))).toEqual(["Count", "Total angle"]);
    i18n.setLanguage("de");
  });

  const two = { direction2: { kind: "originAxis" as const, axis: "y" as const } };
  it("gives the second cell of every count row a caption, in every layout and kind of distance, and takes no room where there is no such cell", () => {
    // Rectangular, between two places: the count has its row alone, the distance is in the table.
    expect(html(base)).not.toContain("columns-countColumns");
    expect(html(base)).not.toContain("columns-count2Columns");
    // Rectangular, a total: Anzahl | Gesamtlänge; with a second direction the one header serves both rows.
    expect(header(html({ ...base, distribution: "extent" }))).toEqual(["Anzahl", "Gesamtlänge"]);
    expect(html({ ...base, ...two, distribution: "extent" })).not.toContain("columns-count2Columns");
    // Along a path: Anzahl | Abstand, or Anzahl | Gesamtlänge.
    expect(header(html({ ...base, layout: "path" }))).toEqual(["Anzahl", "Abstand"]);
    expect(header(html({ ...base, layout: "path", distribution: "extent" }))).toEqual(["Anzahl", "Gesamtlänge"]);
    // Rows spaced from place to place with a second direction: the second row's count has no row above it, so it has its own captions.
    const rows = html({ ...base, ...two });
    expect(rows).not.toContain("columns-countColumns");
    expect(rows.indexOf("columns-count2Columns")).toBeLessThan(rows.indexOf("pattern-count2"));
    expect(rows.indexOf("columns-count2Columns")).toBeGreaterThan(rows.indexOf("pattern-count1"));
    // Around an axis: as before.
    expect(header(html(circular))).toEqual(["Anzahl", "Winkel"]);
    for (const state of [base, { ...base, ...two }, { ...base, layout: "path" as const }, circular, { ...base, distribution: "extent" as const }]) expect(html(state)).not.toContain(`class="invisible"`);
    // Every count row with a distance cell has a header above it (itself or the one of the row before).
    for (const state of [{ ...base, distribution: "extent" as const }, { ...base, layout: "path" as const }, circular, { ...base, ...two }, { ...base, ...two, distribution: "extent" as const }]) {
      const out = html(state);
      expect(out.includes("columns-countColumns") || out.includes("columns-count2Columns")).toBe(true);
    }
  });
});

describe("the row of the places left out", () => {
  beforeAll(() => i18n.setLanguage("de"));
  /** The markup of the row of the places left out: from its wrapper to the end of its control. */
  const row = (markup: string): string => {
    const at = markup.indexOf('data-testid="pattern-skipped"');
    return at < 0 ? "" : markup.slice(markup.lastIndexOf('<div class="mb-2.5 grid min-h-7', at), markup.indexOf('<div class="mb-2.5">', at));
  };
  const both = [{ index1: 2 }, { index1: 4 }];

  it("is in the dialog from the start, saying None and without the button, so the first place left out moves nothing", () => {
    const none = row(html(base));
    expect(none).toContain("pattern-skipped");
    expect(none).toContain("Keine");
    expect(none).not.toContain("pattern-skipped-clear");
    // Left out: the same row (the same markup around it, the same height) with the count and the button.
    const some = row(html({ ...base, skipped: both }));
    expect(some).toContain("2 ausgelassen");
    expect(some).toContain("Alle wieder kopieren");
    expect(some).toContain("pattern-skipped-clear");
    expect(some.match(/min-h-7/g)).toHaveLength(none.match(/min-h-7/g)?.length ?? -1);
    expect(html({ ...base, skipped: both })).not.toContain(`class="invisible"`);
  });

  it("counts them in both languages, and the copies of the message follow the places left out", () => {
    expect(html({ ...base, skipped: [{ index1: 3 }] })).toContain("1 ausgelassen");
    expect(html({ ...base, skipped: [{ index1: 3 }] })).toContain("4 Kopien");
    expect(html({ ...base, skipped: [{ index1: 1 }, { index1: 2 }, { index1: 3 }, { index1: 4 }] })).toContain("1 Kopie<");
    i18n.setLanguage("en");
    expect(html({ ...base, skipped: both })).toContain("2 left out");
    expect(html({ ...base, skipped: both })).toContain("Copy all again");
    expect(html({ ...base, skipped: [{ index1: 1 }, { index1: 2 }, { index1: 3 }, { index1: 4 }] })).toContain("1 copy<");
    expect(row(html(base))).toContain("None");
    i18n.setLanguage("de");
  });
});
