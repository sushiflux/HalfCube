// The official preview and editor interface of the model (model/preview-host.ts): HalfCubeModel.editorHost() and the helpers the kinds call, which
// also accept a model that only has the public `sync` of the implementation (the way the kinds read it before the host existed).
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeModel } from "../../../app/src/model/editors.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { ModelSync } from "../../../app/src/model/model-sync.ts";
import { editorHostOf, tryEditorHost, type ModelPreviewHost } from "../../../app/src/model/preview-host.ts";
import { setup } from "../commands/helpers.ts";

const store = () => new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc-host" }));
const preview: ModelPreviewHost = { setPreview: () => Promise.resolve({ kind: "superseded" }), clearPreview: () => Promise.resolve({ kind: "superseded" }) };

describe("the editor host of the model", () => {
  it("is the store and the ModelSync of the model of the window, the same object every time", () => {
    const { model, store: documents } = setup();
    const host = model.editorHost();
    expect(host.store).toBe(documents);
    expect(host.sync).toBe(model.sync);
    expect(host.sync).toBeInstanceOf(ModelSync);
    expect(model.editorHost()).toBe(host);
  });

  it("is what tryEditorHost and editorHostOf give for it", () => {
    const { model } = setup();
    expect(tryEditorHost(model)).toBe(model.editorHost());
    expect(editorHostOf(model, "a test step")).toBe(model.editorHost());
  });

  it("a ModelSync can be used where a ModelPreviewHost is wanted (its preview calls are the interface)", () => {
    const { model } = setup();
    const asHost: ModelPreviewHost = model.sync;
    expect("setPreview" in asHost && "clearPreview" in asHost).toBe(true);
  });
});

describe("a model that has no editorHost yet", () => {
  it("is read by its public sync, the old way, so a kind not yet switched over still finds it", () => {
    const documents = store();
    const model = { document: documents, sync: preview } as unknown as HalfCubeModel;
    const host = tryEditorHost(model);
    expect(host).toEqual({ store: documents, sync: preview });
    expect(editorHostOf(model, "a primitive step").sync).toBe(preview);
  });

  it("is no host when it has no engine side, or something that is no preview: null, and a clear error naming what could not be previewed", () => {
    const bare = { document: store() } as unknown as HalfCubeModel;
    expect(tryEditorHost(bare)).toBeNull();
    expect(() => editorHostOf(bare, "a thread step")).toThrow("This model has no engine side (sync); a thread step cannot be previewed on it.");
    const odd = { document: store(), sync: { setPreview: () => undefined } } as unknown as HalfCubeModel;
    expect(tryEditorHost(odd)).toBeNull();
  });

  it("its own editorHost wins over a public sync", () => {
    const own = { store: store(), sync: preview };
    const model = { document: store(), sync: { setPreview: () => undefined, clearPreview: () => undefined }, editorHost: () => own } as unknown as HalfCubeModel;
    expect(tryEditorHost(model)).toBe(own);
  });
});

describe("HalfCubeModelImpl", () => {
  it("offers editorHost as a method of its class", () => {
    expect(typeof HalfCubeModelImpl.prototype.editorHost).toBe("function");
  });
});
