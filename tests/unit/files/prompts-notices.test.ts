// The question queue and the quiet notices: one question at a time, in order; the recovery dialog stays while questions are
// asked on top of it; a notice is shown once per cause and stays away after it was dismissed until the cause is gone.
import { describe, expect, it } from "vitest";
import { NoticeStore, type FileNotice } from "../../../app/src/files/notices.ts";
import { PromptQueue, type RecoveryDialogModelLike } from "../../../app/src/files/prompts.ts";

const save = (name: string) => ({ kind: "save" as const, name, lastSavedAt: null, context: "new" as const });

describe("PromptQueue", () => {
  it("shows one question at a time and resolves each with its own answer, in order", async () => {
    const queue = new PromptQueue();
    const first = queue.ask<"save">(save("a"));
    const second = queue.ask<"save">(save("b"));
    expect(queue.getCurrent()?.prompt).toMatchObject({ name: "a" });
    queue.getCurrent()!.answer("discard");
    expect(await first).toBe("discard");
    expect(queue.getCurrent()?.prompt).toMatchObject({ name: "b" });
    queue.getCurrent()!.answer("cancel");
    expect(await second).toBe("cancel");
    expect(queue.getCurrent()).toBeNull();
  });

  it("answering twice changes nothing; listeners hear every change", () => {
    const queue = new PromptQueue();
    let heard = 0;
    queue.subscribe(() => (heard += 1));
    void queue.ask<"save">(save("a"));
    void queue.ask<"save">(save("b"));
    const pending = queue.getCurrent()!;
    pending.answer("save");
    pending.answer("cancel");
    expect(queue.getCurrent()?.prompt).toMatchObject({ name: "b" });
    expect(heard).toBe(2);
  });

  it("the recovery dialog does not block the questions asked while it is open", async () => {
    const queue = new PromptQueue();
    const model: RecoveryDialogModelLike = {
      getState: () => ({ entries: [], busy: null, open: true }),
      subscribe: () => () => undefined,
      restore: () => undefined,
      discard: () => undefined,
      restoreNewest: () => undefined,
      later: () => undefined,
    };
    const recovery = queue.ask<"recovery">({ kind: "recovery", model });
    expect(queue.getBackground()?.prompt.kind).toBe("recovery");
    expect(queue.getCurrent()).toBeNull();
    const question = queue.ask<"save">(save("a"));
    expect(queue.getCurrent()?.prompt.kind).toBe("save");
    queue.getCurrent()!.answer("save");
    expect(await question).toBe("save");
    expect(queue.getBackground()).not.toBeNull();
    queue.getBackground()!.answer();
    await recovery;
    expect(queue.getBackground()).toBeNull();
  });
});

const notice = (key: string): FileNotice => ({ key, code: "HC-FILE-020", headline: "h", details: [] });

describe("NoticeStore", () => {
  it("shows a notice once, however often the cause comes up", () => {
    const store = new NoticeStore();
    store.show(notice("autosave"));
    store.show(notice("autosave"));
    expect(store.getNotices()).toHaveLength(1);
  });

  it("a dismissed notice stays away until the cause is gone, then it may come again", () => {
    const store = new NoticeStore();
    store.show(notice("autosave"));
    store.dismiss("autosave");
    expect(store.getNotices()).toHaveLength(0);
    store.show(notice("autosave"));
    expect(store.getNotices()).toHaveLength(0);
    store.clear("autosave");
    store.show(notice("autosave"));
    expect(store.getNotices()).toHaveLength(1);
  });

  it("clearing removes a shown notice and different causes are separate", () => {
    const store = new NoticeStore();
    store.show(notice("a"));
    store.show(notice("b"));
    store.clear("a");
    expect(store.getNotices().map((n) => n.key)).toEqual(["b"]);
  });

  it("tells its listeners about changes only", () => {
    const store = new NoticeStore();
    let heard = 0;
    store.subscribe(() => (heard += 1));
    store.clear("none");
    store.dismiss("none");
    store.show(notice("a"));
    store.show(notice("a"));
    expect(heard).toBe(1);
  });
});
