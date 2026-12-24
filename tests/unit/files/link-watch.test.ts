// Whether the files of linked parts have a newer state (files/link-watch.ts): when the program looks by itself and when not, what each find means for the part, getting
// new states one by one and all together, and what stands in the project about the places of the files.
import { describe, expect, it, vi } from "vitest";
import { directLinks, linkOf } from "../../../app/src/document/links.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { whenShown, type ShownModel } from "../../../app/src/files/host.ts";
import { foldersElsewhere, writtenPlace } from "../../../app/src/files/link-place.ts";
import { LINK_COMMANDS, type KnownStep, type OpenFileStep, type TakeOverStep } from "../../../app/src/files/link-types.ts";
import { LOOK_EVERY_MS, type TakeOverQuestion } from "../../../app/src/files/link-watch.ts";
import type { SourcesBridge } from "../../../app/src/files/source-types.ts";
import { hostDocument, partFile } from "../../fixtures/links/linked-document.ts";
import { newer, withStep } from "../../fixtures/links/source.ts";
import { okResult, undoDepth } from "../commands/helpers.ts";
import { BEIN, PROJECT, settled, world } from "./link-world.ts";

const file = partFile();
const changed = newer(file, (d) => withStep(d, "f13", { name: "Anders" }));
/** Another state of the file in which nothing of the part is different: only a view was saved. */
const viewSaved: HalfCubeDocument = { ...file, views: [{ id: "v500", name: "Vorne", pose: { position: { x: 0, y: -100, z: 0 }, target: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 } } }] } as unknown as HalfCubeDocument;

type World = ReturnType<typeof world>;
const stateOf = (w: World, component: string) => w.watch.getState().parts.get(component);
const folderOf = (w: World, component: string) => linkOf(w.store.getSnapshot(), component)?.folder;

/** A saved project with a part from Bein.hcube, opened again. */
async function opened(): Promise<World & { part: string }> {
  const w = world();
  await w.put(PROJECT, hostDocument());
  await w.put(BEIN, file);
  await w.open(PROJECT);
  const part = await w.insert(BEIN);
  expect(await w.flow.save()).toBe("done");
  await w.open(PROJECT);
  w.looks.length = 0;
  return { ...w, part };
}

describe("looking by itself", () => {
  it("waits for the first picture, and the same file is up to date without being read", async () => {
    const w = await opened();
    expect(w.looks).toEqual([]);
    expect(stateOf(w, w.part)).toEqual({ component: w.part, file: "Bein.hcube", folder: "../Teile", state: "unseen", why: "notYet" });
    w.disk.touched.length = 0;
    await w.picture();
    expect(w.looks).toMatchObject([{ asked: false, links: [{ document: file.documentId, file: "Bein.hcube", folder: "../Teile" }] }]);
    expect(stateOf(w, w.part)).toMatchObject({ state: "current", at: w.clock.now });
    expect(w.disk.touched.some((t) => t.startsWith("open"))).toBe(false);
    expect(w.store.isDirty).toBe(false);
  });

  it("a document without linked parts asks for nothing, and tells nobody anything", async () => {
    const w = world();
    const told = vi.fn<() => void>();
    w.watch.subscribe(told);
    await w.put(PROJECT, hostDocument());
    await w.open(PROJECT);
    await w.picture();
    w.watch.focused();
    expect(await w.watch.look()).toBe("nothing");
    expect(w.looks).toEqual([]);
    expect(told.mock.calls.length).toBeLessThanOrEqual(2); // only that the click is being answered
  });

  it("finds a newer state, and undoing the take-over brings the hint back without another look", async () => {
    const w = await opened();
    await w.put(BEIN, changed, 2000);
    await w.picture();
    expect(stateOf(w, w.part)).toMatchObject({ state: "newer", modifiedAt: 2000 });
    expect(w.watch.getState()).toMatchObject({ newer: [w.part], missing: [], toAsk: [], looking: false });
    const step = okResult<Extract<TakeOverStep, { kind: "ready" }>>(await w.commands.run(LINK_COMMANDS.takeOver, { component: w.part, known: true }, { source: "ui" }));
    expect(step.report).toMatchObject({ state: "newer", file: "Bein.hcube" });
    expect(step.accept()).toEqual({ kind: "done", component: w.part });
    expect(stateOf(w, w.part)).toMatchObject({ state: "current" });
    w.store.undo();
    expect(w.watch.getState().newer).toEqual([w.part]);
    w.store.redo();
    expect(w.watch.getState().newer).toEqual([]);
    expect(w.looks).toHaveLength(1);
    expect(w.asker.asked).toEqual([]);
  });

  it("a storm of focus events makes one look, and the next one only after half a minute", async () => {
    const w = await opened();
    w.watch.focused(); // not on the screen yet
    expect(w.looks).toHaveLength(0);
    await w.picture();
    for (let i = 0; i < 200; i++) w.watch.focused();
    await settled();
    expect(w.looks).toHaveLength(1);
    w.clock.now += LOOK_EVERY_MS - 1;
    w.watch.focused();
    await settled();
    expect(w.looks).toHaveLength(1);
    w.clock.now += 1;
    for (let i = 0; i < 200; i++) w.watch.focused();
    await settled();
    expect(w.looks).toHaveLength(2);
  });

  it("a look that hangs is not joined by a second one, and an answer for another document counts for nothing", async () => {
    const w = await opened();
    await w.put(BEIN, changed, 2000);
    let answer: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (answer = resolve));
    const asked = vi.fn<SourcesBridge["look"]>(async (request) => {
      const found = await w.files.look(1, PROJECT, request);
      await gate;
      return found;
    });
    w.sources.look = asked;
    const remember = vi.spyOn(w.sources, "remember");
    await w.picture();
    w.clock.now += 10 * LOOK_EVERY_MS;
    w.watch.focused();
    const click = w.watch.look();
    expect(w.watch.look()).toBe(click);
    expect(w.watch.getState().looking).toBe(true);
    expect(asked).toHaveBeenCalledTimes(1);
    await w.put("C:\\Work\\Anderes.hcube", { ...hostDocument(), documentId: "doc-anderes" });
    await w.open("C:\\Work\\Anderes.hcube");
    expect(w.watch.getState()).toMatchObject({ looking: false, newer: [] });
    answer();
    expect(await click).toBe("replaced");
    await settled();
    expect(w.watch.getState().parts.size).toBe(0);
    expect(remember).not.toHaveBeenCalled();
    expect(w.logs).toEqual([]);
  });

  it("a main process that does not answer takes nothing away", async () => {
    const w = await opened();
    w.sources.look = () => Promise.reject(new Error("gone"));
    await w.picture();
    expect(stateOf(w, w.part)).toMatchObject({ state: "unseen", why: "notYet" });
    expect(await w.watch.look()).toBe("failed");
    expect(w.watch.getState().looking).toBe(false);
    expect(w.logs.join()).not.toMatch(/Bein|Teile\b.*\.hcube/);
  });
});

describe("what a look can find", () => {
  it.each([
    ["missing", (w: World) => w.disk.remove(BEIN), { state: "missing" }],
    ["a start that is no project", (w: World) => void w.disk.put(BEIN, "PK\u0003\u0004 and then something else entirely, longer than a header", 9), { state: "damaged" }],
    ["an empty file", (w: World) => void w.disk.put(BEIN, "", 9), { state: "damaged" }],
    ["another project under the name", (w: World) => w.put(BEIN, { ...file, documentId: "doc-fremd" }, 9), { state: "otherProject" }],
  ])("%s", async (_what, change, expected) => {
    const w = await opened();
    await Promise.resolve(change(w));
    await w.picture();
    expect(stateOf(w, w.part)).toMatchObject(expected);
    expect(w.watch.getState().newer).toEqual([]);
    expect(w.store.isDirty).toBe(false);
  });

  it("a drive that does not answer: the part says so after the time limit, and the next focus finds it again", async () => {
    vi.useFakeTimers();
    try {
      const w = world();
      await w.put(PROJECT, hostDocument());
      await w.put("D:\\Teile\\Bein.hcube", file);
      await w.open(PROJECT);
      w.chosen.push("D:\\Teile\\Bein.hcube");
      const { component } = okResult<{ component: string }>(await w.commands.run(LINK_COMMANDS.insert, { name: "Bein" }));
      await w.flow.save();
      await w.open(PROJECT);
      w.disk.hanging.add("D:\\");
      const shown = w.picture();
      await vi.advanceTimersByTimeAsync(3000);
      await shown;
      expect(stateOf(w, component)).toMatchObject({ state: "unreachable" });
      w.disk.wake();
      w.clock.now += LOOK_EVERY_MS;
      await vi.advanceTimersByTimeAsync(1);
      w.watch.focused();
      await vi.advanceTimersByTimeAsync(3000);
      expect(stateOf(w, component)).toMatchObject({ state: "current" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("a place the program does not go to by itself keeps what the user saw there", async () => {
    const w = world();
    const share = "\\\\nas\\cad\\Teile\\Bein.hcube";
    await w.put(PROJECT, hostDocument());
    await w.put(share, file);
    await w.open(PROJECT);
    const part = await w.insert(share);
    await w.flow.save();
    await w.open(PROJECT);
    await w.picture();
    expect(stateOf(w, part)).toMatchObject({ state: "unseen", why: "network" });
    expect(w.watch.getState().toAsk).toEqual([part]);
    await w.put(share, changed, 2000);
    expect(await w.watch.look()).toBe("done");
    expect(w.watch.getState()).toMatchObject({ newer: [part], toAsk: [] });
    w.clock.now += LOOK_EVERY_MS;
    w.watch.focused();
    await settled();
    expect(w.looks.at(-1)).toMatchObject({ asked: false });
    expect(stateOf(w, part)).toMatchObject({ state: "newer" });
    // Nor does a look the main process saw no click for: it is answered like one the program makes by itself.
    w.time.now += 60_000;
    expect(await w.bare.look()).toBe("done");
    expect(w.looks.at(-1)).toMatchObject({ asked: true });
    expect(stateOf(w, part)).toMatchObject({ state: "newer" });
  });

  it("a project copied to another computer: one click confirms all places, and from then on the program looks by itself", async () => {
    const first = await opened();
    const project = await first.documentAt(PROJECT);
    const w = world();
    await w.put("D:\\Kopie\\Regal\\Regal.hcube", project);
    await w.put("D:\\Kopie\\Teile\\Bein.hcube", changed);
    await w.open("D:\\Kopie\\Regal\\Regal.hcube");
    w.disk.touched.length = 0;
    await w.picture();
    expect(w.disk.touched).toEqual([]);
    expect(stateOf(w, first.part)).toMatchObject({ state: "unseen", why: "unconfirmed", folder: "../Teile" });
    expect(await w.watch.look()).toBe("done");
    expect(w.looks.at(-1)).toMatchObject({ asked: true });
    expect(w.watch.getState().newer).toEqual([first.part]);
    await settled();
    await w.open("D:\\Kopie\\Regal\\Regal.hcube");
    await w.picture();
    expect(w.watch.getState().newer).toEqual([first.part]);
    expect(w.store.isDirty).toBe(false);
  });
});

describe("getting a new state", () => {
  const takeKnown = async (w: World, component: string) => okResult<KnownStep>(await w.commands.run(LINK_COMMANDS.takeOver, { component, known: true }, { source: "ui" }));

  it("only a view was saved: nothing of the part is different, and the digest is brought up to date", async () => {
    const w = await opened();
    const digest = await w.put(BEIN, viewSaved, 2000);
    await w.picture();
    expect(w.watch.getState().newer).toEqual([w.part]);
    const decide = vi.fn<() => Promise<"accept">>(async () => "accept");
    expect(await w.watch.takeOverAll(decide)).toEqual({ taken: [], unchanged: [w.part], left: [], failed: [], stopped: null });
    expect(decide).not.toHaveBeenCalled();
    expect(linkOf(w.store.getSnapshot(), w.part)).toMatchObject({ digest, folder: "../Teile" });
    expect(w.watch.getState().newer).toEqual([]);
    expect(undoDepth(w.store)).toBe(1);
  });

  it("looks for the file first when it was not seen yet, and says why it cannot be had", async () => {
    const w = await opened();
    await w.put(BEIN, changed, 2000);
    const step = await takeKnown(w, w.part);
    expect(step).toMatchObject({ kind: "ready", report: { state: "newer" } });
    if (step.kind === "ready") step.cancel();
    w.disk.remove(BEIN);
    await w.watch.look();
    expect(await takeKnown(w, w.part)).toMatchObject({ kind: "noFile", file: { component: w.part, state: "missing", file: "Bein.hcube" } });
    expect(w.asker.asked).toEqual([]);
    expect(await takeKnown(w, "h1")).toMatchObject({ kind: "refused", refusal: { reason: "not_linked" } });
  });

  it("a file that is gone between the look and the click: the reason is shown, and the part says it from then on", async () => {
    const w = await opened();
    await w.put(BEIN, changed, 2000);
    await w.picture();
    w.disk.remove(BEIN);
    expect(await takeKnown(w, w.part)).toEqual({ kind: "cancelled" });
    expect(w.asker.asked).toMatchObject([{ kind: "problem", problem: { code: "HC-FILE-001", name: "Bein.hcube", systemCode: "ENOENT" } }]);
    expect(stateOf(w, w.part)).toMatchObject({ state: "missing" });
    expect(w.store.isDirty).toBe(false);
  });

  it("a moved and renamed file is found in the dialog: the link names it from then on, also when its state is the same", async () => {
    const w = await opened();
    w.disk.remove(BEIN);
    await w.put("C:\\Work\\Regal\\Fuß.hcube", file, 1000);
    await w.picture();
    expect(w.watch.getState().missing).toEqual([w.part]);
    w.chosen.push("C:\\Work\\Regal\\Fuß.hcube");
    const step = okResult<Extract<TakeOverStep, { kind: "ready" }>>(await w.commands.run(LINK_COMMANDS.takeOver, { component: w.part }, { source: "ui" }));
    expect(step.report).toMatchObject({ state: "sameContent", file: "Fuß.hcube", formerFile: "Bein.hcube" });
    step.accept();
    expect(linkOf(w.store.getSnapshot(), w.part)).toMatchObject({ file: "Fuß.hcube" });
    expect(folderOf(w, w.part)).toBeUndefined();
    expect(stateOf(w, w.part)).toMatchObject({ state: "current" });
    expect(w.store.isDirty).toBe(true);
    expect(undoDepth(w.store)).toBe(1);
  });
});

describe("files of the same name in different places", () => {
  const NEXT = "C:\\Work\\Regal\\Bein.hcube";
  const BACKUP = "D:\\Sicherung\\Bein.hcube";
  const FAR = "D:\\Teile\\Bein.hcube";
  const takeOver = async (w: World, component: string, known = true) =>
    okResult<KnownStep>(await w.commands.run(LINK_COMMANDS.takeOver, known ? { component, known } : { component }, { source: "ui" }));
  /** This computer tells the places it remembers apart by when they were seen. */
  const later = (w: World): void => void (w.system.clock = new Date(w.system.clock.getTime() + LOOK_EVERY_MS));
  /** Reads a file the way the import window does. */
  const view = async (w: World, path: string) => {
    later(w);
    w.chosen.push(path);
    const read = await w.flow.readProject((await w.flow.pickImport())!);
    await settled();
    if (!read.ok) throw new Error(read.problem.code);
    return read.project;
  };
  const lookAgain = async (w: World): Promise<void> => {
    w.clock.now += LOOK_EVERY_MS;
    later(w);
    w.watch.focused();
    await settled();
  };
  /** A project with a part from this file, opened again; a copy of it in another state lies in the backup. */
  const from = async (path: string, project: string | null = PROJECT): Promise<World & { part: string }> => {
    const w = world();
    await w.put(PROJECT, hostDocument());
    await w.put(path, file);
    await w.put(BACKUP, changed, 5000);
    if (project === null) w.store.load(hostDocument());
    else await w.open(project);
    const part = await w.insert(path);
    if (project !== null) {
      await w.flow.save();
      await w.open(project);
    }
    await w.picture();
    expect(stateOf(w, part)).toMatchObject({ state: "current" });
    return { ...w, part };
  };

  it.each([
    ["next to the project", NEXT, PROJECT],
    ["on another drive", FAR, PROJECT],
    ["for a project that was never saved", FAR, null],
  ])("looking at a copy in the import window says nothing about a part from a file %s", async (_where, path, project) => {
    const w = await from(path, project);
    expect((await view(w, BACKUP)).place).toMatchObject({ kind: "nameOnly" });
    expect(stateOf(w, w.part)).toMatchObject({ state: "current" });
    expect(await takeOver(w, w.part)).toMatchObject({ kind: "same" });
    // Nor does this computer take the copy for the file of the part from then on.
    await lookAgain(w);
    expect(stateOf(w, w.part)).toMatchObject({ state: "current" });
    expect(await w.watch.look()).toBe("done");
    expect(stateOf(w, w.part)).toMatchObject({ state: "current" });
  });

  it("the file next to the project says nothing about a part from another drive", async () => {
    const w = await from(FAR);
    await w.put(NEXT, changed, 5000);
    expect((await view(w, NEXT)).place).toEqual({ kind: "same" });
    expect(stateOf(w, w.part)).toMatchObject({ state: "current" });
    await lookAgain(w);
    expect(stateOf(w, w.part)).toMatchObject({ state: "current" });
  });

  it("a folder in the link names one place, so a file read there tells about the part at once", async () => {
    const w = await from(BEIN);
    await w.put(BEIN, changed, 6000);
    expect((await view(w, BEIN)).place).toEqual({ kind: "folder", folder: "../Teile" });
    expect(stateOf(w, w.part)).toMatchObject({ state: "newer" });
  });

  it("a copy chosen for the part is its file once it was taken over, and not when the user left it at that", async () => {
    const w = await from(FAR);
    w.chosen.push(BACKUP);
    const left = await takeOver(w, w.part, false);
    expect(left).toMatchObject({ kind: "ready", report: { state: "newer" } });
    if (left.kind === "ready") left.cancel();
    await lookAgain(w);
    expect(stateOf(w, w.part)).toMatchObject({ state: "current" });
    w.chosen.push(BACKUP);
    const taken = await takeOver(w, w.part, false);
    expect(taken.kind === "ready" && taken.accept()).toMatchObject({ kind: "done" });
    expect(stateOf(w, w.part)).toMatchObject({ state: "current" });
    await lookAgain(w);
    expect(stateOf(w, w.part)).toMatchObject({ state: "current" });
    await w.put(BACKUP, viewSaved, 9000);
    await lookAgain(w);
    expect(stateOf(w, w.part)).toMatchObject({ state: "newer", modifiedAt: 9000 });
  });

  it("a file that is gone is found elsewhere under the same name and in the same state: the part knows it from then on", async () => {
    const w = await from(FAR);
    w.disk.remove(FAR);
    await lookAgain(w);
    expect(stateOf(w, w.part)).toMatchObject({ state: "missing" });
    await w.put(BACKUP, file, 5000);
    w.chosen.push(BACKUP);
    expect(await takeOver(w, w.part, false)).toMatchObject({ kind: "same" });
    expect(stateOf(w, w.part)).toMatchObject({ state: "current" });
    await settled();
    await lookAgain(w);
    expect(stateOf(w, w.part)).toMatchObject({ state: "current" });
    expect(w.store.isDirty).toBe(false);
  });
});

describe("opening the file of a part", () => {
  const openFile = async (w: World, component: string) => okResult<OpenFileStep>(await w.commands.run(LINK_COMMANDS.openFile, { component }, { source: "ui" }));
  const change = (w: World): void => void w.store.commit((d) => ({ ...d, settings: { ...d.settings, lengthUnit: "cm" } }));
  const unit = async (w: World) => (await w.documentAt(PROJECT)).settings.lengthUnit;
  const here = (w: World) => w.store.getSnapshot().documentId;

  it("takes the place of the open document, in the state it has now, and the page learns its name only", async () => {
    const w = await opened();
    await w.put(BEIN, changed, 2000);
    const before = w.flow.getState().token;
    expect(await openFile(w, w.part)).toEqual({ kind: "opened" });
    expect(w.store.getSnapshot()).toMatchObject({ documentId: file.documentId, timeline: changed.timeline });
    expect(w.flow.getState()).toMatchObject({ displayName: "Bein.hcube", displayPath: "Bein.hcube", token: expect.any(String) });
    expect(w.release).toHaveBeenCalledWith(before);
    expect([w.store.isDirty, w.asker.asked, w.chosen]).toEqual([false, [], []]);
    expect(w.looks.at(-1)).toMatchObject({ asked: true, links: [{ file: "Bein.hcube" }] });
  });

  it.each([
    ["cancel", { kind: "cancelled" }, "doc-tisch", "mm"],
    ["discard", { kind: "opened" }, "doc-bein", "mm"],
    ["save", { kind: "opened" }, "doc-bein", "cm"],
  ] as const)("asks about unsaved changes first: %s", async (answer, step, document, saved) => {
    const w = await opened();
    change(w);
    w.asker.save.push(answer);
    expect(await openFile(w, w.part)).toEqual(step);
    expect(w.asker.asked).toMatchObject([{ kind: "save", context: "open", name: "Regal.hcube" }]);
    expect([here(w), await unit(w), w.store.isDirty]).toEqual([document, saved, answer === "cancel"]);
  });

  it("a save that fails, or whose dialog is cancelled, keeps the document", async () => {
    const w = await opened();
    change(w);
    w.failSave.at = w.saves.mock.calls.length + 1;
    w.asker.save.push("save");
    expect(await openFile(w, w.part)).toEqual({ kind: "cancelled" });
    expect([here(w), w.store.isDirty, w.asker.problems()]).toEqual(["doc-tisch", true, ["HC-FILE-011"]]);
  });

  it("a file somebody else has open: cancelled it is let go, and forced it opens", async () => {
    const w = await opened();
    w.locked.add(BEIN);
    w.asker.lock.push("cancel");
    expect(await openFile(w, w.part)).toEqual({ kind: "cancelled" });
    expect(w.asker.asked).toMatchObject([{ kind: "lock", action: "open", name: "Bein.hcube", path: "Bein.hcube" }]);
    expect(here(w)).toBe("doc-tisch");
    expect(w.release).toHaveBeenCalledTimes(1);
    w.asker.lock.push("force");
    expect(await openFile(w, w.part)).toEqual({ kind: "opened" });
    expect(here(w)).toBe("doc-bein");
  });

  const instead: [string, (w: World) => unknown, object][] = [
    ["it is gone", (w) => w.disk.remove(BEIN), { state: "missing" }],
    ["another project lies there", (w) => w.put(BEIN, { ...file, documentId: "doc-fremd" }, 9), { state: "otherProject" }],
    ["it is no project any more", (w) => w.disk.put(BEIN, "PK\u0003\u0004 something else entirely, and longer than a header", 9), { state: "damaged" }],
    ["a link stands on the way", (w) => w.disk.link("C:\\Work\\Teile"), { state: "refused", why: "link" }],
  ];

  it.each(instead)("%s: the answer is the state of the part, before any question", async (_what, happens, state) => {
    const w = await opened();
    change(w);
    await Promise.resolve(happens(w));
    expect(await openFile(w, w.part)).toMatchObject({ kind: "noFile", file: { component: w.part, file: "Bein.hcube", ...state } });
    expect(stateOf(w, w.part)).toMatchObject(state);
    expect([here(w), w.store.isDirty, w.asker.asked]).toEqual(["doc-tisch", true, []]);
  });

  it.each(instead)("%s while the question is open: the same answer, and nothing is lost", async (_what, happens, state) => {
    const w = await opened();
    change(w);
    const ask = vi.spyOn(w.asker, "ask").mockImplementationOnce((async () => {
      await Promise.resolve(happens(w));
      return "discard";
    }) as never);
    expect(await openFile(w, w.part)).toMatchObject({ kind: "noFile", file: state });
    expect(ask).toHaveBeenCalledTimes(1);
    expect([here(w), w.store.isDirty, w.flow.getState().displayName]).toEqual(["doc-tisch", true, "Regal.hcube"]);
  });

  it("a project from elsewhere: the click confirms the place it names, and without one there is only the dialog", async () => {
    const first = await opened();
    const w = world();
    await w.put("D:\\Kopie\\Regal\\Regal.hcube", await first.documentAt(PROJECT));
    await w.open("D:\\Kopie\\Regal\\Regal.hcube");
    expect(await openFile(w, first.part)).toMatchObject({ kind: "noFile", file: { state: "missing" } });
    await w.put("D:\\Kopie\\Teile\\Bein.hcube", file);
    expect(await openFile(w, first.part)).toEqual({ kind: "opened" });
  });

  it("what is wrong with a file that is there is shown", async () => {
    const w = await opened();
    vi.spyOn(w.sources, "open").mockResolvedValue({ kind: "error", error: { code: "HC-FILE-002", systemCode: "", systemText: "", path: "", size: 2, maxSize: 1 } });
    expect(await openFile(w, w.part)).toEqual({ kind: "failed" });
    expect(w.asker.asked).toMatchObject([{ kind: "problem", problem: { code: "HC-FILE-002", name: "Bein.hcube" } }]);
    expect(here(w)).toBe("doc-tisch");
  });

  it("does nothing when another document was opened meanwhile, and twice in a row it opens once", async () => {
    const w = await opened();
    const open = vi.spyOn(w.sources, "open");
    w.chosen.push(PROJECT);
    const [other, late] = await Promise.all([w.flow.open(), openFile(w, w.part)]);
    expect([other, late]).toEqual(["done", { kind: "cancelled" }]);
    expect(open).not.toHaveBeenCalled();
    const both = await Promise.all([w.watch.openFile(w.part), w.watch.openFile(w.part)]);
    expect(both).toEqual([{ kind: "opened" }, { kind: "cancelled" }]);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("is for parts this document links itself, and not there where the program cannot look", async () => {
    const w = await opened();
    expect(await openFile(w, "h1")).toEqual({ kind: "refused", refusal: { reason: "not_linked", component: "h1" } });
    const never = () => Promise.reject(new Error("not asked for"));
    w.commands.workspace.provideFiles({ newDocument: never, open: never, save: never, saveAs: never, importFile: never, pickProject: never });
    expect(await w.commands.run(LINK_COMMANDS.openFile, { component: w.part })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "needs_file_service" } } });
  });
});

describe("ten parts", () => {
  const paths = Array.from({ length: 10 }, (_, i) => `C:\\Work\\Teile\\Teil ${i}.hcube`);
  const docOf = (i: number): HalfCubeDocument => ({ ...file, documentId: `doc-teil-${i}` });

  async function ten(): Promise<World & { parts: string[] }> {
    const w = world();
    await w.put(PROJECT, hostDocument());
    for (const [i, path] of paths.entries()) await w.put(path, docOf(i));
    await w.open(PROJECT);
    const parts: string[] = [];
    for (const path of paths) parts.push(await w.insert(path));
    await w.flow.save();
    await w.open(PROJECT);
    for (const [i, path] of paths.entries()) await w.put(path, newer(docOf(i), (d) => (i === 3 ? { ...d, nextId: d.nextId } : withStep(d, "f13", { name: `Neu ${i}` }))), 2000);
    w.looks.length = 0;
    await w.picture();
    return { ...w, parts };
  }

  it("are looked at with one request and taken over one after another, each with its list and its undo step", async () => {
    const w = await ten();
    expect(w.looks).toHaveLength(1);
    expect(w.watch.getState().newer).toEqual(w.parts);
    const before = w.store.getSnapshot();
    const asked: TakeOverQuestion[] = [];
    const result = await w.watch.takeOverAll(async (question) => {
      asked.push(question);
      // While the list is open nothing else takes the model.
      expect(w.commands.workspace.claimDialog("extrude")).toBeNull();
      return question.component === w.parts[5] ? "leave" : "accept";
    });
    expect(result).toEqual({ taken: w.parts.filter((_, i) => i !== 3 && i !== 5), unchanged: [w.parts[3]], left: [w.parts[5]], failed: [], stopped: null });
    expect(asked.map((q) => [q.component, q.number, q.count])).toEqual(w.parts.flatMap((p, i) => (i === 3 ? [] : [[p, i + 1, 10]])));
    expect(w.watch.getState().newer).toEqual([w.parts[5]]);
    expect(undoDepth(w.store)).toBe(9);
    for (let i = 0; i < 9; i++) w.store.undo();
    expect(w.store.getSnapshot()).toBe(before);
    expect(w.commands.workspace.claimBlock).toBeNull();
  }, 20_000);

  it("are all fetched with the one click, however long each of them takes; a part whose file went away is named", async () => {
    const w = await ten();
    w.disk.remove(paths[2]!);
    w.click();
    const result = await w.bare.takeOverAll(async () => {
      // The program is busy with every part for half a minute, and nobody touches anything.
      w.time.now += 30_000;
      return "accept";
    });
    expect(result).toMatchObject({ taken: w.parts.filter((_, i) => i !== 2 && i !== 3), unchanged: [w.parts[3]], failed: [{ component: w.parts[2], reason: { kind: "noFile", file: { state: "missing" } } }], stopped: null });
  }, 20_000);

  it("stop when the user has enough, when another document comes, and when the model is taken", async () => {
    const w = await ten();
    expect(await w.watch.takeOverAll(async ({ number }) => (number === 2 ? "stop" : "accept"))).toMatchObject({ taken: [w.parts[0]], left: [w.parts[1]], stopped: "user" });
    const release = w.commands.workspace.claimDialog("extrude")!;
    expect(await w.watch.takeOverAll(async () => "accept")).toMatchObject({ taken: [], stopped: "busy" });
    release();
    w.asker.save.push("discard");
    const result = await w.watch.takeOverAll(async () => {
      await w.open(PROJECT);
      return "accept";
    });
    expect(result).toMatchObject({ taken: [], stopped: "replaced" });
    expect(w.store.isDirty).toBe(false);
  }, 20_000);

  it("end when the user says so while a file is read, also when nothing of the parts is different and there is no list to answer", async () => {
    const w = await ten();
    for (const [i, path] of paths.entries()) await w.put(path, { ...viewSaved, documentId: `doc-teil-${i}` }, 3000);
    await w.watch.look();
    const decide = vi.fn<() => Promise<"accept">>(async () => "accept");
    const real = w.sources.read.bind(w.sources);
    let stop = false;
    let reads = 0;
    const read = vi.spyOn(w.sources, "read").mockImplementation(async (source) => {
      if (++reads === 3) stop = true;
      return real(source);
    });
    const before = undoDepth(w.store);
    expect(await w.watch.takeOverAll(decide, () => stop)).toEqual({ taken: [], unchanged: w.parts.slice(0, 2), left: [w.parts[2]], failed: [], stopped: "user" });
    expect([read.mock.calls.length, undoDepth(w.store) - before, decide.mock.calls.length]).toEqual([3, 2, 0]);
    expect(w.watch.getState().newer).toEqual(w.parts.slice(2));
    expect(w.commands.workspace.claimBlock).toBeNull();
    // Before the first part, and while the last one is brought up to date.
    expect(await w.watch.takeOverAll(decide, () => true)).toEqual({ taken: [], unchanged: [], left: [], failed: [], stopped: "user" });
    stop = false;
    w.store.subscribe(() => (stop = w.watch.getState().newer.length === 0));
    expect(await w.watch.takeOverAll(decide, () => stop)).toMatchObject({ unchanged: w.parts.slice(2), left: [], stopped: "user" });
  }, 20_000);

  it("a new state that is built when the user ends it is not shown any more", async () => {
    const w = await ten();
    let stop = false;
    const run = w.commands.run.bind(w.commands);
    vi.spyOn(w.commands, "run").mockImplementation(async (...args: Parameters<typeof run>) => {
      const answer = await run(...args);
      stop = true;
      return answer;
    });
    const decide = vi.fn<() => Promise<"accept">>(async () => "accept");
    const before = w.store.getSnapshot();
    expect(await w.watch.takeOverAll(decide, () => stop)).toMatchObject({ taken: [], left: [w.parts[0]], stopped: "user" });
    expect(decide).not.toHaveBeenCalled();
    expect(w.store.getSnapshot()).toBe(before);
  }, 20_000);

  it("makes a list again when the document was changed while it was open", async () => {
    const w = await ten();
    let times = 0;
    const result = await w.watch.takeOverAll(async ({ number }) => {
      if (number > 1) return "stop";
      if (++times === 1) w.store.commit((d) => ({ ...d, settings: { ...d.settings, lengthUnit: "cm" } }));
      return "accept";
    });
    expect(times).toBe(2);
    expect(result).toMatchObject({ taken: [w.parts[0]], stopped: "user" });
  }, 20_000);

  it("several parts from one file read it once", async () => {
    const w = world();
    await w.put(PROJECT, hostDocument());
    await w.put(BEIN, file);
    await w.open(PROJECT);
    for (let i = 0; i < 4; i++) await w.insert(BEIN, `Bein ${i}`);
    await w.flow.save();
    await w.put(BEIN, changed, 2000);
    await w.watch.look();
    expect(w.looks.at(-1)?.links).toHaveLength(1);
    const read = vi.spyOn(w.sources, "read");
    expect((await w.watch.takeOverAll(async () => "accept")).taken).toHaveLength(4);
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe("the folder in the project", () => {
  it("is known before linking, stands in the document from the start and in the file it is saved to", async () => {
    const w = world();
    await w.put(PROJECT, hostDocument());
    await w.put(BEIN, file);
    await w.open(PROJECT);
    w.chosen.push(BEIN);
    expect(writtenPlace((await w.flow.pickProject())!)).toEqual({ file: "Bein.hcube", folder: "../Teile", why: "near" });
    const part = await w.insert(BEIN);
    expect(folderOf(w, part)).toBe("../Teile");
    expect(stateOf(w, part)).toMatchObject({ state: "current" });
    await w.flow.save();
    expect(w.saves).toHaveBeenCalledTimes(1);
    expect(linkOf(await w.documentAt(PROJECT), part)?.folder).toBe("../Teile");
  });

  it.each([
    [{ kind: "same" }, { why: "same" }],
    [{ kind: "nameOnly", why: "unsaved" }, { why: "later" }],
    [{ kind: "nameOnly", why: "private" }, { why: "private" }],
    [{ kind: "nameOnly", why: "elsewhere" }, { why: "elsewhere" }],
    [{ kind: "nameOnly", why: "tooFar" }, { why: "tooFar" }],
    [undefined, { why: "unknown" }],
  ] as const)("says for %j what will be written", (place, expected) => {
    expect(writtenPlace({ file: "Bein.hcube", ...(place ? { place } : {}) })).toEqual({ file: "Bein.hcube", ...expected });
  });

  it("comes with the first save, without an undo step and without leaving the document changed", async () => {
    const w = world();
    await w.put(BEIN, file);
    w.store.load(hostDocument());
    const part = await w.insert(BEIN);
    w.store.commit((d) => ({ ...d, settings: { ...d.settings, lengthUnit: "cm" } }));
    expect(folderOf(w, part)).toBeUndefined();
    await w.saveAs(PROJECT);
    expect(folderOf(w, part)).toBe("../Teile");
    expect(linkOf(await w.documentAt(PROJECT), part)?.folder).toBe("../Teile");
    expect(w.store.isDirty).toBe(false);
    expect(stateOf(w, part)).toMatchObject({ state: "current" });
    expect(undoDepth(w.store)).toBe(2);
    // Every state of the history has it, and coming back to the saved one is clean.
    w.store.undo();
    expect(folderOf(w, part)).toBe("../Teile");
    expect(w.store.isDirty).toBe(true);
    w.store.redo();
    expect(w.store.isDirty).toBe(false);
    expect(await w.documentAt(PROJECT)).toEqual(w.store.snapshotToWrite());
  });

  it("follows a save in another place: told anew, only the name where it would be private or far, and written once more only when it is different", async () => {
    const w = await opened();
    w.saves.mockClear();
    await w.saveAs("C:\\Work\\Teile\\Regal.hcube");
    expect(folderOf(w, w.part)).toBeUndefined();
    expect(w.saves).toHaveBeenCalledTimes(2);
    await w.saveAs("C:\\Work\\Teile\\Regal 2.hcube");
    expect(w.saves).toHaveBeenCalledTimes(3);
    await w.saveAs("C:\\Work\\Anderes\\Tief\\Regal.hcube");
    expect(folderOf(w, w.part)).toBe("../../Teile");
    await w.saveAs("D:\\Regal.hcube");
    expect(folderOf(w, w.part)).toBeUndefined();
    expect(linkOf(await w.documentAt("D:\\Regal.hcube"), w.part)).toEqual(linkOf(w.store.getSnapshot(), w.part));
    expect(w.store.isDirty).toBe(false);
    expect(w.store.canUndo).toBe(false);
  });

  it("of a part that only undo brings back is told anew as well, and stands in the file saved after it", async () => {
    const w = await opened();
    okResult(await w.commands.run("component.delete", { component: w.part }, { source: "ui" }));
    expect(directLinks(w.store.getSnapshot())).toEqual([]);
    await w.saveAs("C:\\Work\\Anderes\\Tief\\Regal.hcube");
    w.store.undo();
    expect(folderOf(w, w.part)).toBe("../../Teile");
    await w.picture();
    w.clock.now += LOOK_EVERY_MS;
    w.watch.focused();
    await settled();
    expect(stateOf(w, w.part)).toMatchObject({ state: "current" });
    expect(await w.flow.save()).toBe("done");
    expect(linkOf(await w.documentAt("C:\\Work\\Anderes\\Tief\\Regal.hcube"), w.part)?.folder).toBe("../../Teile");
  });

  it("of a part that only redo brings back is told anew, and of one that is linked while the folders are asked for", async () => {
    const w = await opened();
    await w.put("C:\\Work\\Teile\\Fuß.hcube", { ...file, documentId: "doc-fuss" });
    const foot = await w.insert("C:\\Work\\Teile\\Fuß.hcube");
    w.store.undo();
    const real = w.sources.folders.bind(w.sources);
    const asked: number[] = [];
    vi.spyOn(w.sources, "folders").mockImplementation(async (request) => {
      asked.push(request.files.length);
      if (asked.length === 1) w.store.redo();
      return real(request);
    });
    await w.saveAs("C:\\Work\\Anderes\\Tief\\Regal.hcube");
    expect(asked).toEqual([2]);
    expect([folderOf(w, w.part), folderOf(w, foot)]).toEqual(["../../Teile", "../../Teile"]);
  });

  it("is asked for in portions when all states together have more links than a document can have", async () => {
    const one = (from: number): HalfCubeDocument => ({ ...hostDocument(), links: Array.from({ length: 1000 }, (_, i) => ({ component: `h${from + i}`, document: "d", digest: "0".repeat(64), file: `${from + i}.hcube`, folder: "../Alt", counter: 1 })) });
    const states = [one(1), one(501), one(501)];
    const late = one(5000);
    const folders = vi.fn<SourcesBridge["folders"]>(async ({ files }) => {
      if (states.length === 3) states.push(late);
      return files.map(() => ({ kind: "folder" as const, folder: "../Neu" }));
    });
    const folderNow = await foldersElsewhere({ folders }, () => states, "neu", "alt");
    expect(folders.mock.calls.map(([r]) => [r.token, r.from, r.files.length])).toEqual([["neu", "alt", 1000], ["neu", "alt", 1000], ["neu", "alt", 500]]);
    expect(new Set(states.flatMap(directLinks).map(folderNow))).toEqual(new Set(["../Neu"]));
    expect(folderNow({ ...late.links![0]!, file: "nie gefragt.hcube" })).toBe("../Alt");
  });

  it("goes when nobody can tell it any more", async () => {
    const first = await opened();
    const w = world();
    await w.put(PROJECT, await first.documentAt(PROJECT));
    await w.open(PROJECT);
    w.sources.folders = () => Promise.reject(new Error("gone"));
    await w.saveAs("C:\\Work\\Neu\\Regal.hcube");
    expect(directLinks(w.store.getSnapshot())[0]).not.toHaveProperty("folder");
    expect(w.store.isDirty).toBe(false);
  });

  it("a second write that fails leaves a whole project on the disk and the document changed, so the next save writes it", async () => {
    const w = world();
    await w.put(BEIN, file);
    w.store.load(hostDocument());
    const part = await w.insert(BEIN);
    w.failSave.at = 2;
    await w.saveAs(PROJECT);
    expect(w.asker.problems()).toEqual([]);
    expect(linkOf(await w.documentAt(PROJECT), part)?.folder).toBeUndefined();
    expect(folderOf(w, part)).toBe("../Teile");
    expect(w.store.isDirty).toBe(true);
    expect(w.logs).toEqual(["Ordner der Teile aus Dateien nicht in die Projektdatei geschrieben (HC-FILE-011)."]);
    expect(await w.flow.save()).toBe("done");
    expect(linkOf(await w.documentAt(PROJECT), part)?.folder).toBe("../Teile");
    expect(w.store.isDirty).toBe(false);
  });
});

describe("when the document is on the screen", () => {
  function sync() {
    let view: ReturnType<ShownModel["getView"]> = { pending: true };
    let shown: { documentId: string } | null = null;
    const listeners = new Set<() => void>();
    const model: ShownModel = {
      getView: () => view,
      shownDocument: () => shown,
      subscribe: (l) => {
        listeners.add(l);
        return () => void listeners.delete(l);
      },
    };
    const set = (next: typeof view, doc: string | null): void => {
      view = next;
      shown = doc === null ? null : { documentId: doc };
      for (const l of [...listeners]) l();
    };
    return { model, set, listeners };
  }

  it("the watch starts after the picture of this document, once, and also when it could not be computed", () => {
    const s = sync();
    const run = vi.fn<() => void>();
    const drawn: (() => void)[] = [];
    whenShown(s.model, () => "b", run, (r) => void drawn.push(r));
    s.set({ pending: true }, "a");
    s.set({ pending: false }, "a");
    expect(drawn).toHaveLength(0);
    s.set({ pending: false }, "b");
    s.set({ pending: false }, "b");
    expect(drawn).toHaveLength(1);
    expect(run).not.toHaveBeenCalled();
    drawn[0]!();
    expect(run).toHaveBeenCalledTimes(1);
    expect(s.listeners.size).toBe(0);
    const failed = vi.fn<() => void>();
    whenShown(s.model, () => "c", failed, (r) => r());
    s.set({ pending: false, error: new Error("no engine") }, "b");
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it("waiting ends with the document, also between the answer and the picture", () => {
    const s = sync();
    const run = vi.fn<() => void>();
    const drawn: (() => void)[] = [];
    const stop = whenShown(s.model, () => "b", run, (r) => void drawn.push(r));
    s.set({ pending: false }, "b");
    stop();
    drawn[0]!();
    expect(run).not.toHaveBeenCalled();
  });
});
