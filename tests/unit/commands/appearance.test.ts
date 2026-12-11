// The appearance commands: body.setAppearance (an appearance of the document or a library entry, for bodies, components or single faces, one undo step, the
// refusals) and appearance.open, and that the titles exist in both languages.
import { describe, expect, it } from "vitest";
import { allBodies } from "../../../app/src/document/body-transparency.ts";
import { appearancesOf, findAppearance } from "../../../app/src/document/materials.ts";
import type { DocumentStore } from "../../../app/src/document/store.ts";
import { catalogues, lookup } from "../../../app/src/i18n/core.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

function withBodies(store: DocumentStore): void {
  store.commit((d) => ({
    ...d,
    components: [
      { id: "root", name: "Teil", bodies: [{ id: "b1", name: "A", createdBy: "f1", visible: true }, { id: "b2", name: "B", createdBy: "f1", visible: true }] },
      { id: "c2", name: "Halter", bodies: [{ id: "b3", name: "C", createdBy: "f2", visible: true }] },
    ],
  }));
}
const own = (store: DocumentStore) => allBodies(store.getSnapshot()).map((b) => b.appearance ?? null);

describe("body.setAppearance", () => {
  it("copies a library entry into the document and draws the bodies with it, as one undo step", async () => {
    const { commands, store } = setup();
    withBodies(store);
    const base = undoDepth(store);
    const answer = okResult<{ appearance: string; bodies: string[]; changed: boolean }>(await commands.run("body.setAppearance", { bodies: ["b1"], components: ["c2"], library: "brass", language: "de" }));
    expect(answer).toMatchObject({ bodies: ["b1", "b3"], changed: true });
    expect(findAppearance(store.getSnapshot(), answer.appearance)).toMatchObject({ source: "library", libraryId: "brass" });
    expect(own(store)).toEqual([answer.appearance, null, answer.appearance]);
    expect(undoDepth(store)).toBe(base + 1);
    store.undo();
    expect(own(store)).toEqual([null, null, null]);
    expect(appearancesOf(store.getSnapshot())).toHaveLength(0);
  });

  it("uses the copy again for the same library entry and takes the appearance off when none is named", async () => {
    const { commands, store } = setup();
    withBodies(store);
    const first = okResult<{ appearance: string }>(await commands.run("body.setAppearance", { bodies: ["b1"], library: "brass" }));
    const second = okResult<{ appearance: string }>(await commands.run("body.setAppearance", { bodies: ["b2"], library: "brass" }));
    expect(second.appearance).toBe(first.appearance);
    expect(appearancesOf(store.getSnapshot())).toHaveLength(1);
    expect(okResult(await commands.run("body.setAppearance", { bodies: ["b1", "b2"] }))).toMatchObject({ appearance: null, changed: true });
    expect(own(store)).toEqual([null, null, null]);
  });

  it("draws single faces of one body and leaves the body's own appearance", async () => {
    const { commands, store } = setup();
    withBodies(store);
    const body = okResult<{ appearance: string }>(await commands.run("body.setAppearance", { bodies: ["b1"], library: "brass" }));
    const base = undoDepth(store);
    const faces = okResult<{ appearance: string }>(await commands.run("body.setAppearance", { bodies: ["b1"], faces: ["f1:a", "f1:b"], library: "copper" }));
    const b1 = allBodies(store.getSnapshot())[0]!;
    expect(b1.appearance).toBe(body.appearance);
    expect(b1.faceAppearances).toEqual([{ face: "f1:a", appearance: faces.appearance }, { face: "f1:b", appearance: faces.appearance }]);
    expect(undoDepth(store)).toBe(base + 1);
    // No appearance named: the faces go back to the body's.
    expect(okResult(await commands.run("body.setAppearance", { bodies: ["b1"], faces: ["f1:a", "f1:b"] }))).toMatchObject({ appearance: null, changed: true });
    expect(allBodies(store.getSnapshot())[0]!.faceAppearances).toBeUndefined();
  });

  it("checks its parameters", async () => {
    const { commands, store } = setup();
    withBodies(store);
    expect(await commands.run("body.setAppearance", { library: "brass" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("body.setAppearance", { bodies: ["b1"], library: "brass", appearance: "y1" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("body.setAppearance", { bodies: ["b1", "b2"], faces: ["f1:a"] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("body.setAppearance", { components: ["c2"], faces: ["f1:a"] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("body.setAppearance", { bodies: ["b1"], faces: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(own(store)).toEqual([null, null, null]);
  });

  it("answers not_found for an unknown body, appearance or library entry and changes nothing", async () => {
    const { commands, store } = setup();
    withBodies(store);
    const before = store.getSnapshot();
    expect(await commands.run("body.setAppearance", { bodies: ["zz"], library: "brass" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "zz" } } });
    expect(await commands.run("body.setAppearance", { bodies: ["b1"], appearance: "y99" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "y99" } } });
    expect(await commands.run("body.setAppearance", { bodies: ["b1"], library: "nope" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "nope" } } });
    expect(store.getSnapshot()).toBe(before);
  });
});

describe("appearance.open", () => {
  it("answers unavailable while no window listens", async () => {
    const { commands } = setup();
    expect(await commands.run("appearance.open", {})).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });
  it("has a title in both languages", () => {
    for (const language of ["de", "en"] as const) {
      expect(lookup(catalogues[language], "commands.appearance.open")).not.toBe("");
      expect(lookup(catalogues[language], "commands.body.setAppearance")).not.toBe("");
    }
  });
});
