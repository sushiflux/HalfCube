// The parameter window stays mounted while it is closed. It must not build its tables from the document then: every change of a large
// document would pay for a window nobody sees (screens/main/ParametersDialog.tsx).
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { addParameter } from "../../../app/src/document/parameters.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type * as Bindings from "../../../app/src/document/expression-bindings.ts";
import type * as Model from "../../../app/src/screens/main/parameters-model.ts";
import { buildRows } from "../../../app/src/screens/main/parameters-model.ts";
import { buildUsageIndex } from "../../../app/src/document/expression-bindings.ts";

vi.mock("../../../app/src/screens/main/parameters-model.ts", async (original) => {
  const real = await original<typeof Model>();
  return { ...real, buildRows: vi.fn<typeof Model.buildRows>(real.buildRows) };
});
vi.mock("../../../app/src/document/expression-bindings.ts", async (original) => {
  const real = await original<typeof Bindings>();
  return { ...real, buildUsageIndex: vi.fn<typeof Bindings.buildUsageIndex>(real.buildUsageIndex) };
});
// The question windows are drawn into the page's body, which there is none of here.
vi.mock("../../../app/src/ui/Modal.tsx", () => ({ Modal: () => null }));

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { ParametersDialog } = await load<{ ParametersDialog: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/ParametersDialog.tsx");

beforeAll(() => i18n.setLanguage("de"));
beforeEach(() => vi.clearAllMocks());

function render(open: boolean): string {
  const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc" }));
  addParameter(store, "Breite", "40");
  return renderToStaticMarkup(createElement(ParametersDialog, { open, onClose: () => undefined, model: {}, doc: store.getSnapshot(), sketchOpen: false, viewport: null, aside: false, fit: false }));
}

describe("the parameter window", () => {
  it("builds nothing from the document while it is closed", () => {
    expect(render(false)).not.toContain("parameters-dialog");
    expect(buildRows).not.toHaveBeenCalled();
    expect(buildUsageIndex).not.toHaveBeenCalled();
  });

  it("builds its table when it is open", () => {
    expect(render(true)).toContain("Breite");
    expect(buildRows).toHaveBeenCalled();
    expect(buildUsageIndex).toHaveBeenCalled();
  });
});
