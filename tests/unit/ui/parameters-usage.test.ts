// The drawn side panel "Wird benutzt von" (screens/main/ParametersUsage.tsx), rendered to static markup: the name, the formula and the count, one button per use with
// the parameter name marked in its formula, the groups of indirect uses, the reverse chips of a value of the model, the words for a value nothing uses and for nothing
// chosen, and that the panel stands beside the table inside the dialog's view without taking the message line's reserved height. The clicks, the jump and the way back in
// a real window are in tests/e2e (parameters-usage.spec.ts).
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { buildUsageIndex } from "../../../app/src/document/expression-bindings.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { buildRows, stripMessage, visibleRows, type ParameterRow } from "../../../app/src/screens/main/parameters-model.ts";
import { usagePanel } from "../../../app/src/screens/main/parameters-usage-model.ts";
import { usageFixture } from "../document/usage-fixture.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { UsagePanel } = await load<{ UsagePanel: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/ParametersUsage.tsx");
const { ParametersView } = await load<{ ParametersView: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/ParametersDialog.tsx");

beforeAll(() => i18n.setLanguage("de"));
const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const noop = () => undefined;

const fixture = usageFixture();
const rows = buildRows(fixture.doc, { decimalComma: true, sketchOpen: false });
const index = buildUsageIndex(fixture.doc);
const panelOf = (pick: (r: ParameterRow) => boolean | null) => usagePanel({ doc: fixture.doc, index, row: rows.all.find((r) => pick(r)) ?? null, rows: rows.all, t: de, decimalComma: true });
const html = (panel: ReturnType<typeof panelOf>) => renderToStaticMarkup(createElement(UsagePanel, { panel, onGo: noop, onRow: noop }));
const byName = (name: string) => panelOf((r) => r.name === name);

describe("the panel of a used parameter", () => {
  const markup = html(byName("Breite"));
  it("names the row, its formula, the count with the breakdown and the indirect uses", () => {
    expect(markup).toContain('data-testid="param-usage-title">Wird benutzt von<');
    expect(markup).toContain('data-testid="param-usage-name">Breite<');
    expect(markup).toContain('data-testid="param-usage-formula">40 mm<');
    expect(markup).toMatch(/data-testid="param-usage-count">4 Verwendungen <span[^>]*>· 2 Maße, 2 Formeln · dazu 3 mittelbar<\/span>/);
    expect(markup).toContain('data-state="used"');
  });
  it("has one button per direct use and per indirect one, each saying where it leads", () => {
    const entries = Array.from(markup.matchAll(/<button[^>]*data-testid="param-usage-entry"[^>]*>/g), (m) => m[0]);
    expect(entries).toHaveLength(4 + 3);
    // Dimensions lead to a place (the dialog closes), the formula of another parameter to a row (the dialog stays).
    expect(entries.filter((e) => e.includes('data-go="place"'))).toHaveLength(5);
    expect(entries.filter((e) => e.includes('data-go="row"'))).toHaveLength(2);
    expect(markup).toContain("Maß d5 in Skizze1");
    expect(markup).toContain("Mittelbar, über „Innen“");
  });
  it("marks the name in the formula with the mark colour and nothing else", () => {
    const marks = Array.from(markup.matchAll(/<mark[^>]*data-testid="param-usage-mark"[^>]*>([^<]*)<\/mark>/g), (m) => m[1]);
    expect(marks.length).toBeGreaterThanOrEqual(4);
    expect(marks).toContain("Breite");
    expect(markup).toContain("text-usage-mark");
    expect(markup).not.toContain('text-primary">Breite');
  });
  it("has accessible names with title, formula, result and where a click leads", () => {
    expect(markup).toMatch(/aria-label="Maß d5 in Skizze1: Breite = 40 mm\. Zeigt das Maß d5 in Skizze1\./);
  });
});

describe("the other states", () => {
  it("a parameter nothing uses: the headline and the sentence, no entries, no count", () => {
    const markup = html(byName("Reserve"));
    expect(markup).toContain('data-state="unused"');
    expect(markup).toContain("Wird nirgends benutzt");
    expect(markup).toContain("lässt sich ohne Folgen löschen");
    expect(markup).not.toContain('data-testid="param-usage-entry"');
  });
  it("a value of the model: the reverse chips, each a button to a row", () => {
    const markup = html(panelOf((r) => r.kind === "model" && r.field?.kind === "dimension" && r.field.name === "d9"));
    expect(markup).toContain("Wert im Modell");
    expect(markup).toContain("Skizze1 › d9");
    expect(markup).toContain("Benutzt 2 Parameter");
    expect(Array.from(markup.matchAll(/data-testid="param-usage-ref"[^>]*data-row="([^"]+)"/g), (m) => m[1])).toHaveLength(2);
    expect(markup).toContain("Keine Formel nennt diesen Wert.");
  });
  it("nothing chosen: the hint", () => {
    const markup = html(panelOf(() => null));
    expect(markup).toContain('data-state="none"');
    expect(markup).toContain("Wähle eine Zeile.");
  });
});

describe("inside the view of the dialog", () => {
  const props = (usage: unknown) => ({
    rows,
    shown: visibleRows(rows, "all", "", de),
    filter: "all",
    query: "",
    selectedKey: null,
    drafts: {},
    problems: {},
    adding: null,
    addCheck: null,
    addKind: "length",
    message: stripMessage({ focusedProblem: null, notice: null, otherProblem: null, info: null, note: "Hinweis" }),
    copyText: "",
    decimalComma: true,
    sketchOpen: false,
    lengthUnit: "mm",
    auto: true,
    pending: {},
    previews: {},
    importOff: null,
    exportOff: null,
    actions: {},
    ...(usage ? { usage } : {}),
  });
  it("stands beside the table and the message line, and the message line keeps its reserved height", () => {
    const withPanel = renderToStaticMarkup(createElement(ParametersView, props({ panel: byName("Breite"), onGo: noop, onRow: noop })));
    const without = renderToStaticMarkup(createElement(ParametersView, props(null)));
    expect(withPanel).toContain('data-testid="param-usage"');
    expect(without).not.toContain('data-testid="param-usage"');
    // The panel's own height comes from the column beside it (absolute inner box), never from its content.
    expect(withPanel).toMatch(/data-testid="param-usage"[^>]*class="[^"]*relative[^"]*w-\[288px\]/);
    expect(withPanel).toMatch(/class="[^"]*h-\[84px\][^"]*"[^>]*data-testid="param-message"|data-testid="param-message"[^>]*class="[^"]*h-\[84px\]/);
    // The table is the same with and without the panel.
    expect(withPanel.match(/data-testid="param-row-/g)?.length).toBe(without.match(/data-testid="param-row-/g)?.length);
  });
  it("a row that flashes carries the mark and one of the two identical animations", () => {
    const key = rows.all[0]!.key;
    const flashed = renderToStaticMarkup(createElement(ParametersView, { ...props(null), flash: { key, n: 1 } }));
    expect(flashed).toContain("data-flash");
    expect(flashed).toContain("hc-row-flash-b");
    expect(renderToStaticMarkup(createElement(ParametersView, { ...props(null), flash: { key, n: 2 } }))).toContain("hc-row-flash-a");
  });
});
