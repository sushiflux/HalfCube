// "Löschen" never takes more bodies than it was given: not only when the step that made a chosen body made others too, but also when a step
// that depends on the chosen body makes bodies of its own that are no new bodies (the further pieces of a split). The first piece keeps the id
// and the maker of the body that was split, so the maker alone looks harmless; the split behind it is what would take the other pieces.
import { describe, expect, it } from "vitest";
import { planBodyDelete } from "../../../app/src/steps/remove/delete.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { okResult, setup } from "../commands/helpers.ts";

describe("deleting the first piece of a split body", () => {
  it("offers Entfernen, naming the split and the pieces Löschen would take along", () => {
    // b1 (f2) split by f10, which makes b2: b1 is the first piece.
    expect(planBodyDelete(KIND_SAMPLES.splitBody(), ["b1"])).toEqual({ kind: "several", bodies: ["b1"], step: "f10", stepBodies: ["b2"] });
  });

  it("deletes when every piece is chosen, and a later piece alone still takes just the split", () => {
    expect(planBodyDelete(KIND_SAMPLES.splitBody(), ["b1", "b2"])).toEqual({ kind: "delete", bodies: ["b1", "b2"], steps: ["f2", "f10"] });
    expect(planBodyDelete(KIND_SAMPLES.splitBody(), ["b2"])).toEqual({ kind: "delete", bodies: ["b2"], steps: ["f10"] });
  });

  it("stays a delete for a new body that depends on the chosen body: the question lists it, nothing is split", () => {
    expect(planBodyDelete(KIND_SAMPLES.mirror(), ["b1"])).toEqual({ kind: "delete", bodies: ["b1"], steps: ["f2"] });
  });

  it("is refused by body.delete, which names remove.create", async () => {
    const { commands, store } = setup();
    store.commit(KIND_SAMPLES.splitBody());
    const before = store.getSnapshot();
    const answer = await commands.run("body.delete", { bodies: ["b1"] });
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "step_makes_several_bodies", step: "f10", stepBodies: ["b2"], use: "remove.create" } } });
    expect(store.getSnapshot()).toBe(before);
    okResult(await commands.run("body.delete", { bodies: ["b1", "b2"] }));
  });
});
