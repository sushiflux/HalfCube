// The dialog "Physisches Material" drawn once with the real frame and the real fields: a smoke test that the fields the dialog hands the frame are all of a
// kind the frame knows, that the texts exist, and what stands in the rows for a few states. The data behind it is tested in dialog-model.test.ts.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import type { EntityRef } from "../../../app/src/viewport/types.ts";

const state: { doc: HalfCubeDocument; view: ModelView } = { doc: createEmptyDocument({ rootName: "Teil" }), view: { bodies: [] } as unknown as ModelView };
vi.mock("../../../app/src/screens/main/hooks.ts", () => ({ useDocument: () => state.doc, useModelView: () => state.view }));

const { MaterialDialog } = await import("../../../app/src/screens/main/MaterialDialog.tsx");

afterAll(() => i18n.setLanguage("de"));

function documentWith(material?: string): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Teil", documentId: "doc-render" });
  return {
    ...base,
    components: [{ id: "root", name: "Teil", bodies: [{ id: "b1", name: "Halter", createdBy: "f1", visible: true, ...(material ? { material } : {}) }] }],
    ...(material ? { materials: [{ id: material, name: "Stahl", density: 7.85, source: "custom" as const }] } : {}),
  };
}
const viewWith = (volume: number): ModelView => ({ bodies: [{ id: "b1", preview: false, volume }] }) as unknown as ModelView;

const render = (selection: readonly EntityRef[]): string =>
  renderToStaticMarkup(createElement(MaterialDialog, { model: {} as never, selection, tree: null, onClearSelection: () => undefined, onClose: () => undefined, beforeRun: () => undefined, afterFailedRun: () => undefined }));

describe("the dialog", () => {
  it("asks for a selection while nothing is chosen, with OK locked", () => {
    state.doc = documentWith();
    state.view = viewWith(1000);
    i18n.setLanguage("de");
    const html = render([]);
    expect(html).toContain("Physisches Material");
    expect(html).toContain("Nichts gewählt");
    expect(html).toContain("Wähle Körper oder Komponenten in der Ansicht oder im Baum.");
    expect(html).toMatch(/data-testid="material-ok"[^>]*disabled|disabled[^>]*data-testid="material-ok"/);
  });

  it("shows the chosen body, its material, the density and the mass of a solid body", () => {
    state.doc = documentWith("x1");
    state.view = viewWith(10000);
    i18n.setLanguage("de");
    const html = render([{ kind: "body", bodyId: "b1" }]);
    expect(html).toContain("Halter");
    expect(html).toContain("Stahl · 7,85 g/cm³");
    expect(html).toContain("7,85 g/cm³");
    expect(html).toContain("78,5 g");
    expect(html).toContain("Masse eines vollen Körpers. Ein gedrucktes Teil mit Füllung wiegt weniger.");
    expect(html).not.toMatch(/data-testid="material-ok"[^>]*disabled/);
  });

  it("writes a dash for the mass of a body without a built volume, and says so", () => {
    state.doc = documentWith("x1");
    state.view = { bodies: [] } as unknown as ModelView;
    i18n.setLanguage("en");
    const html = render([{ kind: "body", bodyId: "b1" }]);
    expect(html).toContain('data-testid="material-mass"');
    expect(html).toContain("There is no mass for this choice");
  });

  it("starts in the library when the document has no material, and lists the library in the interface language", () => {
    state.doc = documentWith();
    state.view = viewWith(1000);
    i18n.setLanguage("en");
    const html = render([{ kind: "body", bodyId: "b1" }]);
    expect(html).toContain('data-testid="material-list-library"');
    expect(html).toContain("Choose a material");
  });
});
