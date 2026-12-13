// The drawn part of the parameter dialog, rendered to static markup (no browser in the unit tests): the one flat table with its seven columns and the
// filter bar with counts, the views and the search text, the row that is chosen, the actions Add, Copy and Delete with their reasons, a field that is
// marked wrong with aria-invalid, the one message line whose room is the same with and without a message, the model values that are locked while a
// sketch is open, the row that makes a new parameter, the texts for an empty table. The keyboard (Enter, Esc, blur) and "nothing moves" in a real
// window are in tests/e2e (sketch-modify-parameters.spec.ts).
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { addParameter, setParameterComment, setParameterFavorite } from "../../../app/src/document/parameters.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Dimension, ExtrudeFeature, HalfCubeDocument, SketchFeature } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { buildRows, checkNew, stripMessage, visibleRows, type ParameterFilter, type ParameterRows } from "../../../app/src/screens/main/parameters-model.ts";

// The components are loaded through variable paths: the node project of the tests has no JSX setting, Vitest compiles the files itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { ParametersView } = await load<{ ParametersView: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/ParametersDialog.tsx");

beforeAll(() => i18n.setLanguage("de"));

const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const mm = (value: number, expression?: string) => ({ value, unit: "mm" as const, ...(expression !== undefined ? { expression } : {}) });

function document(): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Teil", documentId: "doc" });
  const dim: Dimension = { id: "d1", kind: "distance", refs: ["l1"], value: mm(40), driving: true, number: 5, label: { x: 0, y: 0 } };
  const sketch: SketchFeature = {
    id: "f1",
    type: "sketch",
    name: "Skizze1",
    component: "root",
    visible: true,
    plane: { kind: "originPlane", plane: "xy" },
    sketch: { points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 40, y: 0 }], lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }], circles: [], constraints: [dim] },
  };
  const extrude: ExtrudeFeature = { id: "f2", type: "extrude", name: "Extrusion1", component: "root", profile: { sketch: "f1", region: "l1" }, extent: "oneSide", distance: mm(20, "d5 / 2"), operation: "newBody", body: "b1" };
  const store = new DocumentStore({ ...base, nextId: 20, nextParameter: 7, components: [{ id: "root", name: "Teil", bodies: [{ id: "b1", name: "Körper1", createdBy: "f2", visible: true }] }], timeline: [sketch, extrude] });
  addParameter(store, "Breite", "40");
  const h = addParameter(store, "Höhe", "2 * Breite");
  if (h.ok) {
    setParameterFavorite(store, h.parameter.id, true);
    setParameterComment(store, h.parameter.id, "Innenhöhe");
  }
  return store.getSnapshot();
}

const noop = () => undefined;
const actions = {
  onDraft: noop,
  onCommit: noop,
  onRevert: noop,
  onFocus: noop,
  onBlur: noop,
  onFavorite: noop,
  onSelect: noop,
  onFilter: noop,
  onQuery: noop,
  onResetFilter: noop,
  onCopy: noop,
  onDelete: noop,
  onStartNew: noop,
  onNew: noop,
  onCreateNew: noop,
  onCancelNew: noop,
  onFocusNew: noop,
  onAuto: noop,
  onImport: noop,
  onExport: noop,
};
const note = stripMessage({ focusedProblem: null, notice: null, otherProblem: null, info: null, note: "Hinweis" });

function view(over: Record<string, unknown> = {}, rows: ParameterRows = buildRows(document(), { decimalComma: true, sketchOpen: false })): string {
  const filter = (over.filter as ParameterFilter | undefined) ?? "all";
  const query = (over.query as string | undefined) ?? "";
  const props = {
    rows,
    shown: visibleRows(rows, filter, query, de),
    filter,
    query,
    selectedKey: null,
    drafts: {},
    problems: {},
    adding: null,
    addCheck: null,
    addKind: "length",
    message: note,
    copyText: "",
    decimalComma: true,
    sketchOpen: false,
    lengthUnit: "mm",
    auto: true,
    pending: {},
    previews: {},
    importOff: null,
    exportOff: null,
    actions,
    ...over,
  };
  return renderToStaticMarkup(createElement(ParametersView, props));
}
const heightClass = (html: string) => /data-testid="param-message"[^>]*class="[^"]*(h-\[84px\])/.exec(html)?.[1] ?? /class="[^"]*(h-\[84px\])[^"]*"[^>]*data-testid="param-message"/.exec(html)?.[1];
const tag = (html: string, id: string) => new RegExp(`<(?:input|button|tr)[^>]*data-testid="${id}"[^>]*>`).exec(html)?.[0] ?? "";
/** The testids of the rows in the order of the table. */
const rowIds = (html: string) => Array.from(html.matchAll(/data-testid="(param-row-[^"]+)"/g), (m) => m[1]!);

describe("the table", () => {
  it("is one flat table: the seven columns in the owner's order, no group rows", () => {
    const html = view();
    const heads = Array.from(html.matchAll(/data-testid="param-col-([a-z]+)"/g), (m) => m[1]);
    expect(heads).toEqual(["favorite", "name", "unit", "expression", "value", "comment", "source"]);
    for (const word of ["Name", "Einheit", "Ausdruck", "Wert", "Kommentar", "Quelle", "Favorit"]) expect(html).toContain(word);
    expect(html).not.toContain("param-group-");
    expect(html).not.toContain("Modellparameter");
  });

  it("lists the user parameters in document order (the favourite among them), then the model values, each row with its source", () => {
    const rows = buildRows(document(), { decimalComma: true, sketchOpen: false });
    const html = view();
    expect(rowIds(html)).toEqual(rows.all.map((r) => `param-row-${r.id}`));
    expect(html.match(/<td[^>]*>Benutzer<\/td>/g)).toHaveLength(2);
    expect(html).toContain("Skizze1");
    expect(html).toContain("Extrusion1");
    // A model value is named by what it is called inside its step; the step stands in the source column.
    expect(html).toContain(">d5<");
    expect(html).toContain(">Abstand<");
  });

  it("has the filter bar Alle | Favoriten | Benutzer | Modell with the counts, the chosen view marked, and a wide search field", () => {
    const html = view({ filter: "favorite" });
    const radios = Array.from(html.matchAll(/<button[^>]*role="radio"[^>]*aria-checked="(true|false)"[^>]*data-testid="param-filter-([a-z]+)"[^>]*>(.*?)<\/button>/g));
    expect(radios.map((m) => [m[2], m[1]])).toEqual([["all", "false"], ["favorite", "true"], ["user", "false"], ["model", "false"]]);
    expect(radios.map((m) => m[3]!.replace(/<[^>]*>/g, " ").trim())).toEqual(["Alle 4", "Favoriten 1", "Benutzer 2", "Modell 2"]);
    expect(html).toContain('data-testid="param-search"');
    expect(html).toContain('placeholder="Parameter filtern"');
  });

  it("shows only the rows of the chosen view, narrowed by the search text", () => {
    const rows = buildRows(document(), { decimalComma: true, sketchOpen: false });
    const ids = (f: ParameterFilter, q = "") => rowIds(view({ filter: f, query: q }, rows));
    expect(ids("favorite")).toEqual([`param-row-${rows.favorite[0]!.id}`]);
    expect(ids("user")).toHaveLength(2);
    expect(ids("model")).toHaveLength(2);
    expect(ids("all", "breite")).toHaveLength(2);
    expect(ids("model", "breite")).toEqual([]);
  });

  it("gives every field of a user row its accessible name, the value with the decimal comma, and a favourite star that is a toggle", () => {
    const rows = buildRows(document(), { decimalComma: true, sketchOpen: false });
    const [fav, plain] = [rows.favorite[0]!.id, rows.user[0]!.id];
    const html = view({}, rows);
    expect(html).toContain('aria-label="Name von Breite"');
    expect(html).toContain('aria-label="Ausdruck von Breite"');
    expect(html).toContain('aria-label="Kommentar zu Breite"');
    expect(tag(html, `param-favorite-${fav}`)).toContain('aria-label="Höhe als Favorit"');
    expect(tag(html, `param-favorite-${fav}`)).toContain('aria-pressed="true"');
    expect(tag(html, `param-favorite-${plain}`)).toContain('aria-pressed="false"');
    expect(html).toMatch(new RegExp(`data-testid="param-value-${plain}"[^>]*>40<`));
    // The row has no delete button of its own any more: "Löschen" works on the chosen row.
    expect(html).not.toContain("param-delete-q");
  });

  it("says what is missing when the table is empty, by view, and offers the way back to the full list", () => {
    const empty = { favorite: [], user: [], model: [], all: [] };
    const none = view({}, empty);
    expect(none).toContain('data-testid="param-empty"');
    expect(none).toContain("Noch keine Benutzerparameter");
    expect(none).not.toContain("param-empty-reset");
    expect(view({ filter: "model" }, empty)).toContain("Noch keine Maße oder Formeln");
    expect(view({ filter: "model" }, empty)).toContain("param-empty-reset");
    expect(view({ filter: "favorite" }, empty)).toContain("Noch keine Favoriten");
    const found = view({ filter: "user", query: "Zylinder" });
    expect(found).toContain("Kein Parameter passt zu „Zylinder“ in der Ansicht „Benutzer“.");
    expect(found).toContain("Filter zurücksetzen");
    expect(found).not.toContain("param-row-");
    expect(view()).not.toContain('data-testid="param-empty"');
  });
});

describe("the chosen row and the actions", () => {
  const rows = () => buildRows(document(), { decimalComma: true, sketchOpen: false });
  const off = (html: string, id: string) => tag(html, id).includes('aria-disabled="true"');

  it("marks the chosen row, and Copy and Delete name it", () => {
    const r = rows();
    const user = r.all[0]!;
    const html = view({ selectedKey: user.key }, r);
    expect(tag(html, `param-row-${user.id}`)).toContain('data-selected="true"');
    expect(tag(html, `param-row-${r.all[1]!.id}`)).not.toContain("data-selected");
    expect(off(html, "param-copy")).toBe(false);
    expect(off(html, "param-delete")).toBe(false);
    expect(tag(html, "param-copy")).toContain('aria-label="Parameter Breite kopieren"');
    expect(tag(html, "param-delete")).toContain('aria-label="Parameter Breite löschen"');
  });

  it("keeps Copy and Delete off, with the reason, while no row or only a model value is chosen", () => {
    const r = rows();
    for (const html of [view({}, r), view({ selectedKey: r.model[0]!.key }, r)]) {
      expect(off(html, "param-copy")).toBe(true);
      expect(off(html, "param-delete")).toBe(true);
      expect(tag(html, "param-copy")).toContain('aria-label="Zum Kopieren zuerst einen Benutzerparameter wählen"');
      expect(tag(html, "param-delete")).toContain('aria-label="Zum Löschen zuerst einen Benutzerparameter wählen"');
    }
    // A chosen row that the view or the search hides is no chosen row.
    const hidden = view({ selectedKey: r.all[0]!.key, filter: "model" }, r);
    expect(off(hidden, "param-delete")).toBe(true);
  });

  it("has Add, Copy and Delete in one toolbar, and Add waits while a new parameter is made", () => {
    const html = view();
    expect(html).toMatch(/role="toolbar"[^>]*aria-label="Aktionen"/);
    expect(tag(html, "param-add")).toContain('aria-label="Parameter hinzufügen"');
    expect(off(html, "param-add")).toBe(false);
    const adding = { name: "", expression: "", kind: null };
    expect(off(view({ adding, addCheck: checkNew(document(), "", "", "length") }), "param-add")).toBe(true);
  });
});

describe("a field that is wrong", () => {
  it("is marked with aria-invalid and the destructive border, and only that field", () => {
    const rows = buildRows(document(), { decimalComma: true, sketchOpen: false });
    const bad = rows.favorite[0]!;
    const key = `${bad.key}|expression`;
    const html = view({ drafts: { [key]: "2 * Wandstaerke" }, problems: { [key]: { kind: "gone" } } }, rows);
    const field = (id: string) => new RegExp(`<input[^>]*data-testid="${id}"[^>]*>`).exec(html)![0];
    expect(field(`param-expression-${bad.id}`)).toContain('aria-invalid="true"');
    expect(field(`param-expression-${bad.id}`)).toContain('value="2 * Wandstaerke"');
    expect(field(`param-expression-${bad.id}`)).toContain("border-destructive");
    expect(field(`param-name-${bad.id}`)).toContain('aria-invalid="false"');
    expect(field(`param-comment-${bad.id}`)).toContain('aria-invalid="false"');
    expect(field(`param-name-${bad.id}`)).not.toContain("border-destructive");
  });

  it("shows a warning sign inside the wrong field, and in no other", () => {
    const rows = buildRows(document(), { decimalComma: true, sketchOpen: false });
    const key = `${rows.favorite[0]!.key}|name`;
    const bad = view({ drafts: { [key]: "1x" }, problems: { [key]: { kind: "gone" } } }, rows);
    const calm = view({}, rows);
    // The warning sign is the circle with the exclamation mark of IconAlert, next to the field.
    const signs = (html: string) => html.match(/text-destructive/g)?.length ?? 0;
    expect(signs(bad)).toBeGreaterThan(signs(calm));
  });
});

describe("the message line", () => {
  it("is there with the same room whether it holds the note, a quiet line or an error, and an error is an alert with the full text and a copy button", () => {
    const note = view();
    const info = view({ message: { kind: "info", text: "= 80 mm" } });
    const long = "Die Formel ".repeat(40);
    const error = view({ message: { kind: "error", head: "Ausdruck nicht lesbar", text: long }, copyText: `Ausdruck nicht lesbar\n${long}` });
    for (const html of [note, info, error]) expect(heightClass(html)).toBe("h-[84px]");
    expect(note).toContain('role="status"');
    expect(error).toContain('role="alert"');
    expect(error).toContain("Ausdruck nicht lesbar");
    expect(error).toContain(long);
    // The copy button of the message exists only with an error (the word also stands in the tooltip of the table action, so the occurrences are counted).
    const copies = (html: string) => html.match(/Kopieren/g)?.length ?? 0;
    expect(copies(error)).toBeGreaterThan(copies(note));
    expect(info).toContain("= 80 mm");
  });

  it("keeps the height of the table fixed whatever the view shows, so a filter never changes the size of the dialog", () => {
    const fixed = (html: string) => /<div class="[^"]*h-\[clamp\(168px,calc\(66vh-210px\),392px\)\][^"]*"/.test(html);
    expect(fixed(view())).toBe(true);
    expect(fixed(view({ filter: "favorite" }))).toBe(true);
    expect(fixed(view({ query: "Zylinder" }))).toBe(true);
  });
});

describe("the model values", () => {
  it("can be edited, and are read-only while a sketch is open,", () => {
    const rows = buildRows(document(), { decimalComma: true, sketchOpen: false });
    const open = buildRows(document(), { decimalComma: true, sketchOpen: true });
    const slot = rows.model[0]!.key;
    const input = (html: string) => new RegExp(`<input[^>]*data-testid="param-expression-${slot.replace(/[:/]/g, ".")}"[^>]*>`).exec(html)![0];
    expect(input(view({}, rows))).not.toContain('readOnly=""');
    const locked = input(view({ sketchOpen: true }, open));
    expect(locked).toContain('readOnly=""');
    expect(locked).toContain('aria-readonly="true"');
    // The reason is in our own tooltip on the locked field.
    expect(view({ sketchOpen: true }, open)).toContain('data-tip="Die Skizze ist offen: Ändere das Maß in der Skizze."');
  });
});

describe("the new parameter", () => {
  it("is a row with name, the length or angle choice, expression and a create button that waits until both fields are fine", () => {
    const doc = document();
    const adding = { name: "Breite", expression: "3", kind: null };
    const bad = view({ adding, addCheck: checkNew(doc, adding.name, adding.expression, "length") });
    expect(bad).toContain('data-testid="param-new-name"');
    expect(bad).toMatch(/<input[^>]*data-testid="param-new-name"[^>]*aria-invalid="true"|<input[^>]*aria-invalid="true"[^>]*data-testid="param-new-name"/);
    expect(bad).toMatch(/<button[^>]*disabled=""[^>]*data-testid="param-create"|<button[^>]*data-testid="param-create"[^>]*disabled=""/);
    const ok = { name: "Tiefe", expression: "3", kind: null };
    const good = view({ adding: ok, addCheck: checkNew(doc, ok.name, ok.expression, "length") });
    expect(good).not.toMatch(/<button[^>]*disabled=""[^>]*data-testid="param-create"|<button[^>]*data-testid="param-create"[^>]*disabled=""/);
    expect(good).toContain('data-testid="param-new-length"');
    expect(good).toContain('data-testid="param-new-angle"');
    expect(good).toContain('data-testid="param-cancel-new"');
    expect(view()).not.toContain('data-testid="param-new"');
  });

  it("stands after the last user parameter and before the model values, and is no reason for the empty text", () => {
    const rows = buildRows(document(), { decimalComma: true, sketchOpen: false });
    const adding = { name: "", expression: "", kind: null };
    const html = view({ adding, addCheck: checkNew(document(), "", "", "length") }, rows);
    const order = Array.from(html.matchAll(/data-testid="(param-row-[^"]+|param-new)"/g), (m) => m[1]);
    expect(order).toEqual([...rows.all.slice(0, 2).map((r) => `param-row-${r.id}`), "param-new", ...rows.model.map((r) => `param-row-${r.id}`)]);
    const alone = view({ adding, addCheck: checkNew(document(), "", "", "length"), filter: "user", query: "Zylinder" }, rows);
    expect(alone).toContain('data-testid="param-new"');
  });
});

describe("the CSV buttons and the automatic calculation", () => {
  it("has the import and export buttons after the three actions, then the checkbox \"Automatische Berechnung\", checked by default", () => {
    const html = view();
    const order = Array.from(html.matchAll(/data-testid="(param-add|param-copy|param-delete|param-import|param-export|param-auto)"/g), (m) => m[1]);
    expect(order).toEqual(["param-add", "param-copy", "param-delete", "param-import", "param-export", "param-auto"]);
    expect(tag(html, "param-import")).toContain('aria-label="Parameter importieren (CSV)"');
    expect(tag(html, "param-export")).toContain('aria-label="Parameter exportieren (CSV)"');
    expect(html).toContain("Automatische Berechnung");
    expect(html).toMatch(/<input[^>]*data-testid="param-auto"[^>]*checked=""/);
  });

  it("does not check the box when the calculation is off", () => {
    expect(view({ auto: false })).not.toMatch(/<input[^>]*data-testid="param-auto"[^>]*checked=""/);
  });

  it("says why a button cannot act in its label and marks it aria-disabled", () => {
    const html = view({ importOff: "Zum Importieren zuerst berechnen.", exportOff: "Noch kein Benutzerparameter." });
    expect(tag(html, "param-import")).toContain('aria-label="Zum Importieren zuerst berechnen."');
    expect(tag(html, "param-import")).toContain('aria-disabled="true"');
    expect(tag(html, "param-export")).toContain('aria-disabled="true"');
  });

  it("shows a queued expression in its field, framed, and the value as the old one struck out and the one the queue gives", () => {
    const rows = buildRows(document(), { decimalComma: true, sketchOpen: false });
    const user = rows.all.find((r) => r.kind === "user")!;
    const html = view({ auto: false, pending: { [user.key]: "55 mm" }, previews: { [user.key]: { from: user.value, to: "55" } } }, rows);
    const input = tag(html, `param-expression-${user.id}`);
    expect(input).toContain('value="55 mm"');
    expect(input).toContain('data-queued="true"');
    expect(html).toMatch(new RegExp(`data-testid="param-preview-${user.id}"[^>]*><s[^>]*>${user.value}</s>`));
    expect(html).toContain("<b");
    expect(html).toContain("Vorgemerkt, noch nicht berechnet");
  });
});
