// What a page can do that was taken over and claims clicks of the user (desktop/src/files/user-input.ts, source-files.ts): nothing without an input the main process saw
// itself, little with one, and with any number of them no step out of the surroundings of the project the user chose.
import { describe, expect, it } from "vitest";
import type { SourceLink, SourceLook } from "../../../app/src/files/source-types.ts";
import { LOOKS_PER_INPUT, type SourceFiles } from "../../../desktop/src/files/source-files.ts";
import { pathOf } from "../../../desktop/src/files/source-path.ts";
import { JUST_NOW_MS, PRESENT_MS, UserInput } from "../../../desktop/src/files/user-input.ts";
import { computer, DIGEST } from "./source-helpers.ts";

const PROJECT = "C:\\Work\\Kunde\\Regal\\Regal.hcube";
const BEIN = "C:\\Work\\Kunde\\Teile\\Bein.hcube";
const link: SourceLink = { document: "doc-bein", file: "Bein.hcube", folder: "../Teile" };

type Ctx = ReturnType<typeof computer>;
const ask = async (ctx: Ctx, l: SourceLink = link, project = PROJECT, within?: Parameters<SourceFiles["look"]>[3]): Promise<SourceLook> => (await ctx.files.look(1, project, { links: [l], asked: true }, within))[0]!;
const keyOf = (look: SourceLook): string => {
  if (!("source" in look)) throw new Error(JSON.stringify(look));
  return look.source;
};
/** What opening a key gives: the path, or the code of the refusal. */
const opened = (ctx: Ctx, key: string): string => {
  const answer = ctx.files.toOpen(1, key);
  return "code" in answer ? answer.systemCode : pathOf(answer.place);
};
const readOf = async (ctx: Ctx, key: string): Promise<string> => {
  const read = await ctx.files.read(1, key);
  return read.kind === "read" ? "read" : read.error.systemCode;
};

describe("an input of the user", () => {
  it("is a button, a key or a finger that goes down; moving, the wheel and a key that is held are none, and letting go only makes the last one newer", () => {
    const clock = { now: 0 };
    const input = new UserInput(() => clock.now);
    for (const type of ["mouseMove", "mouseEnter", "mouseWheel", "char", "pointerMove", "mouseUp", "keyUp", "gestureScrollBegin", "undefined"]) input.event(1, { type });
    input.event(1, { type: "rawKeyDown", modifiers: ["isautorepeat"] });
    expect(input.last(1)).toBeNull();
    const numbers = ["mouseDown", "rawKeyDown", "keyDown", "touchStart"].map((type) => {
      input.event(1, { type });
      return input.last(1)!.number;
    });
    expect(new Set(numbers).size).toBe(4);
    clock.now = 5000;
    expect(input.last(1)!.age).toBe(5000);
    input.event(1, { type: "mouseUp" });
    expect(input.last(1)).toEqual({ number: numbers.at(-1), age: 0 });
    expect(input.last(2)).toBeNull();
    input.forget(1);
    expect(input.last(1)).toBeNull();
  });
});

describe("a page that only says the user asked", () => {
  it("gets nothing looked at, read or opened, and nothing is touched", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "x");
    expect(await ask(ctx)).toEqual({ state: "notLooked", why: "unconfirmed" });
    ctx.click();
    ctx.time.now += JUST_NOW_MS + 1;
    expect(await ask(ctx)).toEqual({ state: "notLooked", why: "unconfirmed" });
    ctx.click(2);
    expect(await ask(ctx)).toEqual({ state: "notLooked", why: "unconfirmed" });
    expect(ctx.disk.touched).toEqual([]);
    expect(ctx.logs.join()).not.toMatch(/Bein|Teile\\/);

    // A file the user chose at another time is looked at, and no more than that.
    await ctx.choose(BEIN);
    const known = keyOf((await ctx.files.look(1, PROJECT, { links: [link], asked: false }))[0]!);
    ctx.time.now += JUST_NOW_MS + 1;
    ctx.disk.touched.length = 0;
    expect([await readOf(ctx, known), opened(ctx, known)]).toEqual(["ECANCELED", "ECANCELED"]);
    expect(ctx.disk.touched).toEqual([]);
  });

  it("has a few looks and one opened file for each click, and one file of those it found by itself", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "x");
    ctx.click();
    const looks: SourceLook[] = [];
    for (let i = 0; i <= LOOKS_PER_INPUT; i++) looks.push(await ask(ctx));
    expect(looks.map((l) => l.state)).toEqual([...Array<string>(LOOKS_PER_INPUT).fill("head"), "notLooked"]);
    const [a, b] = looks.map((l) => ("source" in l ? l.source : ""));
    expect([opened(ctx, a!), opened(ctx, b!)]).toEqual([BEIN, "ECANCELED"]);
    ctx.click();
    expect(opened(ctx, b!)).toBe(BEIN);

    await ctx.files.remember(1, { source: b!, document: "doc-bein", digest: DIGEST });
    const alone = async () => keyOf((await ctx.files.look(1, PROJECT, { links: [link], asked: false }))[0]!);
    const [c, d] = [await alone(), await alone()];
    ctx.click();
    expect([await readOf(ctx, c), await readOf(ctx, d), await readOf(ctx, c)]).toEqual(["read", "ECANCELED", "ECANCELED"]);
  });

  it("a file of a look the user asked for is good once, also after a long question, but not when nobody is there any more", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "x");
    ctx.click();
    const [a, b, c] = [keyOf(await ask(ctx)), keyOf(await ask(ctx)), keyOf(await ask(ctx))];
    ctx.time.now += PRESENT_MS - 1;
    // Many new states with one click: each file once.
    expect([await readOf(ctx, a), await readOf(ctx, b), await readOf(ctx, a)]).toEqual(["read", "read", "ECANCELED"]);
    ctx.time.now += 2;
    expect([await readOf(ctx, c), opened(ctx, c)]).toEqual(["ECANCELED", "ECANCELED"]);
  });
});

describe("a project opened from a part", () => {
  const OUTSIDE = "C:\\Privat\\Geheim.hcube";

  it("names only what lies in the surroundings of the project the user chose, however often it goes on", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "x");
    ctx.disk.put(OUTSIDE, "secret");
    ctx.disk.put("C:\\Work\\Kunde\\Schrauben\\M4.hcube", "x");
    ctx.disk.put("C:\\Work\\Anderer\\A.hcube", "x");
    const step = async (l: SourceLink, project: string, within?: Parameters<SourceFiles["look"]>[3]) => {
      ctx.click();
      const look = await ask(ctx, l, project, within);
      if (!("source" in look)) return look;
      const file = ctx.files.toOpen(1, look.source);
      if ("code" in file) throw new Error(file.systemText);
      return file;
    };
    const bein = await step(link, PROJECT);
    if (!("within" in bein)) throw new Error("not found");
    expect(pathOf(bein.within!)).toBe("C:\\Work");
    // Its own neighbours are found as before: they are neighbours of the first project too.
    const m4 = await step({ document: "d", file: "M4.hcube", folder: "../Schrauben" }, BEIN, bein.within);
    expect(m4).toMatchObject({ place: { names: ["Work", "Kunde", "Schrauben", "M4.hcube"] } });
    ctx.disk.touched.length = 0;
    // Two folders up from here would be the drive.
    const up: SourceLink = { document: "d", file: "Geheim.hcube", folder: "../../Privat" };
    const other = await step({ document: "d", file: "A.hcube", folder: "../../Anderer" }, BEIN, bein.within);
    if (!("within" in other)) throw new Error("not found");
    ctx.disk.touched.length = 0;
    expect(await step(up, "C:\\Work\\Anderer\\A.hcube", other.within)).toEqual({ state: "notLooked", why: "nowhere" });
    expect(ctx.disk.touched).toEqual([]);
    // The user chose that very project himself: then it is one of his places.
    expect(await step(up, "C:\\Work\\Anderer\\A.hcube")).toHaveProperty("place");
  });

  it("stays so after a restart, until the user chooses the file himself", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "x");
    ctx.click();
    await ctx.files.remember(1, { source: keyOf(await ask(ctx)), document: "doc-bein", digest: DIGEST });
    const again = async () => {
      const files = ctx.make();
      ctx.click();
      const file = files.toOpen(1, keyOf((await files.look(1, PROJECT, { links: [link], asked: true }))[0]!));
      return "code" in file ? file : file.within && pathOf(file.within);
    };
    expect(await again()).toBe("C:\\Work");
    await ctx.choose(BEIN);
    expect(await again()).toBeNull();
    // And a place that was chosen is not made smaller by a project that names it.
    ctx.click();
    await ctx.files.remember(1, { source: keyOf(await ask(ctx)), document: "doc-anders", digest: DIGEST });
    expect(await again()).toBeNull();
  });
});

describe("the time of a file for a list nobody clicked for", () => {
  it("is asked on a drive of this computer only, and not through a link", async () => {
    const ctx = computer();
    ctx.disk.put(BEIN, "x", 7000);
    for (const far of ["\\\\nas\\cad\\a.hcube", "Z:\\a.hcube", "Y:\\a.hcube", "Q:\\a.hcube", "a.hcube"]) expect(await ctx.files.glance(far)).toEqual({ state: "unknown" });
    expect(ctx.disk.touched).toEqual([]);
    expect(await ctx.files.glance(BEIN)).toEqual({ state: "there", mtimeMs: 7000 });
    expect(await ctx.files.glance("C:\\Work\\Kunde\\Weg.hcube")).toEqual({ state: "gone" });
    ctx.disk.link("C:\\Work\\Kunde");
    expect(await ctx.files.glance(BEIN)).toEqual({ state: "unknown" });
  });
});
