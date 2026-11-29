// The command behind the eyes of the browser node "Ursprung" (origin.setHidden): parameters, answers, one undo step, and the refusals.
import { describe, expect, it } from "vitest";
import { originVisibilityOf } from "../../../app/src/document/origin-hidden.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

describe("origin.setHidden", () => {
  it("hides and shows a part as one undo step and answers what happened", async () => {
    const { commands, store } = setup();
    expect(okResult(await commands.run("origin.setHidden", { part: "plane:xz", hidden: true }))).toEqual({ part: "plane:xz", hidden: true, changed: true });
    expect(originVisibilityOf(store.getSnapshot()).planes.xz).toBe(false);
    expect(undoDepth(store)).toBe(1);
    expect(okResult(await commands.run("origin.setHidden", { part: "plane:xz", hidden: true }))).toMatchObject({ changed: false });
    expect(undoDepth(store)).toBe(1);
    expect(okResult(await commands.run("origin.setHidden", { part: "origin", hidden: true }))).toMatchObject({ changed: true });
    expect(originVisibilityOf(store.getSnapshot()).origin).toBe(false);
    expect(undoDepth(store)).toBe(2);
  });

  it("is refused for an axis while the origin is hidden, and changes nothing", async () => {
    const { commands, store } = setup();
    okResult(await commands.run("origin.setHidden", { part: "origin", hidden: true }));
    const before = store.getSnapshot();
    const answer = await commands.run("origin.setHidden", { part: "axis:y", hidden: true });
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "node_hidden", part: "axis:y" } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("checks its parameters", async () => {
    const { commands } = setup();
    expect(await commands.run("origin.setHidden", { part: "plane:ab", hidden: true })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("origin.setHidden", { part: "origin" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("is listed with its two parameters", () => {
    const { commands } = setup();
    const info = commands.list().find((c) => c.id === "origin.setHidden");
    expect(info).toBeDefined();
    expect(info?.undo).toBe("group");
    expect(JSON.stringify(info?.params)).toContain("plane:xz");
  });
});
