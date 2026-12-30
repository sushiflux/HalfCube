// The file flow with a fake bridge, a fake engine and a scripted asker: New, Open, Save, Save as, the close question, the lock
// questions, every failure with its code, and the restore of a recovery entry. The user stays where he was; nothing is replaced
// before he decided; a failure never loses changes.
import { describe, expect, it, vi } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { DocumentCheckFailure } from "../../../app/src/files/file-engine.ts";
import { HistoryTooLong, MeshFileMissing } from "../../../app/src/files/pack.ts";
import type { FileSaveResult, RecoveryRestoreResult } from "../../../app/src/files/types.ts";
import { meshDocument, meshStep, sum } from "../model/mesh-fixture.ts";
import { edit, engineError, holder, newDoc, opened, rig, saved } from "./flow-helpers.ts";

describe("new document", () => {
  it("a clean document is replaced without a question, the file is let go", async () => {
    const r = rig();
    r.bridge.saveResults.push(saved("tok-1"));
    await r.flow.save(); // gives the document a file
    r.bridge.release.mockClear();
    expect(await r.flow.newDocument()).toBe("done");
    expect(r.asker.kinds()).toEqual([]);
    expect(r.bridge.release).toHaveBeenCalledWith("tok-1");
    expect(r.flow.getState().token).toBeNull();
    expect(r.store.getSnapshot().documentId).toBe("00000000-0000-4000-8000-0000000000ff");
    expect(r.host.prepared).toBe(1);
  });

  it("an unsaved document asks first: Abbrechen keeps everything", async () => {
    const r = rig();
    edit(r.store);
    r.asker.save.push("cancel");
    expect(await r.flow.newDocument()).toBe("cancelled");
    expect(r.store.getSnapshot().settings.lengthUnit).toBe("cm");
    expect(r.store.isDirty).toBe(true);
    expect(r.host.prepared).toBe(0);
    expect(r.asker.asked[0]).toMatchObject({ kind: "save", context: "new", name: "Unbenannt" });
  });

  it("Nicht speichern replaces the document and starts a new autosave entry", async () => {
    const r = rig();
    edit(r.store);
    r.asker.save.push("discard");
    expect(await r.flow.newDocument()).toBe("done");
    expect(r.store.isDirty).toBe(false);
    expect(r.store.getSnapshot().settings.lengthUnit).toBe("mm");
    expect(r.autosave.ids).toEqual(["rec-2"]);
    expect(r.autosave.entryExists).toEqual([false]); // a fresh id: no entry on disk yet
  });

  it("Speichern saves first, then replaces; a cancelled file dialog keeps the document", async () => {
    const r = rig();
    edit(r.store);
    r.asker.save.push("save", "save");
    r.bridge.saveResults.push({ kind: "cancelled" });
    expect(await r.flow.newDocument()).toBe("cancelled");
    expect(r.store.isDirty).toBe(true);
    r.bridge.saveResults.push(saved());
    expect(await r.flow.newDocument()).toBe("done");
    expect(r.bridge.save).toHaveBeenCalledTimes(2);
    expect(r.store.getSnapshot().settings.lengthUnit).toBe("mm");
  });
});

describe("save", () => {
  it("a new document asks the main process for a file (no token), packs with the thumbnail, marks exactly that snapshot saved", async () => {
    const r = rig();
    edit(r.store);
    const snapshot = r.store.getSnapshot();
    r.bridge.saveResults.push(saved("tok-1", "Halter.hcube"));
    expect(await r.flow.save()).toBe("done");
    expect(r.bridge.save.mock.calls[0]![0]).toMatchObject({ token: null, saveAs: false, suggestedName: "Unbenannt.hcube" });
    expect(r.engine.pack).toHaveBeenCalledWith(snapshot, new Uint8Array([1, 2, 3]), []);
    expect(r.store.isDirty).toBe(false);
    expect(r.flow.getState()).toMatchObject({ token: "tok-1", displayName: "Halter.hcube" });
    expect(r.flow.name).toBe("Halter.hcube");
  });

  it("edits made while the file is written keep the document unsaved; the user is not moved (no replace, no prepare)", async () => {
    const r = rig();
    edit(r.store);
    r.bridge.saveResults.push(saved());
    r.bridge.save.mockImplementationOnce(async () => {
      edit(r.store, "in"); // typed while the write runs
      return saved();
    });
    await r.flow.save();
    expect(r.store.isDirty).toBe(true);
    expect(r.host.prepared).toBe(0);
    expect(r.store.getSnapshot().settings.lengthUnit).toBe("in");
  });

  it("a second save writes to the same token without a dialog", async () => {
    const r = rig();
    r.bridge.saveResults.push(saved("tok-1"), saved("tok-1"));
    await r.flow.save();
    edit(r.store);
    await r.flow.save();
    expect(r.bridge.save.mock.calls[1]![0]).toMatchObject({ token: "tok-1", saveAs: false });
    expect(r.bridge.release).not.toHaveBeenCalled();
  });

  it("save as asks for a new file and lets go of the old token", async () => {
    const r = rig();
    r.bridge.saveResults.push(saved("tok-1", "a.hcube"), saved("tok-9", "b.hcube"));
    await r.flow.save();
    await r.flow.saveAs();
    expect(r.bridge.save.mock.calls[1]![0]).toMatchObject({ token: "tok-1", saveAs: true });
    expect(r.bridge.release).toHaveBeenCalledWith("tok-1");
    expect(r.flow.getState().token).toBe("tok-9");
  });

  it("save as with a token (a command) writes to that file without a dialog", async () => {
    const r = rig();
    r.bridge.saveResults.push(saved("tok-5", "c.hcube"));
    await r.flow.saveAs({ token: "tok-5" });
    expect(r.bridge.save.mock.calls[0]![0]).toMatchObject({ token: "tok-5", saveAs: false });
  });

  it("a thumbnail that cannot be read is left out and logged; a picture the engine refuses is retried without", async () => {
    const r = rig();
    r.host.thumbnail = new Error("canvas tainted");
    r.bridge.saveResults.push(saved());
    expect(await r.flow.save()).toBe("done");
    expect(r.engine.pack).toHaveBeenCalledWith(r.store.getSnapshot(), undefined, []);
    expect(r.logs.join("\n")).toContain("canvas tainted");

    const s = rig();
    s.engine.pack.mockRejectedValueOnce(engineError("limit_exceeded", "thumbnail too large", { limit: { what: "thumbnailBytes", actual: 3_000_000, allowed: 2_097_152 } }));
    s.bridge.saveResults.push(saved());
    expect(await s.flow.save()).toBe("done");
    expect(s.engine.pack).toHaveBeenCalledTimes(2);
    expect(s.engine.pack.mock.calls[1]![1]).toBeUndefined();
  });

  it("the engine cannot pack: HC-FILE-015, nothing is written, the document stays unsaved", async () => {
    const r = rig();
    edit(r.store);
    r.engine.pack.mockRejectedValue(new Error("The engine is not running."));
    expect(await r.flow.save()).toBe("failed");
    expect(r.asker.problems()).toEqual(["HC-FILE-015"]);
    expect(r.bridge.save).not.toHaveBeenCalled();
    expect(r.store.isDirty).toBe(true);
  });

  it("a document too large for a project file: HC-FILE-015 with the sizes, nothing is written, the document and its file stay as they are", async () => {
    const r = rig();
    edit(r.store);
    r.engine.pack.mockRejectedValue(new HistoryTooLong(20_000_000));
    expect(await r.flow.save()).toBe("failed");
    const asked = r.asker.asked[0]!;
    expect(asked).toMatchObject({ kind: "problem", problem: { code: "HC-FILE-015", limit: { what: "historyBytes", actual: 20_000_000 } } });
    expect(r.bridge.save).not.toHaveBeenCalled();
    expect(r.store.isDirty).toBe(true);
  });

  it("says since when a save has been at work, and not while the user chooses a file", async () => {
    const r = rig();
    const seen: boolean[] = [];
    const at = (): boolean => r.flow.getSavingSince() !== null;
    r.engine.pack.mockImplementation(async () => {
      seen.push(at());
      return new Uint8Array([1]);
    });
    r.bridge.save.mockImplementation(async () => {
      seen.push(at());
      return saved("tok-1", "part.hcube");
    });
    expect(at()).toBe(false);
    await r.flow.save(); // no file yet: the dialog asks for one
    expect(seen).toEqual([true, false]);
    edit(r.store);
    await r.flow.save(); // straight into the file
    expect(seen).toEqual([true, false, true, true]);
    expect(at()).toBe(false);
    r.engine.pack.mockRejectedValue(new Error("The engine is not running."));
    await r.flow.save();
    expect(at()).toBe(false);
  });

  it("a failed write shows its code and keeps the changes: no space, no permission, in use, invalid name, other", async () => {
    for (const code of ["HC-FILE-010", "HC-FILE-011", "HC-FILE-012", "HC-FILE-013", "HC-FILE-014"] as const) {
      const r = rig();
      edit(r.store);
      r.bridge.saveResults.push({ kind: "error", error: { code, systemCode: "EX", systemText: "simulated", path: "C:\\work\\part.hcube" } });
      expect(await r.flow.save()).toBe("failed");
      expect(r.asker.problems()).toEqual([code]);
      expect(r.store.isDirty).toBe(true);
    }
  });

  it("a lock the main process could not create gives the quiet notice HC-FILE-030, once", async () => {
    const r = rig();
    r.bridge.saveResults.push(saved("tok-1", "part.hcube", "unavailable"), saved("tok-1", "part.hcube", "unavailable"));
    await r.flow.save();
    await r.flow.save();
    const notices = r.notices.getNotices();
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ code: "HC-FILE-030", key: "lock-unavailable" });
    expect(r.asker.kinds()).toEqual([]);
  });

  it("a locked target asks: Trotzdem speichern writes with force, Abbrechen releases the new token and writes nothing", async () => {
    const r = rig();
    const lockedTarget: FileSaveResult = { kind: "locked", token: "tok-lock", displayName: "x.hcube", displayPath: "C:\\work\\x.hcube", holder };
    r.bridge.saveResults.push(lockedTarget, saved("tok-lock", "x.hcube"));
    r.asker.lock.push("force");
    expect(await r.flow.save()).toBe("done");
    expect(r.asker.asked[0]).toMatchObject({ kind: "lock", action: "save", name: "x.hcube", holder });
    expect(r.bridge.save.mock.calls[1]![0]).toMatchObject({ token: "tok-lock", saveAs: false, force: true });

    const c = rig();
    edit(c.store);
    c.bridge.saveResults.push(lockedTarget);
    c.asker.lock.push("cancel");
    expect(await c.flow.save()).toBe("cancelled");
    expect(c.bridge.release).toHaveBeenCalledWith("tok-lock");
    expect(c.bridge.save).toHaveBeenCalledTimes(1);
    expect(c.store.isDirty).toBe(true);
  });

  it("operations run one after the other", async () => {
    const r = rig();
    edit(r.store);
    r.bridge.saveResults.push(saved("tok-1"), saved("tok-1"));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    r.engine.pack.mockImplementationOnce(async () => {
      await gate;
      return new Uint8Array([1]);
    });
    const first = r.flow.save();
    const second = r.flow.save();
    await Promise.resolve();
    expect(r.bridge.save).not.toHaveBeenCalled();
    release();
    await Promise.all([first, second]);
    expect(r.bridge.save).toHaveBeenCalledTimes(2);
  });
});

describe("open", () => {
  it("a cancelled file dialog changes nothing", async () => {
    const r = rig();
    expect(await r.flow.open()).toBe("cancelled");
    expect(r.host.prepared).toBe(0);
  });

  it("an unsaved document asks first (context open); Abbrechen opens no dialog", async () => {
    const r = rig();
    edit(r.store);
    r.asker.save.push("cancel");
    expect(await r.flow.open()).toBe("cancelled");
    expect(r.bridge.open).not.toHaveBeenCalled();
    expect(r.asker.asked[0]).toMatchObject({ kind: "save", context: "open" });
  });

  it("reads the file through the engine, replaces the document as clean, keeps the token and name, restarts the autosave", async () => {
    const r = rig();
    const doc = { ...newDoc("00000000-0000-4000-8000-0000000000aa"), settings: { lengthUnit: "in" as const, lengthDecimals: 3, angleDecimals: 3 } };
    r.bridge.openResults.push(opened("tok-2", "other.hcube"));
    r.engine.unpacks.push({ doc, savedAt: "2026-11-26T09:30:00.000Z", writtenBy: "v2026.11.10.4.7806" });
    expect(await r.flow.open()).toBe("done");
    expect(r.store.getSnapshot().documentId).toBe("00000000-0000-4000-8000-0000000000aa");
    expect(r.store.isDirty).toBe(false);
    expect(r.flow.getState()).toMatchObject({ token: "tok-2", displayName: "other.hcube" });
    expect(r.flow.getState().lastSavedAt?.toISOString()).toBe("2026-11-26T09:30:00.000Z");
    expect(r.autosave.ids).toEqual(["rec-2"]);
    expect(r.host.prepared).toBe(1);
  });

  it("opens the file of a token without a dialog (a command)", async () => {
    const r = rig();
    r.bridge.openResults.push(opened("tok-7"));
    r.engine.unpacks.push({ doc: newDoc() });
    await r.flow.open({ token: "tok-7" });
    expect(r.bridge.open.mock.calls[0]![0]).toMatchObject({ token: "tok-7" });
  });

  it("the old file is let go when another is opened", async () => {
    const r = rig();
    r.bridge.saveResults.push(saved("tok-1"));
    await r.flow.save();
    r.bridge.openResults.push(opened("tok-2"));
    r.engine.unpacks.push({ doc: newDoc() });
    await r.flow.open();
    expect(r.bridge.release).toHaveBeenCalledWith("tok-1");
  });

  it("every engine refusal becomes its code, the token is released and the document is untouched", async () => {
    const cases: [ReturnType<typeof engineError> | DocumentCheckFailure | Error, string][] = [
      [engineError("not_a_project_file", "no manifest"), "HC-FILE-003"],
      [engineError("damaged_project_file", "digest mismatch"), "HC-FILE-004"],
      [new DocumentCheckFailure(["timeline[0] is wrong"]), "HC-FILE-004"],
      [engineError("newer_format", "format 3 written by v2027.1.1.1.1", { fileFormat: 3 }), "HC-FILE-005"],
      [engineError("refused_structure", "entry name .."), "HC-FILE-006"],
      [engineError("limit_exceeded", "too large", { limit: { what: "historyBytes", actual: 13_000_000, allowed: 12_582_912 } }), "HC-FILE-006"],
      [new Error("The engine is not running."), "HC-FILE-016"],
    ];
    for (const [error, code] of cases) {
      const r = rig();
      r.bridge.openResults.push(opened("tok-2"));
      r.engine.unpacks.push(error);
      expect(await r.flow.open()).toBe("failed");
      expect(r.asker.problems()).toEqual([code]);
      expect(r.bridge.release).toHaveBeenCalledWith("tok-2");
      expect(r.host.prepared).toBe(0);
      expect(r.store.getSnapshot().documentId).toBe("00000000-0000-4000-8000-000000000001");
    }
  });

  it("a newer file names its format, what this version reads and the writing version", async () => {
    const r = rig();
    r.bridge.openResults.push(opened());
    r.engine.unpacks.push(engineError("newer_format", "The file has format version 3; this HalfCube reads up to version 1. It was saved by a newer HalfCube (v2027.1.1.1.1); update HalfCube to open it.", { fileFormat: 3 }));
    await r.flow.open();
    const prompt = r.asker.asked.find((p) => p.kind === "problem");
    expect(prompt).toMatchObject({ problem: { code: "HC-FILE-005", fileFormat: 3, supportedFormat: 1, writtenBy: "v2027.1.1.1.1" } });
  });

  it("a read error of the main process is shown with its system code", async () => {
    const r = rig();
    r.bridge.openResults.push({ kind: "error", error: { code: "HC-FILE-001", systemCode: "EACCES", systemText: "permission denied", path: "C:\\work\\x.hcube" } });
    expect(await r.flow.open()).toBe("failed");
    expect(r.asker.asked[0]).toMatchObject({ kind: "problem", problem: { code: "HC-FILE-001", systemCode: "EACCES", name: "x.hcube" } });
  });

  it("a locked file asks: Trotzdem öffnen continues with force, Abbrechen releases", async () => {
    const lockedFile = { kind: "locked" as const, token: "tok-l", displayName: "x.hcube", displayPath: "C:\\work\\x.hcube", holder };
    const r = rig();
    r.bridge.openResults.push(lockedFile, opened("tok-l", "x.hcube"));
    r.engine.unpacks.push({ doc: newDoc() });
    r.asker.lock.push("force");
    expect(await r.flow.open()).toBe("done");
    expect(r.bridge.open.mock.calls[1]![0]).toMatchObject({ token: "tok-l", force: true });

    const c = rig();
    c.bridge.openResults.push(lockedFile);
    c.asker.lock.push("cancel");
    expect(await c.flow.open()).toBe("cancelled");
    expect(c.bridge.release).toHaveBeenCalledWith("tok-l");
    expect(c.host.prepared).toBe(0);
  });

  it("a lock that could not be created gives the quiet notice", async () => {
    const r = rig();
    r.bridge.openResults.push(opened("tok-2", "x.hcube", "unavailable"));
    r.engine.unpacks.push({ doc: newDoc() });
    await r.flow.open();
    expect(r.notices.getNotices().map((n) => n.code)).toEqual(["HC-FILE-030"]);
  });
});

describe("the close question", () => {
  it("is yes at once when nothing is unsaved", async () => {
    const r = rig();
    expect(await r.flow.closeRequest()).toBe(true);
    expect(r.asker.kinds()).toEqual([]);
  });

  it("asks with the context close: Nicht speichern allows, Abbrechen keeps the window open, Speichern saves first", async () => {
    const r = rig();
    edit(r.store);
    r.asker.save.push("discard");
    expect(await r.flow.closeRequest()).toBe(true);
    expect(r.asker.asked[0]).toMatchObject({ kind: "save", context: "close" });

    r.asker.save.push("cancel");
    expect(await r.flow.closeRequest()).toBe(false);

    r.asker.save.push("save");
    r.bridge.saveResults.push(saved());
    expect(await r.flow.closeRequest()).toBe(true);
    expect(r.store.isDirty).toBe(false);
  });

  it("stays open when saving fails or the file dialog is cancelled (the changes are not lost)", async () => {
    const r = rig();
    edit(r.store);
    r.asker.save.push("save");
    r.bridge.saveResults.push({ kind: "error", error: { code: "HC-FILE-011", systemCode: "EPERM", systemText: "denied", path: "C:\\x.hcube" } });
    expect(await r.flow.closeRequest()).toBe(false);
    r.asker.save.push("save");
    r.bridge.saveResults.push({ kind: "cancelled" });
    expect(await r.flow.closeRequest()).toBe(false);
  });
});

describe("an error nobody expected", () => {
  it("the bridge failing itself is shown with its system text, never silent, and the document is untouched", async () => {
    const r = rig();
    edit(r.store);
    r.bridge.save.mockRejectedValueOnce(Object.assign(new Error("Error invoking remote method"), { code: "ERR_IPC" }));
    expect(await r.flow.save()).toBe("failed");
    expect(r.asker.asked[0]).toMatchObject({ kind: "problem", problem: { code: "HC-FILE-014", systemCode: "ERR_IPC", systemText: "Error invoking remote method" } });
    expect(r.store.isDirty).toBe(true);

    r.bridge.open.mockRejectedValueOnce(new Error("no handler"));
    expect(await r.flow.open()).toBe("failed");
  });

  it("a failing operation does not block the next one, and a close question that failed keeps the window open", async () => {
    const r = rig();
    edit(r.store);
    r.asker.save.push("save", "discard");
    r.bridge.save.mockRejectedValueOnce(new Error("ipc down"));
    expect(await r.flow.closeRequest()).toBe(false);
    expect(await r.flow.closeRequest()).toBe(true);
  });
});

describe("identity across a reload", () => {
  it("the file and the unsaved state are remembered and come back", async () => {
    const r = rig();
    r.bridge.saveResults.push(saved("tok-1", "Halter.hcube"));
    await r.flow.save();
    edit(r.store);
    const identity = r.stored.value;
    expect(identity).toMatchObject({ file: { token: "tok-1", displayName: "Halter.hcube" }, dirty: true });

    const again = rig({ identity });
    expect(again.flow.getState()).toMatchObject({ token: "tok-1", displayName: "Halter.hcube" });
    expect(again.store.isDirty).toBe(true);
    expect(again.flow.documentRecoveryId).toBe((identity as { recoveryId: string }).recoveryId);
    // The id came from the earlier page: an entry of it may exist, so the autosave must delete it when the document is saved.
    expect(again.flow.inheritedEntry).toBe(true);
    expect(r.flow.inheritedEntry).toBe(false);
  });

  it("a clean document without a file stores nothing", () => {
    const r = rig();
    expect(r.stored.value).toBeNull();
  });
});

describe("recovery", () => {
  const entry = (id: string, autosavedAt: string, original: "none" | "present" | "missing" = "none") => ({
    id,
    displayName: original === "none" ? "Unbenannt" : "Halter.hcube",
    autosavedAt,
    original,
    savedAt: original === "present" ? "2026-11-27T08:00:00.000Z" : null,
    originalChanged: false,
    size: 100,
  });

  it("no entries: no dialog", async () => {
    const r = rig();
    await r.flow.checkRecovery();
    expect(r.asker.kinds()).toEqual([]);
  });

  it("entries open the dialog, newest first; Verwerfen deletes one, the dialog ends with the last", async () => {
    const r = rig();
    r.bridge.recovery.list.mockResolvedValue({ kind: "listed", entries: [entry("a", "2026-11-27T09:00:00.000Z"), entry("b", "2026-11-27T10:00:00.000Z")] });
    const done = r.flow.checkRecovery();
    await Promise.resolve();
    await Promise.resolve();
    const model = r.asker.recoveries[0]!;
    expect(model.getState().entries.map((e) => e.id)).toEqual(["b", "a"]);
    model.discard("b");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(r.bridge.recovery.discard).toHaveBeenCalledWith("b");
    expect(model.getState().entries.map((e) => e.id)).toEqual(["a"]);
    expect(model.getState().open).toBe(true);
    model.discard("a");
    await done;
    expect(model.getState().open).toBe(false);
  });

  it("Später entscheiden closes and keeps every entry", async () => {
    const r = rig();
    r.bridge.recovery.list.mockResolvedValue({ kind: "listed", entries: [entry("a", "2026-11-27T09:00:00.000Z")] });
    const done = r.flow.checkRecovery();
    await Promise.resolve();
    await Promise.resolve();
    r.asker.recoveries[0]!.later();
    await done;
    expect(r.bridge.recovery.discard).not.toHaveBeenCalled();
  });

  it("restoring opens the document as unsaved, with the entry's id and the original file", async () => {
    const r = rig();
    r.bridge.restoreResults.push({
      kind: "restored",
      id: "a",
      displayName: "Halter.hcube",
      bytes: new Uint8Array([1]),
      original: { token: "tok-o", displayName: "Halter.hcube", displayPath: "C:\\work\\Halter.hcube", lock: "held" },
      originalGone: false,
    });
    r.engine.unpacks.push({ doc: { ...newDoc("00000000-0000-4000-8000-0000000000bb"), settings: { lengthUnit: "cm", lengthDecimals: 3, angleDecimals: 3 } } });
    expect(await r.flow.restoreEntry("a")).toBe("done");
    expect(r.store.isDirty).toBe(true);
    expect(r.store.getSnapshot().settings.lengthUnit).toBe("cm");
    expect(r.flow.getState()).toMatchObject({ token: "tok-o", displayName: "Halter.hcube" });
    expect(r.flow.documentRecoveryId).toBe("a");
    expect(r.autosave.ids).toEqual(["a"]);
    // The entry "a" is on disk already: saving the restored document must delete it (review 1.1, finding 3).
    expect(r.autosave.entryExists).toEqual([true]);
    // Undo cannot make a restored document clean.
    edit(r.store, "mm");
    r.store.undo();
    expect(r.store.isDirty).toBe(true);
  });

  it("a backup that had to be repaired is restored with a notice, again with every such backup", async () => {
    const r = rig();
    for (const again of [1, 2]) {
      r.bridge.restoreResults.push({ kind: "restored", id: "a", displayName: "Unbenannt", bytes: new Uint8Array([again]), original: null, originalGone: true });
      r.engine.unpacks.push({ doc: newDoc(), repaired: true });
      expect(await r.flow.restoreEntry("a")).toBe("done");
      expect(r.notices.getNotices().filter((n) => n.key === "repaired")).toHaveLength(1);
      r.notices.dismiss("repaired");
      r.store.markSaved();
    }
  });

  it("a backup whose surfaces lost pictures is restored with a notice that names them; any other one without", async () => {
    const r = rig(), lost = () => r.notices.getNotices().filter((n) => n.key === "lost-pictures");
    const restore = async (lostSurfaces?: string[]): Promise<void> => {
      r.bridge.restoreResults.push({ kind: "restored", id: "a", displayName: "Unbenannt", bytes: new Uint8Array([1]), original: null, originalGone: true });
      r.engine.unpacks.push({ doc: newDoc(), ...(lostSurfaces ? { lostSurfaces } : {}) });
      expect(await r.flow.restoreEntry("a")).toBe("done");
      r.store.markSaved();
    };
    await restore();
    expect(lost()).toEqual([]);
    await restore(["Eiche", "Mein Foto"]);
    expect(lost()).toMatchObject([{ code: "HC-FILE-021" }]);
    expect(JSON.stringify(lost())).toContain("Eiche, Mein Foto");
    r.notices.dismiss("lost-pictures");
    await restore(Array.from({ length: 200 }, (_, i) => `Fläche ${i}`));
    expect(JSON.stringify(lost())).toContain("Fläche 7, …");
    expect(JSON.stringify(lost())).not.toContain("Fläche 8");
  });

  it("a document without an original comes back as Unbenannt", async () => {
    const r = rig();
    r.bridge.restoreResults.push({ kind: "restored", id: "a", displayName: "Unbenannt", bytes: new Uint8Array([1]), original: null, originalGone: true });
    r.engine.unpacks.push({ doc: newDoc() });
    await r.flow.restoreEntry("a");
    expect(r.flow.getState().token).toBeNull();
    expect(r.flow.name).toBe("Unbenannt");
    expect(r.store.isDirty).toBe(true);
  });

  it("a locked original asks; Abbrechen releases it and restores nothing", async () => {
    const r = rig();
    r.bridge.restoreResults.push({ kind: "locked", id: "a", token: "tok-l", displayName: "Halter.hcube", displayPath: "C:\\work\\Halter.hcube", holder });
    r.asker.lock.push("cancel");
    expect(await r.flow.restoreEntry("a")).toBe("cancelled");
    expect(r.bridge.release).toHaveBeenCalledWith("tok-l");
    expect(r.host.prepared).toBe(0);
  });

  it("Trotzdem öffnen continues with the token and force", async () => {
    const r = rig();
    r.bridge.restoreResults.push(
      { kind: "locked", id: "a", token: "tok-l", displayName: "Halter.hcube", displayPath: "C:\\work\\Halter.hcube", holder },
      { kind: "restored", id: "a", displayName: "Halter.hcube", bytes: new Uint8Array([1]), original: { token: "tok-l", displayName: "Halter.hcube", displayPath: "C:\\work\\Halter.hcube", lock: "held" }, originalGone: false },
    );
    r.engine.unpacks.push({ doc: newDoc() });
    r.asker.lock.push("force");
    expect(await r.flow.restoreEntry("a")).toBe("done");
    expect(r.bridge.recovery.restore.mock.calls[1]![0]).toEqual({ id: "a", token: "tok-l", force: true });
  });

  it("a damaged entry shows its problem and changes nothing; an entry that cannot be restored shows HC-FILE-021", async () => {
    const r = rig();
    r.bridge.restoreResults.push({ kind: "restored", id: "a", displayName: "Unbenannt", bytes: new Uint8Array([1]), original: null, originalGone: false });
    r.engine.unpacks.push(engineError("damaged_project_file", "digest mismatch"));
    expect(await r.flow.restoreEntry("a")).toBe("failed");
    expect(r.asker.problems()).toEqual(["HC-FILE-004"]);

    const s = rig();
    expect(await s.flow.restoreEntry("zzz")).toBe("failed");
    expect(s.asker.problems()).toEqual(["HC-FILE-021"]);
  });

  it("restoring over an unsaved document asks about it first (context restore)", async () => {
    const r = rig();
    edit(r.store);
    r.asker.save.push("cancel");
    expect(await r.flow.restoreEntry("a")).toBe("cancelled");
    expect(r.bridge.recovery.restore).not.toHaveBeenCalled();
    expect(r.asker.asked[0]).toMatchObject({ kind: "save", context: "restore" });
  });

  it("a recovery list that cannot be read shows HC-FILE-021", async () => {
    const r = rig();
    r.bridge.recovery.list.mockResolvedValue({ kind: "error", error: { code: "HC-FILE-021", systemCode: "EACCES", systemText: "denied", path: "" } });
    await r.flow.checkRecovery();
    expect(r.asker.problems()).toEqual(["HC-FILE-021"]);
  });
});

describe("a document that is empty and untouched", () => {
  it("is not dirty and has no file", () => {
    const r = rig();
    expect(r.store.isDirty).toBe(false);
    expect(r.flow.canSave).toBe(true); // a document without a file can be saved
    expect(createEmptyDocument({ rootName: "x" }).timeline).toEqual([]);
  });
});

describe("mesh files", () => {
  const A = { checksum: sum("a"), bytes: new Uint8Array([1]) };
  const B = { checksum: sum("b"), bytes: new Uint8Array([2]) };
  const doc = meshDocument([meshStep("f1", A.checksum), meshStep("f2", B.checksum)]);
  const restored: RecoveryRestoreResult = { kind: "restored", id: "rec-old", bytes: new Uint8Array([7]), displayName: "part.hcube", original: null, originalGone: false };

  it("the files of an opened document are there before the document", async () => {
    const r = rig();
    r.bridge.openResults.push(opened());
    r.engine.unpacks.push({ doc, savedAt: "", writtenBy: "", meshes: [A, B] });
    expect(await r.flow.open()).toBe("done");
    expect([...r.meshes.files.keys()]).toEqual([A.checksum, B.checksum]);
    expect(r.meshes.afterDocument).toBe(false);
  });

  it("after a reload they come from the backup, and what it lacks from the project file", async () => {
    const r = rig({ identity: { file: { token: "tok-1", displayName: "part.hcube", displayPath: "" }, dirty: true, recoveryId: "rec-old" } });
    r.store.load(doc);
    r.bridge.restoreResults.push(restored);
    r.engine.unpacks.push({ doc, savedAt: "", writtenBy: "", meshes: [A] }, { doc, savedAt: "", writtenBy: "", meshes: [A, B] });
    r.bridge.openResults.push(opened("tok-1", "part.hcube"));
    const before = r.store.getSnapshot();
    expect(await r.flow.bringBackMeshes()).toBe(true);
    expect(r.bridge.recovery.restore).toHaveBeenCalledWith({ id: "rec-old", reread: true });
    expect(r.bridge.open).toHaveBeenCalledWith({ token: "tok-1" });
    expect(r.meshes.files.size).toBe(2);
    expect(r.store.getSnapshot()).toBe(before);
    // Nothing is missing now: nothing is read again.
    expect(await r.flow.bringBackMeshes()).toBe(false);
    expect(r.bridge.open).toHaveBeenCalledTimes(1);
  });

  it("a backup that cannot be read is only logged; a document that was never saved has no other source", async () => {
    const r = rig({ identity: { file: { token: null, displayName: "", displayPath: "" }, dirty: true, recoveryId: "rec-old" } });
    r.store.load(doc);
    r.bridge.restoreResults.push(restored);
    r.engine.unpacks.push(new Error("broken"));
    expect(await r.flow.bringBackMeshes()).toBe(false);
    expect(r.logs.some((l) => l.includes("broken"))).toBe(true);
    expect(r.bridge.open).not.toHaveBeenCalled();
    expect(r.asker.asked).toEqual([]);
  });

  it("a document whose mesh file is missing is not saved, and the message names the step", async () => {
    const r = rig();
    edit(r.store);
    r.engine.pack.mockRejectedValueOnce(new MeshFileMissing(["Netz 1"]));
    await r.flow.save();
    expect(r.asker.problems()).toEqual(["HC-FILE-015"]);
    expect(r.bridge.save).not.toHaveBeenCalled();
    expect(r.store.isDirty).toBe(true);
  });
});

describe("reading a project that is to be inserted", () => {
  const source = { displayName: "Teil.hcube", bytes: new Uint8Array([1]) };

  it("gives its document and its kept files and touches nothing that is open", async () => {
    const r = rig();
    edit(r.store);
    const before = r.store.getSnapshot();
    const file = { checksum: "a".repeat(64), bytes: new Uint8Array([2]) };
    r.engine.unpacks.push({ doc: newDoc("00000000-0000-4000-8000-000000000002"), meshes: [file] });
    expect(await r.flow.readProject(source)).toMatchObject({ ok: true, project: { doc: { documentId: "00000000-0000-4000-8000-000000000002" }, files: [file] } });
    expect(r.store.getSnapshot()).toBe(before);
    expect(r.store.isDirty).toBe(true);
    expect(r.host.prepared).toBe(0);
    expect(r.asker.asked).toEqual([]);
  });

  it("asks for the file of a linked part in a dialog for projects only, and has this computer remember its place once it is the file of a part", async () => {
    const r = rig();
    const digest = "d".repeat(64);
    const remember = vi.fn<(request: unknown) => Promise<{ kept: boolean }>>(async () => ({ kept: true }));
    Object.assign(r.bridge, { sources: { remember } });
    r.bridge.openResults.push({ kind: "imported", displayName: "Bein.hcube", bytes: new Uint8Array([1]), source: "5".repeat(32) });
    r.engine.unpacks.push({ doc: newDoc("00000000-0000-4000-8000-000000000003"), digest });
    const told = vi.fn<(component: string, project: unknown) => void>();
    r.flow.onFileOfPart(told);
    const project = await r.flow.pickProject();
    expect(project).toMatchObject({ file: "Bein.hcube", digest, source: "5".repeat(32) });
    expect(remember).not.toHaveBeenCalled();
    project?.isFileOf?.("h7");
    expect(told.mock.calls).toEqual([["h7", project]]);
    const request = r.bridge.open.mock.calls[0]?.[0];
    expect(request).toMatchObject({ projectOnly: true });
    expect(request).not.toHaveProperty("importOnly");
    expect(remember.mock.calls).toEqual([[{ source: "5".repeat(32), document: "00000000-0000-4000-8000-000000000003", digest }]]);
  });

  it("remembers nothing of a file that is no project, and a place that cannot be remembered keeps nobody from the part", async () => {
    const r = rig();
    const remember = vi.fn<() => Promise<{ kept: boolean }>>(() => Promise.reject(new Error("gone")));
    Object.assign(r.bridge, { sources: { remember } });
    const picked = { kind: "imported" as const, displayName: "Bein.hcube", bytes: new Uint8Array([1]), source: "5".repeat(32) };
    r.bridge.openResults.push(picked, picked);
    r.engine.unpacks.push(engineError("not_a_project_file", "no manifest"), { doc: newDoc("00000000-0000-4000-8000-000000000003") });
    expect(await r.flow.pickProject()).toBeNull();
    expect(remember).not.toHaveBeenCalled();
    const project = await r.flow.pickProject();
    expect(project).toMatchObject({ file: "Bein.hcube" });
    expect(() => project?.isFileOf?.("h7")).not.toThrow();
    expect(remember).toHaveBeenCalledTimes(1);
  });

  it("says what is wrong with the file the way opening it does", async () => {
    const r = rig();
    for (const [error, code] of [
      [engineError("not_a_project_file", "no manifest"), "HC-FILE-003"],
      [engineError("newer_format", "format 9", { fileFormat: 9 }), "HC-FILE-005"],
    ] as const) {
      r.engine.unpacks.push(error);
      expect(await r.flow.readProject(source)).toMatchObject({ ok: false, problem: { code, name: "Teil.hcube" } });
    }
    expect(r.asker.asked).toEqual([]);
  });
});
