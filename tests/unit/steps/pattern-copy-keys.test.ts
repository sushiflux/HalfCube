// The body records of a pattern that makes new bodies belong to their copy (its place and object), not to their position in the list: leaving a
// place out, changing a count in the dialog, through a parameter or in the model row of the parameter dialog never hands the name, the
// visibility, the transparency or a later step's use of one copy to another (kinds/pattern.ts patternCopyKeys, kinds/reconcile.ts,
// steps/pattern/pattern-editor.ts). Plus the refusals with their own words when a changed value leaves no valid pattern.
import { describe, expect, it } from "vitest";
import { patternCopyKeys } from "../../../app/src/document/kinds/pattern.ts";
import { modelValues, setModelValue } from "../../../app/src/document/model-values.ts";
import { setParameterValue } from "../../../app/src/document/parameters.ts";
import type { Body, HalfCubeDocument, PatternFeature } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { bindingRefusalText } from "../../../app/src/model/expression-texts.ts";
import { describeProblem, problemCopyText } from "../../../app/src/screens/main/parameters-model.ts";
import { PatternCommand } from "../../../app/src/steps/pattern/pattern-command.ts";
import { expressionReserve } from "../../../app/src/steps/common/message-reserve.ts";
import { failureText, invalidFailure, invalidWords, patternMessageReserve } from "../../../app/src/steps/pattern/pattern-messages.ts";
import { failureBlocks } from "../../../app/src/ui/feature-dialog/failure.ts";
import { hostOf } from "../../../app/src/steps/pattern/pattern-start.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { okResult, setup } from "../commands/helpers.ts";

const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const en: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);
const xAxis = { kind: "originAxis", axis: "x" } as const;
const yAxis = { kind: "originAxis", axis: "y" } as const;
const bodies = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies);
const madeBy = (doc: HalfCubeDocument, id: string) => bodies(doc).filter((b) => b.createdBy === id);
const stepOf = (doc: HalfCubeDocument, id: string) => doc.timeline.find((f): f is PatternFeature => f.id === id && f.type === "pattern")!;

/** The document with the body `id` changed (a rename, hidden, see-through): what the user does to one copy. */
const withBodyPatch = (doc: HalfCubeDocument, id: string, patch: Partial<Body>): HalfCubeDocument => ({
  ...doc,
  components: doc.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => (b.id === id ? { ...b, ...patch } : b)) })),
});

/** Binds the first count of the step to the formula (its value stays what the formula gives now). */
function bindCount(store: ReturnType<typeof setup>["store"], feature: string, expression: string): void {
  const doc = store.getSnapshot();
  store.commit({ ...doc, timeline: doc.timeline.map((f) => (f.id === feature && f.type === "pattern" ? { ...f, count1: { ...f.count1, expression } } : f)) });
}

describe("the keys of the copies", () => {
  it("follow the engine's order: place by place, index1 fastest, then index2, object by object within a place; places left out are none", () => {
    const keys = patternCopyKeys({ count1: { value: 3 }, direction2: yAxis, count2: { value: 2 }, skipped: [{ index1: 2 }], objects: ["b1", "b7"] });
    expect(keys).toEqual(["1.0:b1", "1.0:b7", "0.1:b1", "0.1:b7", "1.1:b1", "1.1:b7", "2.1:b1", "2.1:b7"]);
    expect(patternCopyKeys({ count1: { value: 4 }, objects: ["b1"] })).toEqual(["1.0:b1", "2.0:b1", "3.0:b1"]);
    expect(patternCopyKeys({ count1: { value: 2.5 }, objects: ["b1"] })).toBeNull();
    expect(patternCopyKeys({ count1: { value: 2000 }, objects: ["b1"] })).toBeNull();
  });
});

describe("a place left out in the dialog or through the command", () => {
  it("keeps every other copy's record: id, name, hidden, transparency, and a later step that uses one stays valid", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    // Four copies at the places 1 to 4.
    const made = okResult<{ feature: string; bodies: string[] }>(await commands.run("pattern.create", { objects: ["b1"], direction1: xAxis, count1: 5 }));
    const [p1, p2, p3, p4] = made.bodies as [string, string, string, string];
    // The copy at place 3 is renamed, hidden and see-through; a later step copies the copy at place 4.
    store.commit(withBodyPatch(store.getSnapshot(), p3, { name: "Spezial", visible: false, transparency: 50 }));
    const later = okResult<{ feature: string }>(await commands.run("pattern.create", { objects: [p4], direction1: yAxis, count1: 2 }));

    // Place 2 is left out: its record goes, every other one stays with its place (formerly the record of place 3 would have become place 4's).
    okResult(await commands.run("pattern.edit", { feature: made.feature, skipped: [{ index1: 2 }] }));
    const doc = store.getSnapshot();
    expect(madeBy(doc, made.feature).map((b) => b.id)).toEqual([p1, p3, p4]);
    expect(bodies(doc).find((b) => b.id === p3)).toMatchObject({ name: "Spezial", visible: false, transparency: 50 });
    expect(bodies(doc).some((b) => b.id === p2)).toBe(false);
    expect(stepOf(doc, made.feature).body).toBe(p1);
    expect(stepOf(doc, later.feature).objects).toEqual([p4]);
    expect(documentProblems(doc)).toEqual([]);

    // Copied again: place 2 gets a record of its own, the others keep theirs.
    okResult(await commands.run("pattern.edit", { feature: made.feature, skipped: [] }));
    const back = madeBy(store.getSnapshot(), made.feature).map((b) => b.id);
    expect(back).toHaveLength(4);
    expect([back[0], back[2], back[3]]).toEqual([p1, p3, p4]);
    expect(back[1]).not.toBe(p2);
  });

  it("in the dialog: a place left out and copied again gets its own record back, and the first place left out moves `body` to the next copy", async () => {
    const { model, store, commands } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string; bodies: string[] }>(await commands.run("pattern.create", { objects: ["b1"], direction1: xAxis, count1: 4 }));
    const host = hostOf(model, { step: (n) => `Muster${n}`, body: (n) => `Körper${n}` });
    const command = new PatternCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings });

    command.edit(made.feature);
    expect(command.toggleSkipped({ index1: 1 })).toBe("skipped");
    expect(command.toggleSkipped({ index1: 1 })).toBe("copied");
    expect(command.toggleSkipped({ index1: 1 })).toBe("skipped");
    await command.confirm();
    const doc = store.getSnapshot();
    expect(madeBy(doc, made.feature).map((b) => b.id)).toEqual(made.bodies.slice(1));
    expect(stepOf(doc, made.feature)).toMatchObject({ body: made.bodies[1], skipped: [{ index1: 1 }] });
    expect(documentProblems(doc)).toEqual([]);
  });

  it("a later step that uses a copy whose place still exists is no reason to refuse (bodyInUse only for a copy that goes)", async () => {
    const { model, store, commands } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string; bodies: string[] }>(await commands.run("pattern.create", { objects: ["b1"], direction1: xAxis, count1: 5 }));
    const p4 = made.bodies[3]!;
    okResult(await commands.run("pattern.create", { objects: [p4], direction1: yAxis, count1: 2 }));
    const host = hostOf(model, { step: (n) => `Muster${n}`, body: (n) => `Körper${n}` });
    const command = new PatternCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings });
    command.edit(made.feature);
    expect(command.toggleSkipped({ index1: 2 })).toBe("skipped");
    expect(command.getState().invalid).toBeNull();
    // Place 4 itself left out: now the later step loses its base.
    expect(command.toggleSkipped({ index1: 4 })).toBe("skipped");
    expect(command.getState().invalid).toMatchObject({ kind: "bodyInUse", body: p4 });
    command.cancel();
  });
});

describe("a count changed in a grid of two directions", () => {
  it("in the dialog: the records of the second row stay with their places", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string; bodies: string[] }>(await commands.run("pattern.create", { objects: ["b1"], direction1: xAxis, direction2: yAxis, count1: 3, count2: 2 }));
    // Places (1,0) (2,0) (0,1) (1,1) (2,1).
    const [a10, a20, a01, a11, a21] = made.bodies as [string, string, string, string, string];
    store.commit(withBodyPatch(store.getSnapshot(), a11, { name: "Mitte", visible: false }));
    okResult(await commands.run("pattern.edit", { feature: made.feature, count1: 4 }));
    // Places (1,0) (2,0) (3,0) (0,1) (1,1) (2,1) (3,1): the new places get new records, the old ones keep theirs.
    const after = madeBy(store.getSnapshot(), made.feature);
    expect(after).toHaveLength(7);
    expect([after[0]!.id, after[1]!.id, after[3]!.id, after[4]!.id, after[5]!.id]).toEqual([a10, a20, a01, a11, a21]);
    expect(after[4]).toMatchObject({ name: "Mitte", visible: false });
    expect(documentProblems(store.getSnapshot())).toEqual([]);
  });

  it("through a parameter: the same, with places left out that the grid no longer has dropped as the dialog drops them", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("parameter.add", { name: "n", value: "3" }));
    const made = okResult<{ feature: string; bodies: string[] }>(
      await commands.run("pattern.create", { objects: ["b1"], direction1: xAxis, direction2: yAxis, count1: 3, count2: 2, skipped: [{ index1: 2, index2: 1 }] }),
    );
    bindCount(store, made.feature, "n / 1 mm");
    // Places (1,0) (2,0) (0,1) (1,1); (2,1) is left out.
    const [a10, a20, a01, a11] = made.bodies as [string, string, string, string];
    store.commit(withBodyPatch(store.getSnapshot(), a01, { transparency: 25 }));
    const n = store.getSnapshot().parameters[0]!.id;

    expect(setParameterValue(store, n, "4")).toMatchObject({ ok: true });
    let doc = store.getSnapshot();
    // Places (1,0) (2,0) (3,0) (0,1) (1,1) (3,1).
    let ids = madeBy(doc, made.feature).map((b) => b.id);
    expect(ids).toHaveLength(6);
    expect([ids[0], ids[1], ids[3], ids[4]]).toEqual([a10, a20, a01, a11]);
    expect(bodies(doc).find((b) => b.id === a01)?.transparency).toBe(25);
    expect(documentProblems(doc)).toEqual([]);

    // Back to 2: the place left out at (2,1) is no place of the grid any more and is dropped; (1,0) (0,1) (1,1) keep their records.
    expect(setParameterValue(store, n, "2")).toMatchObject({ ok: true });
    doc = store.getSnapshot();
    ids = madeBy(doc, made.feature).map((b) => b.id);
    expect(ids).toEqual([a10, a01, a11]);
    expect(stepOf(doc, made.feature)).not.toHaveProperty("skipped");
    expect(documentProblems(doc)).toEqual([]);
  });

  it("moves `body` to the record of the first copy when the first place changes", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("parameter.add", { name: "n", value: "3" }));
    const made = okResult<{ feature: string; bodies: string[] }>(
      await commands.run("pattern.create", { objects: ["b1"], direction1: xAxis, direction2: yAxis, count1: 3, count2: 2, skipped: [{ index1: 1 }] }),
    );
    bindCount(store, made.feature, "n / 1 mm");
    // Places (2,0) (0,1) (1,1) (2,1); body is the record of (2,0).
    expect(stepOf(store.getSnapshot(), made.feature).body).toBe(made.bodies[0]);
    expect(setParameterValue(store, store.getSnapshot().parameters[0]!.id, "2")).toMatchObject({ ok: true });
    const doc = store.getSnapshot();
    // Places (0,1) (1,1): (2,0) is gone, (1,0) stays left out.
    expect(madeBy(doc, made.feature).map((b) => b.id)).toEqual([made.bodies[1], made.bodies[2]]);
    expect(stepOf(doc, made.feature)).toMatchObject({ body: made.bodies[1], skipped: [{ index1: 1 }] });
    expect(documentProblems(doc)).toEqual([]);
  });
});

describe("a count changed in the model row of the parameter dialog", () => {
  it("lets the new bodies follow, also without a formula changing anything (setModelValue)", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string; bodies: string[] }>(await commands.run("pattern.create", { objects: ["b1"], direction1: xAxis, count1: 3 }));
    // A count typed as a plain number in a formula field keeps its text, so the dialog lists it among the values of the model.
    bindCount(store, made.feature, "3");
    const slot = modelValues(store.getSnapshot()).find((v) => v.feature === made.feature && v.where.kind === "field" && v.where.field === "count1")!.slot;
    expect(setModelValue(store, slot, "5")).toMatchObject({ ok: true });
    const doc = store.getSnapshot();
    expect(stepOf(doc, made.feature).count1.value).toBe(5);
    const ids = madeBy(doc, made.feature).map((b) => b.id);
    expect(ids).toHaveLength(4);
    expect(ids.slice(0, 2)).toEqual(made.bodies);
    expect(documentProblems(doc)).toEqual([]);
    // Through the command as the dialog runs it: one more change, smaller again.
    expect(await commands.run("parameter.setModelValue", { slot, value: "2" })).toMatchObject({ ok: true });
    expect(madeBy(store.getSnapshot(), made.feature).map((b) => b.id)).toEqual([made.bodies[0]]);
  });
});

describe("a value that leaves no valid pattern", () => {
  async function bound(skipped: PatternFeature["skipped"] = []) {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("parameter.add", { name: "n", value: "4" }));
    const made = okResult<{ feature: string }>(await commands.run("pattern.create", { objects: ["b1"], direction1: xAxis, count1: 4, ...(skipped.length ? { skipped } : {}) }));
    bindCount(store, made.feature, "n / 1 mm");
    return { commands, store, feature: made.feature, n: store.getSnapshot().parameters[0]!.id };
  }

  it("is refused with a reason of its own, before the store sees it, and nothing changes", async () => {
    // The count drops to 2 while place 1 is left out: no copy left (place 3 left out is dropped with the smaller grid).
    const { commands, store, n } = await bound([{ index1: 1 }, { index1: 3 }]);
    const before = store.getSnapshot();
    const r = setParameterValue(store, n, "2");
    expect(r).toMatchObject({ ok: false, field: "value", error: "refused", refusal: { kind: "document", problems: [{ code: "patternNoCopy", stepName: "Muster1" }] } });
    expect(store.getSnapshot()).toBe(before);
    // The command answers "refused", never "internal", and says what is wrong for scripts.
    const answer = await commands.run("parameter.set", { id: n, value: "2" });
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "document_invalid", problems: [{ code: "patternNoCopy" }] } } });
  });

  it("a formula may give 1 (no copy); 0 and a count that is no whole number are refused, naming what came out", async () => {
    const { store, n } = await bound();
    expect(setParameterValue(store, n, "0")).toMatchObject({ refusal: { problems: [{ error: { code: "countTooSmall", args: { value: 0, min: 1 } } }] } });
    expect(setParameterValue(store, n, "2.5")).toMatchObject({ refusal: { problems: [{ error: { code: "countNotWhole" } }] } });
    expect(setParameterValue(store, n, "1")).toMatchObject({ ok: true });
    expect(store.getSnapshot().components.flatMap((c) => c.bodies)).toHaveLength(1);
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot().components.flatMap((c) => c.bodies)).toHaveLength(4);
  });

  it("is worded in both languages; the document check's English sentences only go to the copy text", async () => {
    const { store, n } = await bound([{ index1: 1 }]);
    const r = setParameterValue(store, n, "2");
    if (r.ok || r.field !== "value" || r.error !== "refused") throw new Error("should be refused");
    const words = describeProblem(de, { kind: "refused", refusal: r.refusal }, true);
    expect(words.text).toBe(
      "Mit diesem Wert bliebe von „Muster1“ keine Kopie übrig: Alle Stellen außer der des Originals sind ausgelassen. Nimm einen größeren Wert oder kopiere im Muster ausgelassene Stellen wieder.",
    );
    expect(words.text).not.toContain("document.");
    expect(problemCopyText(words)).toContain("document.timeline[");
    expect(bindingRefusalText(en, r.refusal)).toBe(
      "With this value no copy of “Muster1” would be left: every place but the original's is left out. Use a larger value or copy left-out places of the pattern again.",
    );
    const small = setParameterValue(store, n, "0");
    if (small.ok || small.field !== "value" || small.error !== "refused") throw new Error("should be refused");
    expect(bindingRefusalText(de, small.refusal)).toBe(
      "Die Formel „n / 1 mm“ vom Feld „Anzahl“ von Muster1 lässt sich dann nicht mehr berechnen oder ergibt einen unzulässigen Wert. Die Formel ergibt 0. Hier ist mindestens 1 nötig.",
    );
  });

  it("is also refused for the model row, with the same reason", async () => {
    const { store, feature } = await bound([{ index1: 1 }]);
    const slot = modelValues(store.getSnapshot()).find((v) => v.feature === feature && v.where.kind === "field" && v.where.field === "count1")!.slot;
    const before = store.getSnapshot();
    expect(setModelValue(store, slot, "2")).toMatchObject({ ok: false, error: "refused", refusal: { kind: "document", problems: [{ code: "patternNoCopy" }] } });
    expect(store.getSnapshot()).toBe(before);
  });
});

describe("the pattern dialog's words", () => {
  it("says in the dialog's language that no copy is left, and never the document check's English sentence", async () => {
    const { model, store, commands } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string }>(await commands.run("pattern.create", { objects: ["b1"], direction1: xAxis, count1: 3, skipped: [{ index1: 1 }] }));
    const host = hostOf(model, { step: (n) => `Muster${n}`, body: (n) => `Körper${n}` });
    const command = new PatternCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings });
    command.edit(made.feature);
    command.setText("count1", "2");
    const invalid = command.getState().invalid;
    expect(invalid).toEqual({ kind: "noCopyLeft" });
    expect(invalidWords(de, invalid, store.getSnapshot())).toBe(
      "Mit dieser Anzahl bleibt keine Kopie übrig: Alle Stellen außer der des Originals sind ausgelassen. Erhöhe die Anzahl oder kopiere ausgelassene Stellen wieder.",
    );
    expect(invalidWords(de, { kind: "document", text: "document.timeline[3].x (f9) is wrong." }, store.getSnapshot())).toBe(de("steps.pattern.invalidDocument"));
    command.cancel();
  });

  it("reserves room for its longest messages in both languages, the formula errors included", () => {
    for (const [t, comma] of [
      [de, true],
      [en, false],
    ] as const) {
      const reserve = patternMessageReserve(t, comma);
      // The sentence of a lost reference is said in the message line (the frame puts it there), so its room is reserved.
      expect(reserve).toContain(t("steps.pattern.pathLost"));
      expect(reserve).toContain(t("steps.pattern.referenceAmbiguous"));
      expect(reserve).toContain(`${t("steps.pattern.hintPath")} ${t("steps.pattern.copiesCount", { n: 1000 })}`);
      expect(reserve).toContain(t("steps.pattern.invalidNoCopyLeft"));
      expect(reserve).toEqual(expect.arrayContaining(expressionReserve(t)));
      expect(reserve.every((text) => text.length > 0 && !/{w+}/.test(text))).toBe(true);
    }
  });

  it("hands the panel a structured failure: what failed in the headline, the cause as the reason, engine and input failures without one", () => {
    const doc = faceJoinDocument();
    const problem = { code: "reference_lost", message: "direction1: the line l1 is gone", refs: ["f1"] } as const;
    const preview = failureText(de, { kind: "preview", problem: { ...problem, refs: [...problem.refs] } }, doc, true);
    expect(preview.headline).toBe(de("steps.pattern.previewFailedTitle"));
    expect(preview.reason).toBeTruthy();
    expect(preview.headline).not.toContain(":");
    expect(preview.code).toBe("HC-PATTERN-REFERENCE_LOST");
    expect(failureBlocks(preview)[0]).toEqual({ kind: "text", text: preview.reason });
    expect(failureText(de, { kind: "rejected", problem: { ...problem, refs: [...problem.refs] } }, doc, true).headline).toBe(de("steps.pattern.commitFailedTitle"));
    const engine = failureText(en, { kind: "engine", error: new Error("crashed") }, doc, false);
    expect(engine).toMatchObject({ headline: en("steps.pattern.engineTitle"), code: "HC-PATTERN-ENGINE" });
    expect(engine).not.toHaveProperty("reason");
    expect(failureText(en, { kind: "invalid", message: "x" }, doc, false)).not.toHaveProperty("reason");
  });

  it("keeps the English sentences of the document check copyable while OK is off, never in the line", () => {
    const raw = "document.timeline[3].objects (f9): b7 is made after the step.";
    const notice = invalidFailure(de, { kind: "document", text: raw });
    expect(notice).toEqual({ headline: de("steps.pattern.invalidTitle"), code: "HC-PATTERN-INVALID", details: [{ kind: "code", text: raw, copyOnly: true }] });
    expect(invalidWords(de, { kind: "document", text: raw }, faceJoinDocument())).not.toContain("document.");
    expect(invalidFailure(de, { kind: "noCopyLeft" })).toBeNull();
    expect(invalidFailure(de, null)).toBeNull();
  });
});

describe("the second direction taken away in the dialog", () => {
  it("drops the places of its rows that are left out, also those parked by a count typed smaller", async () => {
    const { model, store, commands } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string }>(
      await commands.run("pattern.create", { objects: ["b1"], direction1: xAxis, direction2: yAxis, count1: 3, count2: 3, skipped: [{ index1: 1, index2: 1 }, { index1: 0, index2: 2 }] }),
    );
    const host = hostOf(model, { step: (n) => `Muster${n}`, body: (n) => `Körper${n}` });
    const command = new PatternCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings });
    command.edit(made.feature);
    // Count 2 typed smaller: (0,2) is parked, (1,1) stays.
    command.setText("count2", "2");
    expect(command.getState().skipped).toEqual([{ index1: 1, index2: 1 }]);
    command.setReference("direction2", null);
    expect(command.getState().skipped).toEqual([]);
    // A second direction chosen again with three rows: no place of the old rows comes back.
    command.setReference("direction2", yAxis);
    command.setText("count2", "3");
    expect(command.getState().skipped).toEqual([]);
    command.cancel();
  });
});
