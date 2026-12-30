// The drawn import dialog: two columns like the export dialog, the unit row for a file that names a unit and the one with a choice for a file that names
// none, the extension note, the choice of the structure, the list of what the reading found and the error in place of the content.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import type { CadReadResult } from "../../../app/src/engine/generated/protocol.ts";
import type { ImportRead } from "../../../app/src/files/import-model.ts";
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import { planInsertProject, projectToInsert, type InsertFacts } from "../../../app/src/files/insert-project.ts";
import { makeState, type Translate } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { componentChoices } from "../../../app/src/screens/main/component-model.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { ImportView } = await load<{ ImportView: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/ImportDialog.tsx");

const { projectRemarks } = await load<{ projectRemarks: (t: Translate, facts: InsertFacts) => string[] }>("../../../app/src/screens/main/ImportProject.tsx");

beforeAll(() => i18n.setLanguage("de"));

const box = (x: number, y: number, z: number) => ({ min: { x: 0, y: 0, z: 0 }, max: { x, y, z } });
const text = (s: string) => new TextEncoder().encode(s);
const actions = { onOtherFile: () => undefined, onTarget: () => undefined, onUnit: () => undefined, onLayout: () => undefined };

const cad: CadReadResult = {
  type: "cadReadResult",
  replyTo: 1,
  checksum: "a".repeat(64),
  file: { offset: 0, byteLength: 4 },
  format: "step",
  schema: "AP214",
  unitFromFile: "INCH",
  bodies: [
    { name: "Gehäuse unten", color: "#c4c8cc", faces: 6, volume: 1, valid: true },
    { name: "Deckel", faces: 6, volume: 1, valid: false },
  ],
  assemblies: 1,
  skipped: 0,
  bbox: box(96, 64, 41),
  timeMs: 1,
};
const step: ImportRead = { kind: "step", facts: cad, shapeFile: new Uint8Array() };
const stl: ImportRead = { kind: "stl", facts: { checksum: "c".repeat(64), format: "stl", triangleCount: 218400, vertexCount: 1, bbox: box(84, 40, 22), closed: true } };

const base = { busy: false, failure: null, actions, into: { name: "Halterung", depth: 0 } };
const render = (props: Record<string, unknown>) => renderToStaticMarkup(createElement(ImportView, { ...base, ...props }));

describe("a STEP file in inches", () => {
  const html = render({
    source: { displayName: "Getriebegehaeuse.step", bytes: text("x".repeat(100)) },
    phase: { kind: "ready", file: "step", read: step },
    draft: { target: "insert", meshUnit: null, layout: "keep" },
  });

  it("has the file, the format found from the content and the two targets, the open document chosen", () => {
    expect(html).toContain("Getriebegehaeuse.step");
    expect(html).toContain("erkannt am Inhalt");
    expect(html).toContain('data-testid="import-target-insert"');
    expect(html).toMatch(/data-testid="import-target-insert"[^>]*>|aria-checked="true"[^>]*data-testid="import-target-insert"/);
    expect(html).toContain("In das aktuelle Dokument einfügen");
    expect(html).toContain("Als neues Dokument");
  });

  it("shows the unit of the file and the factor to millimetres, and the size in both units", () => {
    expect(html).toContain("Zoll");
    expect(html).toContain("mal 25,4");
    expect(html).toContain("96 × 64 × 41 mm");
    expect(html).toContain("in der Datei: 3,78 × 2,52 × 1,61 Zoll");
    expect(html).not.toContain('data-testid="import-unit-mm"');
  });

  it("lists the bodies with their colour dots, flags the faulty one and counts them", () => {
    expect(html).toContain("2 Körper");
    expect(html).toContain("Gehäuse unten");
    expect(html).toContain("Deckel");
    expect(html).toContain("#c4c8cc");
    expect(html).toContain("Die Prüfung findet Fehler in diesem Körper");
  });

  it("has no components to keep in a file without any: the single bodies are chosen, and it names where they go", () => {
    expect(html).toContain("Komponenten behalten");
    expect(html).toContain("Eine Komponente");
    expect(html).toContain("Einzelne Körper");
    expect(html).toContain("Alle Körper kommen einzeln in „Halterung“");
    expect(html.match(/disabled=""/g)).toHaveLength(1);
  });

  it("lists what the reading found as plain lines and says nothing was repaired", () => {
    expect(html).toContain("Beim Lesen gefunden");
    expect(html).toContain("Fehler in der Geometrie");
    expect(html).toContain("Nichts wurde repariert oder verändert");
  });
});

describe("a STEP file with components", () => {
  const facts: CadReadResult = { ...cad, components: [{ name: "Getriebe" }, { name: "Welle", parent: 0 }, { name: "Welle", parent: 0, repeated: true }], bodies: cad.bodies.map((b, i) => ({ ...b, component: i + 1 })) };
  const view = (draft: Record<string, unknown>, into = { name: "Halterung", depth: 0 }) =>
    render({ source: { displayName: "Getriebe.step", bytes: text("x") }, phase: { kind: "ready", file: "step", read: { kind: "step", facts, shapeFile: new Uint8Array() } }, draft: { target: "insert", meshUnit: null, layout: "keep", ...draft }, into });

  it("shows them nested with their bodies, says where they go and that a repeated part becomes several components", () => {
    const html = view({});
    expect([...html.matchAll(/data-testid="import-(component|body)" data-level="(\d)"/g)].map((m) => `${m[1]}${m[2]}`)).toEqual(["component0", "component1", "body2", "component1", "body2"]);
    expect(html).toContain("weitere Stelle");
    expect(html).toContain("Neue Komponenten: 3, mit den Namen und der Gliederung der Datei, in „Halterung“.");
    expect(html).toContain("weitere Stellen: 1");
    expect(html).not.toContain('disabled=""');
  });

  it("lists only the bodies for the other layouts, and says the structure is not taken over", () => {
    for (const layout of ["one", "flat"]) {
      const html = view({ layout });
      expect(html).not.toContain('data-testid="import-component"');
      expect(html).toContain("die Gliederung wird nicht übernommen");
    }
  });

  it("makes the top component of the file the new document itself", () => {
    expect(view({ target: "new" })).toContain("Die oberste Baugruppe der Datei wird das neue Dokument selbst. Komponenten darin: 2.");
  });

  it("has no room for a new component on the deepest level", () => {
    expect(view({ layout: "one" }, { name: "Tief", depth: 32 })).toContain("Alle Körper kommen einzeln in „Tief“");
  });
});

describe("an STL file", () => {
  const props = { source: { displayName: "Halterung.stl", bytes: text("x") }, phase: { kind: "ready", file: "stl", read: stl } };

  it("offers millimetres, centimetres, metres and inches, with the size the chosen one gives and the reason for the suggestion", () => {
    const html = render({ ...props, draft: { target: "insert", meshUnit: null, layout: "keep" } });
    for (const id of ["mm", "cm", "m", "in"]) expect(html).toContain(`data-testid="import-unit-${id}"`);
    expect(html).toContain("84 × 40 × 22 mm");
    expect(html).toContain("Angenommen: Millimeter");
    expect(html).toContain("Netzkörper");
    expect(html).toContain("218.400 Dreiecke");
  });

  it("says the chosen unit and warns when the size is unusual", () => {
    const html = render({ ...props, draft: { target: "insert", meshUnit: "m", layout: "keep" } });
    expect(html).toContain("Gewählt: Meter");
    expect(html).toContain(">Zoll<");
    expect(html).toContain("ungewöhnlich groß");
  });

  it("names the extension that does not fit the content and still shows the file as read", () => {
    const html = render({ source: { displayName: "Halterung.stl", bytes: text("x") }, phase: { kind: "ready", file: "3mf", read: step }, draft: { target: "insert", meshUnit: null, layout: "keep" } });
    expect(html).toContain("Die Endung „.stl“ passt nicht: Die Datei ist ein 3MF-Paket.");
  });
});

describe("a file that cannot be read", () => {
  it("shows the error with its code in place of the content, and no unit", () => {
    const html = render({
      source: { displayName: "Zeichnung_final.step", bytes: text("kaputt") },
      phase: { kind: "failed", file: null, problem: { code: "HC-FILE-009", name: "Zeichnung_final.step" } },
      draft: { target: "insert", meshUnit: null, layout: "keep" },
    });
    expect(html).toContain('data-testid="import-error"');
    expect(html).toContain("HC-FILE-009");
    expect(html).toContain("nicht erkannt");
    expect(html).toContain("Ohne lesbare Datei gibt es keine Einheit.");
    expect(html).not.toContain('data-testid="import-content"');
  });

  it("shows the file being read in place of everything else, in the same frame", () => {
    const html = render({ source: { displayName: "A.step", bytes: text("x") }, phase: { kind: "reading" }, draft: { target: "insert", meshUnit: null, layout: "keep" } });
    expect(html).toContain("Die Datei wird gelesen");
    expect(html).toContain('data-testid="import-right"');
  });
});

describe("a project", () => {
  const doc = createEmptyDocument({ rootName: "Haus", documentId: "doc" });
  const sample = KIND_SAMPLES.box();
  const file = projectToInsert({
    ...withCurrentFormat(sample),
    components: [{ ...sample.components[0]!, name: "Regal" }, { id: "h7", name: "Fach", bodies: [] }],
  });
  const view = (place = { name: "Regal", parent: "root" }, facts?: InsertFacts | null) => {
    const plan = planInsertProject(doc, file, { name: "Regal", parent: "root" });
    if (!plan.ok) throw new Error(plan.refusal.reason);
    return render({
      source: { displayName: "Regal.hcube", bytes: text("x") },
      phase: { kind: "project", project: { doc: file, files: [] } },
      draft: { target: "insert", meshUnit: null, layout: "keep" },
      insert: { doc, choices: componentChoices(doc, "graphit", "light"), place, onPlace: () => undefined, facts: facts === undefined ? plan.facts : facts },
    });
  };

  it("is inserted into the open document only: no new document, no unit and no structure to choose, but a name and a component", () => {
    const html = view();
    expect(html).toContain('data-testid="import-target-insert"');
    for (const id of ["import-target-new", "import-unit-mm", "import-layout-keep"]) expect(html).not.toContain(`data-testid="${id}"`);
    expect(html).toContain("nimm „Öffnen“ im Menü Datei");
    expect(html).toMatch(/<input[^>]*value="Regal"[^>]*data-testid="import-component-name"|<input[^>]*data-testid="import-component-name"[^>]*value="Regal"/);
    expect(html).toContain('data-testid="import-component-parent"');
  });

  it("lists the components and bodies of the file and says that the copy stands alone", () => {
    const html = view();
    expect(html.match(/data-testid="import-body"/g)).toHaveLength(file.components[0]!.bodies.length);
    expect(html).toContain("Fach");
    expect(html).toContain("eigenständige Kopie");
    expect(html).toContain("Alles aus der Datei kommt unverändert mit.");
  });

  it("says at the field why a name cannot be used, and draws no remarks while nothing can be inserted", () => {
    const html = view({ name: "  ", parent: "root" }, null);
    expect(html).toContain('aria-invalid="true"');
    expect(html).not.toContain('data-testid="import-report-line"');
  });

  it("names what is different here, the first parameters by name", () => {
    const renamed = Array.from({ length: 8 }, (_, i) => ({ from: `p${i}`, to: `p${i}_2` }));
    const lines = projectRemarks(makeState("de").t, { components: 1, bodies: 1, steps: 9, renamed, rolledBack: 2, analyses: 3, animations: 2, drawings: 0, setsLeftOut: true });
    expect(lines).toHaveLength(5);
    expect(lines[0]).toContain("p5 wird p5_2 und 2 weitere");
    expect(lines[0]).not.toContain("p6");
    expect(lines[1]).toContain("unterdrückt mit: 2");
    expect(lines[2]).toContain("3");
    expect(lines[3]).toBe("Animationen gehören zu ihrem Dokument und kommen nicht mit: 2.");
  });
});
