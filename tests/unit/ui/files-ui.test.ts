// What the file functions put on the screen, rendered to static markup (there is no browser in the unit tests): the Datei menu
// button, the document tab with the room of its dot, the rows of the settings node in the tree, the select field, and a quiet
// notice. The keys and the flows behind them are tested as pure functions in tests/unit/files and tests/unit/screens.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { fileNotices } from "../../../app/src/files/notices.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";

// The components are loaded through variable paths: the node project of the tests has no JSX setting, Vitest compiles the files itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { FileMenu } = await load<{ FileMenu: ComponentType<{ availability: { available: boolean; canSave: boolean }; onRun: (k: string) => void }> }>("../../../app/src/files/FileMenu.tsx");
const { TitleBar } = await load<{ TitleBar: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/TitleBar.tsx");
const { createSearchStore } = await load<{ createSearchStore: () => unknown }>("../../../app/src/screens/main/search/search-store.ts");
const { BrowserTree } = await load<{ BrowserTree: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/BrowserTree.tsx");
const { UnitSelect } = await load<{ UnitSelect: ComponentType<{ value: string; onChange: (u: string) => void; disabledReason?: string }> }>("../../../app/src/screens/main/UnitSelect.tsx");
const { FileDialogs } = await load<{ FileDialogs: ComponentType }>("../../../app/src/files/FileDialogs.tsx");

// These tests assert German texts. The first-start language comes from the machine (navigator.languages), so it is set
// explicitly here, before anything renders: the file passes on a German and on an English machine alike.
i18n.setLanguage("de");

const noop = () => undefined;

describe("the Datei menu button", () => {
  const html = renderToStaticMarkup(createElement(FileMenu, { availability: { available: true, canSave: true }, onRun: noop }));

  it("is a menu button that is closed: the word Datei, a popup menu, no list yet", () => {
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain(">Datei<");
    expect(html).not.toContain('role="menu"');
  });
});

describe("the document tab", () => {
  const props = { arrived: true, canUndo: false, canRedo: false, onUndo: noop, onRedo: noop, onSettings: noop, search: createSearchStore() };
  const render = (extra: Record<string, unknown>) => renderToStaticMarkup(createElement(TitleBar, { ...props, ...extra }));

  it("shows the name with the extension muted; a new document is Unbenannt", () => {
    const saved = render({ documentName: "Halter.hcube", unsaved: false });
    expect(saved).toMatch(/data-testid="document-name"[^>]*>Halter<span class="font-medium text-muted">\.hcube<\/span>/);
    expect(render({ documentName: "Unbenannt", unsaved: false })).toMatch(/data-testid="document-name"[^>]*>Unbenannt<\/span>/);
  });

  it("keeps the room of the dot while it is hidden: the same element, only invisible and hidden from assistive technology", () => {
    const clean = render({ documentName: "Halter.hcube", unsaved: false });
    const dirty = render({ documentName: "Halter.hcube", unsaved: true });
    const dot = (html: string) => /<span [^>]*data-testid="unsaved-dot"[^>]*>/.exec(html)![0];
    expect(dot(clean)).toContain("invisible");
    expect(dot(clean)).toContain('aria-hidden="true"');
    expect(dot(dirty)).not.toContain("invisible");
    expect(dot(dirty)).toContain('role="img"');
    expect(dot(dirty)).toContain('aria-label="Ungespeicherte Änderungen"');
    // Same classes apart from the visibility: the tab has the same width in both states.
    expect(dot(clean).replace(" invisible", "").replace(' aria-hidden="true"', "")).toBe(dot(dirty).replace(' role="img"', "").replace(' aria-label="Ungespeicherte Änderungen"', ""));
    expect(clean).toContain('data-unsaved="false"');
    expect(dirty).toContain('data-unsaved="true"');
  });

  it("has the Datei menu next to the wordmark, before the tab; without a file service it has none", () => {
    const withMenu = render({ documentName: "Unbenannt", unsaved: false, fileMenu: { availability: { available: true, canSave: true }, onRun: noop } });
    expect(withMenu.indexOf('data-testid="file-menu"')).toBeGreaterThan(withMenu.indexOf("data-wordmark"));
    expect(withMenu.indexOf('data-testid="file-menu"')).toBeLessThan(withMenu.indexOf('data-testid="document-tab"'));
    expect(render({ documentName: "Unbenannt", unsaved: false })).not.toContain("file-menu");
  });
});

describe("the browser tree with the document settings", () => {
  const rows = [{ id: "component:root", kind: "component", label: "Körper1", depth: 0, hasChildren: false, expanded: false }];
  const render = (node: Record<string, unknown> | undefined) =>
    renderToStaticMarkup(
      createElement(BrowserTree, { rows, selectedId: null, pickingPlane: false, editingFeatureId: null, onToggle: noop, onSelect: noop, onPickPlane: noop, onOpenSketch: noop, onOpenBody: noop, onHoverPlane: noop, documentSettings: node }),
    );
  const node = (expanded: boolean, unit = "mm", massUnit = "g") => ({ unit, massUnit, expanded, onToggle: noop, onChangeUnit: noop, onChangeMassUnit: noop, projection: "first", onChangeProjection: noop });

  it("open: the node Dokumenteinstellungen, the row Einheiten with the select field, a line, then the component", () => {
    const html = render(node(true, "in"));
    expect(html.indexOf("Dokumenteinstellungen")).toBeLessThan(html.indexOf("Einheiten"));
    expect(html.indexOf("Einheiten")).toBeLessThan(html.indexOf("Körper1"));
    expect(html).toContain('data-testid="tree-row-settings"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('data-testid="units-select"');
    expect(html).toContain('aria-label="Einheit des Dokuments: Zoll"');
    expect(html).not.toContain('data-testid="units-chip"');
    // The mass unit has its own row with its select field right below the length unit.
    expect(html.indexOf("Einheiten")).toBeLessThan(html.indexOf("Masseneinheit"));
    expect(html.indexOf("Masseneinheit")).toBeLessThan(html.indexOf("Körper1"));
    expect(html).toContain('data-testid="mass-unit-select"');
    expect(html).not.toContain('data-testid="mass-unit-chip"');
  });

  it("closed: the unit stands at the node as a small chip, the row Einheiten is gone", () => {
    const html = render(node(false, "cm"));
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('data-testid="units-chip"');
    expect(html).toContain('aria-label="Einheit Zentimeter"');
    expect(html).not.toContain('data-testid="units-select"');
    // The collapsed node also shows the mass unit as a small badge; its row is gone.
    expect(html).toContain('data-testid="mass-unit-chip"');
    expect(html).not.toContain('data-testid="mass-unit-select"');
  });

  it("without the node the tree starts with the component", () => {
    const html = render(undefined);
    expect(html).not.toContain("Dokumenteinstellungen");
    expect(html).toContain("Körper1");
  });
});

describe("the unit select field", () => {
  it("is a listbox button showing the short unit, closed", () => {
    const html = renderToStaticMarkup(createElement(UnitSelect, { value: "ft", onChange: noop }));
    expect(html).toContain('aria-haspopup="listbox"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Fuß");
    expect(html).not.toContain('role="listbox"');
  });

  it("while a command runs it is disabled with the reason as its description", () => {
    const html = renderToStaticMarkup(createElement(UnitSelect, { value: "mm", onChange: noop, disabledReason: "Erst die Extrusion mit OK bestätigen oder abbrechen." }));
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain("Erst die Extrusion mit OK bestätigen oder abbrechen.");
    expect(html).toContain('aria-describedby=');
  });
});

describe("a quiet notice", () => {
  it("is laid over the work area, calm (a status, not an alert), with the code, a close button and the copy button", () => {
    fileNotices.show({ key: "t", code: "HC-FILE-030", headline: "Sperrdatei konnte nicht angelegt werden", details: [{ kind: "text", text: "Andere werden nicht gewarnt." }] });
    const html = renderToStaticMarkup(createElement(FileDialogs));
    fileNotices.clear("t");
    expect(html).toContain('data-testid="file-notices"');
    expect(html).toContain("fixed");
    expect(html).toContain('role="status"');
    expect(html).not.toContain('role="alert"');
    expect(html).toContain("HC-FILE-030");
    expect(html).toContain("Sperrdatei konnte nicht angelegt werden");
    expect(html).toContain('data-testid="file-notice-close"');
    expect(html).toContain("Kopieren");
  });

  it("nothing is drawn while there is nothing to say", () => {
    expect(renderToStaticMarkup(createElement(FileDialogs))).toBe("");
  });
});
