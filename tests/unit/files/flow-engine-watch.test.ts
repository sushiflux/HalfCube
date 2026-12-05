// The file flow and hanging work (roadmap 1.4): a document whose model stopped the engine twice is not opened (HC-FILE-007, the
// window keeps what it had); a just opened document whose computation was cancelled or refused is closed again, unless it holds
// unsaved work (a restored backup), which stays open.
import { describe, expect, it } from "vitest";
import { EngineRefusedError } from "../../../app/src/engine/errors.ts";
import { problemText } from "../../../app/src/files/problem.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { edit, newDoc, opened, rig } from "./flow-helpers.ts";

const refusal = () =>
  new EngineRefusedError({
    fingerprint: "0123456789abcdef",
    type: "model.sync",
    strikes: 2,
    causes: [
      { kind: "hang", userCancelled: true, message: "first" },
      { kind: "hang", userCancelled: false, message: "second" },
    ],
  });

describe("opening a document the engine refuses", () => {
  it("shows HC-FILE-007 and leaves the window as it was; the new file's token is let go", async () => {
    const hanging = newDoc("00000000-0000-4000-8000-0000000000aa");
    const r = rig({ modelGuard: { refusalFor: (doc: HalfCubeDocument) => (doc === hanging ? refusal() : null) } });
    edit(r.store);
    const before = r.store.getSnapshot();
    r.asker.save.push("discard");
    r.bridge.openResults.push(opened("tok-2", "Treppe.hcube"));
    r.engine.unpacks.push({ doc: hanging });
    expect(await r.flow.open()).toBe("failed");
    expect(r.asker.problems()).toEqual(["HC-FILE-007"]);
    expect(r.store.getSnapshot()).toBe(before);
    expect(r.store.isDirty).toBe(true);
    expect(r.host.prepared).toBe(0);
    expect(r.bridge.release).toHaveBeenCalledWith("tok-2");
    const asked = r.asker.asked.at(-1);
    if (asked?.kind !== "problem") throw new Error("no problem shown");
    const { t, language } = makeState("de");
    const text = problemText(t, language, asked.problem);
    expect(text.headline).toBe("Treppe.hcube wurde nicht geöffnet: Die Berechnung wird nicht fertig");
    expect(text.text).toContain("Unverändert: Die Datei auf dem Datenträger und das bisher offene Dokument.");
    expect(text.text).toContain("(beim Berechnen des Modells)");
    expect(text.details.map((d) => d.text).join("\n")).toContain("content checksum 0123456789abcdef");
  });

  it("refuses a restored backup the same way; its entry stays", async () => {
    const r = rig({ modelGuard: { refusalFor: () => refusal() } });
    r.bridge.restoreResults.push({ kind: "restored", id: "a", displayName: "Unbenannt", bytes: new Uint8Array([1]), original: null, originalGone: false });
    r.engine.unpacks.push({ doc: newDoc("00000000-0000-4000-8000-0000000000bb") });
    expect(await r.flow.restoreEntry("a")).toBe("failed");
    expect(r.asker.problems()).toEqual(["HC-FILE-007"]);
    expect(r.autosave.ids).toEqual([]);
  });
});

describe("a just opened document whose computation did not finish", () => {
  async function openOne() {
    const r = rig();
    const doc = newDoc("00000000-0000-4000-8000-0000000000aa");
    r.bridge.openResults.push(opened("tok-2", "Treppe.hcube"));
    r.engine.unpacks.push({ doc });
    await r.flow.open();
    return { r, doc: r.store.getSnapshot() };
  }

  it("is closed again after the user cancelled its computation; nothing is shown", async () => {
    const { r, doc } = await openOne();
    expect(await r.flow.modelTrouble({ kind: "userCancelled", context: "open", document: doc, restarted: true })).toBe("done");
    expect(r.store.getSnapshot()).not.toBe(doc);
    expect(r.flow.getState().token).toBeNull();
    expect(r.bridge.release).toHaveBeenCalledWith("tok-2");
    expect(r.asker.problems()).toEqual([]);
  });

  it("is closed again and HC-FILE-007 names it when the client refused it", async () => {
    const { r, doc } = await openOne();
    expect(await r.flow.modelTrouble({ kind: "refused", context: "open", document: doc, error: refusal() })).toBe("failed");
    expect(r.flow.getState().token).toBeNull();
    const asked = r.asker.asked.at(-1);
    if (asked?.kind !== "problem") throw new Error("no problem shown");
    expect(asked.problem).toMatchObject({ code: "HC-FILE-007", name: "Treppe.hcube", refusal: "closed" });
    const { t, language } = makeState("en");
    expect(problemText(t, language, asked.problem).text).toContain("the document was closed again. Unchanged: the file on disk.");
  });

  it("stays open when it holds unsaved work (a restored backup)", async () => {
    const r = rig();
    r.bridge.restoreResults.push({ kind: "restored", id: "a", displayName: "Unbenannt", bytes: new Uint8Array([1]), original: null, originalGone: false });
    r.engine.unpacks.push({ doc: newDoc("00000000-0000-4000-8000-0000000000bb") });
    await r.flow.restoreEntry("a");
    const doc = r.store.getSnapshot();
    expect(r.store.isDirty).toBe(true);
    await r.flow.modelTrouble({ kind: "userCancelled", context: "open", document: doc, restarted: false });
    expect(r.store.getSnapshot()).toBe(doc);
    expect(await r.flow.modelTrouble({ kind: "refused", context: "open", document: doc, error: refusal() })).toBe("failed");
    expect(r.store.getSnapshot()).toBe(doc);
    expect(r.autosave.ids).toEqual(["a"]);
    const asked = r.asker.asked.at(-1);
    if (asked?.kind !== "problem") throw new Error("no problem shown");
    expect(asked.problem).toMatchObject({ code: "HC-FILE-007", refusal: "kept" });
  });

  it("ignores events about another document or about a change", async () => {
    const { r, doc } = await openOne();
    expect(await r.flow.modelTrouble({ kind: "userCancelled", context: "model", document: doc, restarted: false })).toBe("cancelled");
    expect(await r.flow.modelTrouble({ kind: "userCancelled", context: "open", document: newDoc(), restarted: false })).toBe("cancelled");
    expect(r.store.getSnapshot()).toBe(doc);
  });
});
