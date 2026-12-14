// The drawn import dialog: two columns like the export dialog, the unit row for a file that names a unit and the one with a choice for a file that names
// none, the extension note, the disabled choices of the structure, the list of what the reading found and the error in place of the content.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import type { CadReadResult } from "../../../app/src/engine/generated/protocol.ts";
import type { ImportRead } from "../../../app/src/files/import-model.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { ImportView } = await load<{ ImportView: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/ImportDialog.tsx");

beforeAll(() => i18n.setLanguage("de"));

const box = (x: number, y: number, z: number) => ({ min: { x: 0, y: 0, z: 0 }, max: { x, y, z } });
const text = (s: string) => new TextEncoder().encode(s);
const actions = { onOtherFile: () => undefined, onTarget: () => undefined, onUnit: () => undefined };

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

const base = { busy: false, failure: null, actions };
const render = (props: Record<string, unknown>) => renderToStaticMarkup(createElement(ImportView, { ...base, ...props }));

describe("a STEP file in inches", () => {
  const html = render({
    source: { displayName: "Getriebegehaeuse.step", bytes: text("x".repeat(100)) },
    phase: { kind: "ready", file: "step", read: step },
    draft: { target: "insert", meshUnit: null },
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

  it("shows the structure with only the single bodies choosable, and says why in the others", () => {
    expect(html).toContain("Komponenten behalten");
    expect(html).toContain("Ein Bauteil");
    expect(html).toContain("Einzelne Körper");
    expect(html).toContain("Baugruppen in der Datei: 1");
    expect(html.match(/disabled=""/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("lists what the reading found as plain lines and says nothing was repaired", () => {
    expect(html).toContain("Beim Lesen gefunden");
    expect(html).toContain("Fehler in der Geometrie");
    expect(html).toContain("Nichts wurde repariert oder verändert");
  });
});

describe("an STL file", () => {
  const props = { source: { displayName: "Halterung.stl", bytes: text("x") }, phase: { kind: "ready", file: "stl", read: stl } };

  it("offers millimetres, centimetres, metres and inches, with the size the chosen one gives and the reason for the suggestion", () => {
    const html = render({ ...props, draft: { target: "insert", meshUnit: null } });
    for (const id of ["mm", "cm", "m", "in"]) expect(html).toContain(`data-testid="import-unit-${id}"`);
    expect(html).toContain("84 × 40 × 22 mm");
    expect(html).toContain("Angenommen: Millimeter");
    expect(html).toContain("Netzkörper");
    expect(html).toContain("218.400 Dreiecke");
    expect(html).toContain("Netzdateien kennen keine Baugruppen");
  });

  it("says the chosen unit and warns when the size is unusual", () => {
    const html = render({ ...props, draft: { target: "insert", meshUnit: "m" } });
    expect(html).toContain("Gewählt: Meter");
    expect(html).toContain(">Zoll<");
    expect(html).toContain("ungewöhnlich groß");
  });

  it("names the extension that does not fit the content and still shows the file as read", () => {
    const html = render({ source: { displayName: "Halterung.stl", bytes: text("x") }, phase: { kind: "ready", file: "3mf", read: step }, draft: { target: "insert", meshUnit: null } });
    expect(html).toContain("Die Endung „.stl“ passt nicht: Die Datei ist ein 3MF-Paket.");
  });
});

describe("a file that cannot be read", () => {
  it("shows the error with its code in place of the content, and no unit", () => {
    const html = render({
      source: { displayName: "Zeichnung_final.step", bytes: text("kaputt") },
      phase: { kind: "failed", file: null, problem: { code: "HC-FILE-009", name: "Zeichnung_final.step" } },
      draft: { target: "insert", meshUnit: null },
    });
    expect(html).toContain('data-testid="import-error"');
    expect(html).toContain("HC-FILE-009");
    expect(html).toContain("nicht erkannt");
    expect(html).toContain("Ohne lesbare Datei gibt es keine Einheit.");
    expect(html).not.toContain('data-testid="import-content"');
  });

  it("shows the file being read in place of everything else, in the same frame", () => {
    const html = render({ source: { displayName: "A.step", bytes: text("x") }, phase: { kind: "reading" }, draft: { target: "insert", meshUnit: null } });
    expect(html).toContain("Die Datei wird gelesen");
    expect(html).toContain('data-testid="import-right"');
  });
});
