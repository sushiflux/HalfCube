// Materials, appearances, the mass unit and the eye of a body are display data: a commit that changes only them sends nothing to the engine (no
// rebuild), through undo and redo as well; a change of anything the engine reads still goes out.
import { describe, expect, it } from "vitest";
import type { Reply } from "../../../app/src/engine/client.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { changeDocumentSettings } from "../../../app/src/document/settings.ts";
import { setBodyVisible } from "../../../app/src/document/body-visible.ts";
import { addAppearance, addMaterial, deleteAppearance, setBodyAppearance, setBodyMaterial, setFaceAppearances } from "../../../app/src/document/materials.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { ModelSync } from "../../../app/src/model/model-sync.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** A link that answers every request with an empty result at once. */
function answeringLink() {
  const requests: number[] = [];
  const link: EngineLink = {
    isReady: () => true,
    onReady: () => () => {},
    request: ((command: { revision: number; purpose: string }) => {
      requests.push(command.revision);
      const reply: Reply<"model.sync"> = {
        message: { type: "modelResult", replyTo: requests.length, revision: command.revision, purpose: command.purpose as "commit", outcome: "ok", steps: [], bodies: [], timings: { rebuildMs: 0, meshMs: 0, encodeMs: 0, totalMs: 0 } },
        payload: null,
      };
      return { id: requests.length, reply: Promise.resolve(reply) };
    }) as unknown as EngineLink["request"],
    cancel: () => {},
  };
  return { link, requests };
}

async function started() {
  const base = document(rectangle(3));
  const store = new DocumentStore({ ...base, components: [{ ...base.components[0]!, bodies: [{ id: "b1", name: "K", createdBy: "f1", visible: true }] }] });
  const f = answeringLink();
  const sync = new ModelSync(f.link, store);
  await flush();
  expect(f.requests).toHaveLength(1);
  return { store, sync, f };
}

describe("model sync and the material fields", () => {
  it("sends nothing for adding, assigning and deleting materials and appearances, nor through undo and redo", async () => {
    const { store, f } = await started();
    const material = addMaterial(store, { name: "PLA", density: 1.24, source: "custom" });
    const look = addAppearance(store, { name: "Rot", baseColor: "#c03020", metalness: 0, roughness: 0.5, source: "custom" });
    if (!material.ok || !look.ok) throw new Error("the entries should be added");
    setBodyMaterial(store, { bodies: ["b1"] }, material.id);
    setBodyAppearance(store, { components: ["root"] }, look.id);
    setFaceAppearances(store, "b1", ["f2:end"], look.id);
    deleteAppearance(store, look.id);
    while (store.undo()) await flush();
    while (store.redo()) await flush();
    await flush();
    expect(f.requests, "the engine never builds anything from them").toHaveLength(1);
  });

  it("sends nothing for a change of the mass unit, but a change of the length unit or a body's name still goes out", async () => {
    const { store, f } = await started();
    changeDocumentSettings(store, { massUnit: "kg" });
    changeDocumentSettings(store, { massUnit: "lb" });
    store.undo();
    store.undo();
    store.redo();
    await flush();
    expect(f.requests).toHaveLength(1);
    changeDocumentSettings(store, { lengthUnit: "in" });
    await flush();
    expect(f.requests).toHaveLength(2);
    store.commit((d) => ({ ...d, components: [{ ...d.components[0]!, bodies: [{ ...d.components[0]!.bodies[0]!, name: "Anders" }] }] }));
    await flush();
    expect(f.requests).toHaveLength(3);
  });

  it("sends nothing for the eye of a body, nor through undo and redo", async () => {
    const { store, f } = await started();
    setBodyVisible(store, { bodies: ["b1"] }, false);
    setBodyVisible(store, { bodies: ["b1"] }, true);
    while (store.undo()) await flush();
    while (store.redo()) await flush();
    await flush();
    expect(f.requests, "the engine never reads the eye").toHaveLength(1);
  });
});
