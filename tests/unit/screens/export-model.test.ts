// The model of the export dialog: the rows of bodies and components, the choice and its buttons, what is sent to export.run, the words of a failure;
// and the drawn dialog as static markup (no browser in the unit tests): the two columns, the formats, the options, the checked boxes, the sketch choice, the notice.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { ModelView } from "../../../app/src/model/editors.ts";
import {
  canExport,
  chooseAll,
  chooseNone,
  componentState,
  DEFAULT_EXPORT_FORMAT,
  exportRows,
  failureOf,
  failureText,
  fileNameOf,
  formatUsable,
  initialDraft,
  runParams,
  startFormat,
  toggleBody,
  toggleComponent,
  withoutMissing,
  withSketch,
} from "../../../app/src/screens/main/export-model.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { ExportView } = await load<{ ExportView: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/ExportDialog.tsx");

beforeAll(() => i18n.setLanguage("de"));

const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const en: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);

function document(): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Sensorgehäuse", documentId: "doc" });
  return {
    ...base,
    components: [
      { id: "root", name: "Sensorgehäuse", bodies: [{ id: "b1", name: "Deckel", createdBy: "f1", visible: true }, { id: "b2", name: "Boden", createdBy: "f2", visible: false }, { id: "b3", name: "Weg", createdBy: "f3", visible: true }] },
      { id: "c2", name: "Antrieb", bodies: [{ id: "b4", name: "Welle", createdBy: "f4", visible: true }] },
      { id: "c3", name: "Leer", bodies: [{ id: "b5", name: "Nie gebaut", createdBy: "f5", visible: true }] },
    ],
  };
}
const view = { bodies: ["b1", "b2", "b4"].map((id) => ({ id, preview: false })) } as unknown as ModelView;
const rows = exportRows(document(), view);
/** The bill of materials as the starting format: every body chosen, also the hidden one. */
const bom = { format: "bom-csv" } as const;
const sketches = [
  { id: "f6", name: "Grundriss" },
  { id: "f7", name: "Deckelkontur" },
];

describe("the rows", () => {
  it("are the components with the bodies the model has: a body the model lacks and a component left without one are not listed, a hidden body is, marked", () => {
    expect(rows).toEqual([
      { id: "root", name: "Sensorgehäuse", level: 0, bodies: [{ id: "b1", name: "Deckel", hidden: false }, { id: "b2", name: "Boden", hidden: true }], within: ["b1", "b2", "b4"] },
      { id: "c2", name: "Antrieb", level: 1, bodies: [{ id: "b4", name: "Welle", hidden: false }], within: ["b4"] },
    ]);
  });

  it("stand in the order of the tree, and a component without bodies of its own is listed for those below it", () => {
    const doc = document();
    doc.components.push({ id: "c4", name: "Innen", parent: "c3", bodies: doc.components[1]!.bodies.splice(0) });
    const nested = exportRows(doc, view);
    expect(nested.map((r) => [r.id, r.level, r.bodies.length, r.within])).toEqual([
      ["root", 0, 2, ["b1", "b2", "b4"]],
      ["c3", 1, 0, ["b4"]],
      ["c4", 2, 1, ["b4"]],
    ]);
    const draft = toggleComponent(initialDraft(nested, "de", bom), nested[1]!);
    expect([...draft.selected]).toEqual(["b1", "b2"]);
    expect(nested.map((r) => componentState(r, draft.selected))).toEqual(["mixed", "off", "off"]);
  });
});

describe("the choice", () => {
  it("starts with the first format (3MF), the shown bodies, normal mesh quality, the first sketch, and the separator and the numbers of the language", () => {
    expect(initialDraft(rows, "de")).toMatchObject({ format: "3mf", separator: "semicolon", bom: true, quality: "normal", sketch: null });
    expect([...initialDraft(rows, "de").selected]).toEqual(["b1", "b4"]);
    expect(initialDraft(rows, "de", {}, sketches).sketch).toBe("f6");
    expect(initialDraft(rows, "en").separator).toBe("comma");
  });

  it("starts the bill of materials with every body (a list states what is built), and a geometry format with all of them when every body is hidden", () => {
    expect([...initialDraft(rows, "de", bom).selected]).toEqual(["b1", "b2", "b4"]);
    const allHidden = rows.map((c) => ({ ...c, bodies: c.bodies.map((b) => ({ ...b, hidden: true })) }));
    expect([...initialDraft(allHidden, "de", { format: "stl" }).selected]).toEqual(["b1", "b2", "b4"]);
  });

  it("keeps the sketch while the model has it, otherwise takes the first one or none", () => {
    const draft = { ...initialDraft(rows, "de", { format: "dxf" }, sketches), sketch: "f7" };
    expect(withSketch(draft, sketches)).toBe(draft);
    expect(withSketch(draft, [sketches[0]!]).sketch).toBe("f6");
    expect(withSketch(draft, []).sketch).toBeNull();
  });

  it("takes a preselection of another dialog (format and bodies) and ignores what does not exist", () => {
    const draft = initialDraft(rows, "de", { format: "bom-csv", bodies: ["b4", "b9"] });
    expect([...draft.selected]).toEqual(["b4"]);
    expect(initialDraft(rows, "de", { format: "obj" }).format).toBe("obj");
    expect(initialDraft(rows, "de", { format: "dwg" as never }).format).toBe("3mf");
  });

  describe("the format of the last export", () => {
    it("starts the dialog with it, and with 3MF when nothing is remembered", () => {
      expect(initialDraft(rows, "de", {}, sketches, undefined).format).toBe("3mf");
      expect(initialDraft(rows, "de", {}, sketches, null).format).toBe("3mf");
      for (const format of ["3mf", "stl", "obj", "step", "iges", "dxf", "bom-csv"] as const) expect(initialDraft(rows, "de", {}, sketches, format).format).toBe(format);
    });

    it("takes the body choice of that format (the bill of materials every body, a geometry format the shown ones)", () => {
      expect([...initialDraft(rows, "de", {}, sketches, "bom-csv").selected]).toEqual(["b1", "b2", "b4"]);
      expect([...initialDraft(rows, "de", {}, sketches, "stl").selected]).toEqual(["b1", "b4"]);
    });

    it("falls back to 3MF for a text that is no format, however it looks", () => {
      for (const last of ["", "dwg", "3MF", "toString", "__proto__", "constructor", " stl", "stl\n"]) expect({ last, format: initialDraft(rows, "de", {}, sketches, last).format }).toEqual({ last, format: "3mf" });
    });

    it("falls back to 3MF when the document cannot write the format: DXF without a sketch, a body format without a body", () => {
      expect(initialDraft(rows, "de", {}, [], "dxf").format).toBe("3mf");
      expect(initialDraft([], "de", {}, sketches, "stl").format).toBe("3mf");
      expect(initialDraft([], "de", {}, sketches, "bom-csv").format).toBe("3mf");
      // Without bodies a sketch format still works, and the other way round.
      expect(initialDraft([], "de", {}, sketches, "dxf").format).toBe("dxf");
      expect(initialDraft(rows, "de", {}, [], "step").format).toBe("step");
    });

    it("never overrules the format an opening request names (the bill of materials asks for CSV)", () => {
      expect(initialDraft(rows, "de", { format: "bom-csv" }, sketches, "dxf").format).toBe("bom-csv");
      // A request with a format the program does not know is no request: the last format applies.
      expect(initialDraft(rows, "de", { format: "dwg" as never }, sketches, "obj").format).toBe("obj");
    });

    it("startFormat and formatUsable say the same on their own", () => {
      expect(startFormat({}, "iges", rows, sketches)).toBe("iges");
      expect(startFormat({}, "dxf", rows, [])).toBe(DEFAULT_EXPORT_FORMAT);
      expect(formatUsable("dxf", rows, sketches)).toBe(true);
      expect(formatUsable("dxf", rows, [])).toBe(false);
      expect(formatUsable("3mf", [], sketches)).toBe(false);
      expect(formatUsable("3mf", rows, [])).toBe(true);
    });
  });

  it("a body toggles; a component toggles all its bodies (all chosen: none, otherwise all) and shows the state of its bodies", () => {
    let draft = initialDraft(rows, "de", bom);
    const root = rows[0]!;
    expect(componentState(root, draft.selected)).toBe("on");
    draft = toggleBody(draft, "b1");
    expect(componentState(root, draft.selected)).toBe("mixed");
    draft = toggleComponent(draft, root);
    expect(componentState(root, draft.selected)).toBe("on");
    draft = toggleComponent(draft, root);
    expect(componentState(root, draft.selected)).toBe("off");
    // The top component stands for everything in it, the one below only for its own.
    expect(draft.selected.size).toBe(0);
    draft = toggleComponent(draft, rows[1]!);
    expect([...draft.selected]).toEqual(["b4"]);
    expect(componentState(root, draft.selected)).toBe("mixed");
    draft = toggleBody(draft, "b4");
    expect(draft.selected.size).toBe(0);
  });

  it("All and None, and nothing chosen cannot be exported", () => {
    const draft = chooseNone(initialDraft(rows, "de"));
    expect(canExport(draft, rows)).toBe(false);
    expect(canExport(toggleBody(draft, "b2"), rows)).toBe(true);
    expect([...chooseAll(draft, rows).selected]).toEqual(["b1", "b2", "b4"]);
    expect(canExport(initialDraft([], "de"), [])).toBe(false);
  });

  it("drops a body that went away while the dialog was open, and keeps the draft itself when nothing went", () => {
    const draft = initialDraft(rows, "de");
    expect(withoutMissing(draft, rows)).toBe(draft);
    const fewer = exportRows(document(), { bodies: [{ id: "b1", preview: false }] } as unknown as ModelView);
    expect([...withoutMissing(draft, fewer).selected]).toEqual(["b1"]);
  });
});

describe("what export.run gets", () => {
  it("the chosen bodies in the order of the rows, the file name, and the CSV options; a path never", () => {
    const draft = { ...toggleBody(initialDraft(rows, "en", bom), "b2"), bom: false };
    expect(runParams(draft, rows, "Teil-BOM.csv")).toEqual({ format: "bom-csv", bodies: ["b1", "b4"], fileName: "Teil-BOM.csv", separator: "comma", bom: false });
    expect(Object.keys(runParams(draft, rows, "x.csv"))).not.toContain("path");
  });

  it("the mesh quality for the mesh formats only, nothing of CSV for a geometry format, and for DXF the sketch instead of bodies", () => {
    const draft = { ...initialDraft(rows, "de", {}, sketches), quality: "fine" as const };
    expect(runParams({ ...draft, format: "stl" }, rows, "a.stl")).toEqual({ format: "stl", bodies: ["b1", "b4"], fileName: "a.stl", quality: "fine" });
    expect(runParams({ ...draft, format: "step" }, rows, "a.step")).toEqual({ format: "step", bodies: ["b1", "b4"], fileName: "a.step" });
    expect(runParams({ ...draft, format: "dxf" }, rows, "a.dxf")).toEqual({ format: "dxf", sketch: "f6", fileName: "a.dxf" });
    expect(canExport({ ...draft, format: "dxf" }, rows)).toBe(true);
    expect(canExport({ ...draft, format: "dxf", sketch: null }, rows)).toBe(false);
    // DXF does not need a body.
    expect(canExport({ ...chooseNone(draft), format: "dxf" }, rows)).toBe(true);
  });
});

describe("failures", () => {
  const written = { code: "HC-EXPORT-002", systemCode: "EACCES", systemText: "EACCES: permission denied, open 'D:\\Teile\\a.csv'", path: "D:\\Teile\\a.csv" };

  it("a refused write becomes its code, path and system text; any other answer of the command becomes HC-EXPORT-006", () => {
    expect(failureOf({ code: "refused", message: "m", details: { reason: "write_failed", exportError: written } })).toMatchObject({ code: "HC-EXPORT-002", path: "D:\\Teile\\a.csv", systemCode: "EACCES" });
    expect(failureOf({ code: "refused", message: "big", details: { reason: "too_large", size: 20_000_000, maxSize: 16_777_216 } })).toMatchObject({ code: "HC-EXPORT-006", cause: "tooLarge", size: 20_000_000 });
    expect(failureOf({ code: "internal", message: "boom" })).toMatchObject({ code: "HC-EXPORT-006", cause: "other", message: "boom" });
    // A made-up error object of the page is not taken for a write error.
    expect(failureOf({ code: "refused", message: "m", details: { reason: "write_failed", exportError: { code: "HC-FILE-001" } } })).toMatchObject({ code: "HC-EXPORT-006" });
  });

  it("the words name the file, say what it means and keep path and system text for the details; the same for German and English", () => {
    const failure = failureOf({ code: "refused", message: "m", details: { reason: "write_failed", exportError: written } });
    const text = failureText(de, "de", failure);
    expect(text).toMatchObject({ code: "HC-EXPORT-002", headline: "a.csv konnte nicht exportiert werden: Keine Schreibrechte" });
    expect(text.details.map((b) => b.text)).toEqual([expect.stringContaining("Du darfst an dieser Stelle nicht schreiben"), "Datei: D:\\Teile\\a.csv", `Systemmeldung: EACCES – ${written.systemText}`]);
    expect(failureText(en, "en", failure).headline).toBe("a.csv could not be exported: No permission to write");
    for (const code of ["HC-EXPORT-001", "HC-EXPORT-002", "HC-EXPORT-003", "HC-EXPORT-004", "HC-EXPORT-005", "HC-EXPORT-006"] as const) {
      const words = failureText(de, "de", { code, path: "C:\\a\\b.csv", systemText: "x" });
      expect(words.headline).not.toBe("");
      expect(words.details.length).toBeGreaterThan(0);
    }
  });

  it("an engine that built no file becomes HC-EXPORT-007 with its cause, the engine's code and raw text in the details", () => {
    const failure = failureOf({ code: "engine", message: "The engine built no file: m", details: { reason: "engine_failed", cause: "only_meshes", engineCode: "unsuitable_body", detail: "raw" } });
    expect(failure).toMatchObject({ code: "HC-EXPORT-007", cause: "only_meshes", engineCode: "unsuitable_body", detail: "raw" });
    const text = failureText(de, "de", failure);
    expect(text.headline).toBe("Die Datei konnte nicht erzeugt werden");
    expect(text.details.map((b) => b.text)).toEqual([expect.stringContaining("Netzkörper"), "Meldung: The engine built no file: m", "Rechenkern: unsuitable_body – raw"]);
    expect(failureOf({ code: "not_found", message: "x", details: { reason: "unknown_sketch", id: "f4" } })).toMatchObject({ code: "HC-EXPORT-007", cause: "sketch_failed" });
    expect(failureOf({ code: "engine", message: "x", details: { reason: "engine_failed", cause: "made-up" } })).toMatchObject({ code: "HC-EXPORT-007", cause: "other" });
    for (const cause of ["no_engine", "only_meshes", "model_changed", "sketch_failed", "other"] as const) {
      for (const t of [de, en]) expect(failureText(t, "de", { code: "HC-EXPORT-007", cause: cause === "other" ? undefined : cause }).details[0]?.text).toMatch(/\S{3}/);
    }
  });

  it("a failure before anything was written has no file name and says why", () => {
    const text = failureText(de, "de", failureOf({ code: "refused", message: "m", details: { reason: "too_large", size: 20 * 1024 * 1024, maxSize: 16 * 1024 * 1024 } }));
    expect(text.headline).toBe("Der Export konnte nicht vorbereitet werden");
    expect(text.details[0]?.text).toContain("20 MiB");
    expect(text.details[0]?.text).toContain("16 MiB");
  });

  it("the file name of a path in either style", () => {
    expect(fileNameOf("D:\\Teile\\a.csv")).toBe("a.csv");
    expect(fileNameOf("/home/a.csv")).toBe("a.csv");
    expect(fileNameOf("a.csv")).toBe("a.csv");
  });
});

describe("the drawn dialog", () => {
  const actions = Object.fromEntries(["onFormat", "onBody", "onComponent", "onAll", "onNone", "onSeparator", "onBom", "onQuality", "onSketch", "onRetry"].map((k) => [k, () => undefined]));
  const props = { rows, sketches, draft: initialDraft(rows, "de", bom, sketches), fileName: "Sensorgehäuse-Stueckliste.csv", busy: false, savedName: null, failure: null, actions };
  const render = (extra: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(ExportView, { ...props, ...extra }));

  it("has two columns: the formats with their extensions and descriptions, and the components with their bodies and counts", () => {
    const html = render();
    expect(html).toContain("Stückliste (CSV)");
    expect(html).toContain(".csv");
    expect(html).toContain("Tabelle mit Material und Masse");
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain("Körper und Komponenten");
    expect(html).toContain("Sensorgehäuse");
    expect(html).toContain("Deckel");
    expect(html).toContain("3 von 3");
    expect(html).toContain("1 von 1");
    expect(html).toContain("3 von 3 Körpern gewählt");
  });

  it("lists the formats in the order 3MF, STL, OBJ, STEP, IGES, DXF and the bill of materials last, each with its extension", () => {
    const html = render();
    const order = ["3mf", "stl", "obj", "step", "iges", "dxf", "bom-csv"].map((id) => html.indexOf(`data-testid="export-format-${id}"`));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const extension of [".3mf", ".stl", ".obj", ".step", ".igs", ".dxf", ".csv"]) expect(html).toContain(extension);
  });

  it("a mesh format offers the quality with the chosen one, its deviation and the unit; STEP and DXF say what the file holds", () => {
    const stl = render({ draft: { ...props.draft, format: "stl", quality: "fine" } });
    expect(stl).toContain("Optionen für STL");
    for (const word of ["Grob", "Normal", "Fein"]) expect(stl).toContain(word);
    expect(stl).toMatch(/data-testid="export-quality-fine"[^>]*aria-checked="true"|aria-checked="true"[^>]*data-testid="export-quality-fine"/);
    expect(stl).toContain("0,005 mm");
    expect(stl).toContain("Einheit: Millimeter");
    expect(stl).not.toContain("Trennzeichen");
    expect(render({ draft: { ...props.draft, format: "step" } })).toContain("Netzkörper haben keine exakten Flächen");
    expect(render({ draft: { ...props.draft, format: "step" } })).not.toContain("Netzqualität");
    expect(render({ draft: { ...props.draft, format: "dxf" } })).toContain("Layer CONSTRUCTION");
  });

  it("DXF shows the sketches instead of the bodies, the chosen one checked, and says when there is none", () => {
    const html = render({ draft: { ...props.draft, format: "dxf", sketch: "f7" } });
    expect(html).toContain("Grundriss");
    expect(html).toContain("Deckelkontur");
    expect(html).not.toContain("Körper und Komponenten");
    expect(html).toMatch(/aria-checked="true"[^>]*data-testid="export-sketch-f7"/);
    const none = render({ sketches: [], draft: { ...props.draft, format: "dxf", sketch: null } });
    expect(none).toContain("Es gibt noch keine gelöste Skizze");
  });

  it("marks a hidden body, offers the separators with the chosen one, the byte order mark and the suggested file name", () => {
    const html = render();
    expect(html).toContain("ausgeblendet");
    expect(html).toContain("Optionen für Stückliste (CSV)");
    for (const word of ["Semikolon ;", "Komma ,", "Tabulator"]) expect(html).toContain(word);
    expect(html).toMatch(/data-testid="export-separator-semicolon"[^>]*aria-checked="true"|aria-checked="true"[^>]*data-testid="export-separator-semicolon"/);
    expect(html).toContain("UTF-8 mit Kennung");
    expect(html).toContain("Sensorgehäuse-Stueckliste.csv");
  });

  it("shows the state of a component's box as mixed and the message when nothing is chosen", () => {
    const some = render({ draft: toggleBody(initialDraft(rows, "de", bom), "b1") });
    expect(some).toContain('aria-checked="mixed"');
    expect(some).toContain("2 von 3 Körpern gewählt");
    const none = render({ draft: chooseNone(initialDraft(rows, "de", bom)) });
    expect(none).toContain("Wähle mindestens einen Körper");
    expect(none).toContain('role="alert"');
  });

  it("says that it waits for the save dialog, reports the saved file, and shows a failure as a notice with its code and a retry button", () => {
    expect(render({ busy: true })).toContain("Der Speichern-Dialog des Systems ist offen");
    expect(render({ savedName: "a.csv" })).toContain("Gespeichert: a.csv");
    expect(render({ savedName: "a.step", savedSkipped: 2 })).toContain("Gespeichert: a.step. 2 Netzkörper ausgelassen");
    const failure = failureText(de, "de", failureOf({ code: "refused", message: "m", details: { reason: "write_failed", exportError: { code: "HC-EXPORT-004", systemCode: "EBUSY", systemText: "EBUSY", path: "D:\\a.csv" } } }));
    const html = render({ failure });
    expect(html).toContain("a.csv konnte nicht exportiert werden: Datei in Benutzung");
    expect(html).toContain("HC-EXPORT-004");
    expect(html).toContain("Erneut versuchen");
  });

  it("says that there are no bodies when the model has none", () => {
    expect(render({ rows: [], draft: initialDraft([], "de", bom) })).toContain("Es gibt noch keine Körper");
  });
});
