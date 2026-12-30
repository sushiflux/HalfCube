// The main process's part of the surfaces from the net (desktop/src/net-surfaces/) against a stand-in on this computer: what is asked for and when, what is taken over
// of an answer, every way it can fail, the search words of all languages, and what the page may ask.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerResponse } from "node:http";
import type { NetFound, NetProgress, NetSearchRequest } from "../../../app/src/net-surfaces/types.ts";
import { API, ball, bytes, FILES, json, listed, PICTURES, type StandIn, startService, status } from "../../fixtures/net-surfaces/service.ts";
import { asFile, checker, hills } from "../../fixtures/surfaces/patterns.ts";

type Frame = { url: string; parent: unknown } | null;
const handlers = new Map<string, (event: { senderFrame: Frame }, raw?: unknown) => Promise<unknown>>();
vi.mock("electron", () => ({ ipcMain: { handle: (channel: string, handler: never) => handlers.set(channel, handler) }, session: {} }));

const { NetSurfacesService, FINDS_PER_ANSWER, AT_ONCE, MAX_REQUESTS_A_MINUTE } = await import("../../../desktop/src/net-surfaces/net-surfaces.ts");
const { installNetSurfacesIpc } = await import("../../../desktop/src/net-surfaces/net-surfaces-ipc.ts");
const { isServiceAddress, standInAddress } = await import("../../../desktop/src/net-surfaces/net-surfaces-main.ts");
const { isBallPicture, parseFiles, parseList } = await import("../../../desktop/src/net-surfaces/service-answers.ts");
const { groupOf, indexOf, searchIn, wordsOf } = await import("../../../desktop/src/net-surfaces/search.ts");
const { FILL_WORDS, SEARCH_WORDS } = await import("../../../desktop/src/net-surfaces/words.ts");
const types = await import("../../../app/src/net-surfaces/types.ts");

let remote: StandIn;
beforeEach(async () => {
  remote = await startService({
    oak_one: listed("oak_one", "Oak One", "Wood/Veneer/Oak Veneer", { download_count: 5, dimensions: [1830.0000429153442, 1830] }),
    oak_two: listed("oak_two", "Oak Two", "Wood/Boards & Planks/Weathered Planks", { download_count: 50 }),
    rusty: listed("rusty", "Rusty Sheet", "Metal/Sheet & Corrugated/Flat Sheet", { tags: ["steel"] }),
    red_brick: listed("red_brick", "Red Brick", "Brick & Block/Clay Brick/Running-Bond"),
  });
});
afterEach(() => remote.close());

function service(more: { stallMs?: number; now?: () => number; longestMs?: { search: number; load: number } } = {}) {
  const progress: NetProgress[] = [], logs: string[] = [];
  const made = new NetSurfacesService({
    fetch: (url, init) => {
      if (!isServiceAddress(url)) throw new Error(`Not an address of the service: ${url}`);
      const { host, pathname, search } = new URL(url);
      return fetch(`${remote.url}/${host}${pathname}${search}`, init);
    },
    onProgress: (p) => progress.push(p),
    log: (line) => logs.push(line),
    ...more,
  });
  return { service: made, progress, logs };
}
const ask = (query = "", more: Partial<NetSearchRequest> = {}): NetSearchRequest => ({ query, group: null, from: 0, ...more });
async function findsOf(s: InstanceType<typeof NetSurfacesService>, query = "", more: Partial<NetSearchRequest> = {}): Promise<NetFound[]> {
  const r = await s.search(ask(query, more));
  if (r.kind !== "found") throw new Error(JSON.stringify(r));
  return r.finds;
}
const paths = () => remote.requests.map((r) => r.path);
const codeOf = (r: { kind: string; error?: { code: string } }) => r.error?.code ?? r.kind;

describe("searching", () => {
  it("asks for nothing before a search, then for the list once, and gives name, size, width and picture", async () => {
    const { service: s, progress } = service();
    expect(remote.requests).toEqual([]);
    const finds = await findsOf(s, "Eiche");
    expect(finds.map((f) => f.id)).toEqual(["oak_two", "oak_one"]);
    expect(finds[1]).toMatchObject({ name: "Oak One", author: "Rob Tester", width: 1830, realWidth: 1830 });
    expect(finds[1]!.bytes).toBeGreaterThan(100);
    expect(finds[1]!.ball).toEqual(ball);
    expect(progress.at(-1)).toEqual({ of: "search", done: 5, total: 5 });
    // The words stay here: no request has them.
    expect(paths().join(" ")).not.toMatch(/eiche|search/i);
    const asked = remote.requests.length;
    expect((await findsOf(s, "oak")).length).toBe(2);
    expect(paths().filter((p) => p.includes("/assets"))).toHaveLength(1);
    expect(paths().slice(asked).every((p) => p.startsWith(`/${PICTURES}/`))).toBe(true);
  });

  it("comes in portions, with a limited number of requests at once", async () => {
    remote.list = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`stone_${i}`, listed(`stone_${i}`, `Stone ${i}`, "Stone/Slabs & Tiles/Slate", { download_count: 100 - i })]));
    const { service: s } = service();
    const first = await s.search(ask());
    expect(first).toMatchObject({ kind: "found", next: FINDS_PER_ANSWER });
    const second = await s.search(ask("", { from: FINDS_PER_ANSWER }));
    expect(second).toMatchObject({ kind: "found", next: null });
    expect((second as { finds: unknown[] }).finds).toHaveLength(6);
    expect(remote.most).toBeLessThanOrEqual(AT_ONCE);
    expect(remote.most).toBeGreaterThan(1);
  });

  it("leaves out what has not all three pictures, a size beyond the limit or is gone, and a missing small picture is no reason to", async () => {
    Object.assign(remote.list, {
      oak_wide: listed("oak_wide", "Oak Wide", "Wood", { dimensions: [80_000, 80_000] }),
      oak_flat: listed("oak_flat", "Oak Flat", "Wood"),
      oak_gone: listed("oak_gone", "Oak Gone", "Wood"),
    });
    remote.answers.set(`/${API}/files/oak_flat`, json({ Diffuse: { "1k": { jpg: { size: 5, md5: "0".repeat(32), url: `https://${FILES}/a.jpg` } } } }));
    remote.answers.set(`/${API}/files/oak_gone`, status(404));
    remote.answers.set(`/${PICTURES}/asset_img/thumbs/oak_one.png`, status(500));
    remote.answers.set(`/${PICTURES}/asset_img/thumbs/oak_two.png`, bytes("<html>"));
    const finds = await findsOf(service().service, "oak");
    expect(finds.map(({ id, ball: b }) => [id, b])).toEqual([["oak_two", null], ["oak_one", null]]);
  });

  it("fetches an old list again with a new search, not with the following finds", async () => {
    let now = 0;
    const { service: s } = service({ now: () => now });
    await findsOf(s);
    now = 13 * 60 * 60_000;
    await findsOf(s, "", { from: 1 });
    expect(paths().filter((p) => p.includes("/assets"))).toHaveLength(1);
    await findsOf(s);
    expect(paths().filter((p) => p.includes("/assets"))).toHaveLength(2);
  });

  it("a new search ends the one before, and one can be cancelled", async () => {
    const { service: s } = service();
    const first = s.search(ask("oak")), second = s.search(ask("rusty"));
    expect(await first).toEqual({ kind: "cancelled" });
    expect(await second).toMatchObject({ kind: "found" });
    const third = s.search(ask("oak"));
    s.cancel("search");
    expect(await third).toEqual({ kind: "cancelled" });
  });
});

describe("downloading", () => {
  it("gives the three pictures of a find with progress, and of nothing else", async () => {
    const { service: s, progress } = service();
    expect(codeOf(await s.load("oak_one"))).toBe("HC-SURFACE-010");
    expect(remote.requests).toEqual([]);
    const [find] = await findsOf(s, "rusty");
    const r = await s.load("rusty");
    if (r.kind !== "loaded") throw new Error(JSON.stringify(r));
    expect(r.color.length + r.roughness.length + r.height.length).toBe(find!.bytes);
    expect(progress.at(-1)).toEqual({ of: "load", done: find!.bytes, total: find!.bytes });
    expect(paths().filter((p) => p.startsWith(`/${FILES}/`))).toHaveLength(3);
  });

  it("refuses a picture that is not the listed one", async () => {
    const { service: s } = service();
    await findsOf(s, "rusty");
    const path = `/${FILES}/file/ph-assets/Textures/jpg/1k/rusty/rusty_rough_1k.jpg`;
    remote.answers.set(path, bytes("something else"));
    expect(codeOf(await s.load("rusty"))).toBe("HC-SURFACE-008");
    remote.answers.set(path, status(404));
    expect(codeOf(await s.load("rusty"))).toBe("HC-SURFACE-006");
    remote.answers.set(path, bytes(new Uint8Array(17 * 1024 * 1024)));
    expect(codeOf(await s.load("rusty"))).toBe("HC-SURFACE-009");
    remote.answers.delete(path);
    expect((await s.load("rusty")).kind).toBe("loaded");
  });

  it("brings the picture that says where it is metal: its own one, or the packed one of what is listed as metal, counted in the size", async () => {
    const own = (await asFile(checker(8))).bytes, packed = (await asFile(hills(8))).bytes;
    remote.list.steel = listed("steel", "Steel", "Metal/Sheet & Corrugated/Flat Sheet");
    remote.pictures.set("steel", { metal: own, arm: packed }).set("rusty", { arm: packed }).set("oak_one", { arm: packed });
    const { service: s } = service(), finds = await findsOf(s), size = (id: string) => finds.find((f) => f.id === id)!.bytes;
    // Every surface of the service has a packed picture; for wood it is neither counted nor loaded.
    expect([size("steel") - size("red_brick"), size("rusty") - size("red_brick"), size("oak_one") - size("red_brick")]).toEqual([own.length, packed.length, 0]);
    const metalOf = async (id: string) => {
      const r = await s.load(id);
      return r.kind === "loaded" ? r.metal : r;
    };
    expect(await metalOf("steel")).toEqual({ file: new Uint8Array(own), packed: false });
    expect(await metalOf("rusty")).toEqual({ file: new Uint8Array(packed), packed: true });
    expect(await metalOf("oak_one")).toBeNull();
    expect(await metalOf("red_brick")).toBeNull();
    expect(paths().filter((p) => /_(arm|metal)_1k/.test(p)).map((p) => p.split("/").at(-1))).toEqual(["steel_metal_1k.jpg", "rusty_arm_1k.jpg"]);
    remote.answers.set(`/${FILES}/file/ph-assets/Textures/jpg/1k/steel/steel_metal_1k.jpg`, bytes("something else"));
    expect(await metalOf("steel")).toMatchObject({ error: { code: "HC-SURFACE-008" } });
  });

  it("can be cancelled while it runs", async () => {
    const { service: s } = service();
    await findsOf(s, "rusty");
    remote.answers.set(`/${FILES}/file/ph-assets/Textures/jpg/1k/rusty/rusty_diff_1k.jpg`, (r) => void r.writeHead(200).write("a"));
    const load = s.load("rusty");
    await new Promise((done) => {
      setTimeout(done, 50);
    });
    s.cancel("load");
    expect(await load).toEqual({ kind: "cancelled" });
  });
});

describe("what can go wrong", () => {
  const list = `/${API}/assets`;
  it("each has its code, and the next search works again", async () => {
    const { service: s, logs } = service({ stallMs: 150 });
    const cases: [Parameters<StandIn["answers"]["set"]>[1], string][] = [
      [status(503), "HC-SURFACE-006"],
      [status(429), "HC-SURFACE-006"],
      [() => undefined, "HC-SURFACE-006"], // no answer at all
      [(r) => void r.writeHead(200).write("{"), "HC-SURFACE-006"], // stands still
      [(r) => void r.destroy(), "HC-SURFACE-005"],
      [bytes("<html>Login</html>"), "HC-SURFACE-007"],
      [json([]), "HC-SURFACE-007"],
      [json({}), "HC-SURFACE-007"],
      [json({ a: { name: "A" } }), "HC-SURFACE-007"],
      [bytes(new Uint8Array([0x7b, 0xff, 0x7d])), "HC-SURFACE-007"],
      [bytes(new Uint8Array(17 * 1024 * 1024)), "HC-SURFACE-009"],
    ];
    for (const [answer, code] of cases) {
      remote.answers.set(list, answer);
      // oxlint-disable-next-line no-await-in-loop -- one after the other
      expect(codeOf(await s.search(ask()))).toBe(code);
    }
    expect(logs).toHaveLength(cases.length);
    remote.answers.delete(list);
    expect((await s.search(ask())).kind).toBe("found");
  });

  it("asks for no more than so much within a minute, however fast searches follow each other; a minute later it goes on", async () => {
    let now = 1_000_000;
    const { service: s } = service({ now: () => now });
    const codes = new Set<string>();
    // Each ends the one before, as quick clicks do; every tenth is waited for.
    for (let i = 0; i < 2000; i++) {
      const answer = s.search(ask());
      // oxlint-disable-next-line no-await-in-loop -- one after the other
      if (i % 10 === 9) codes.add(codeOf(await answer));
    }
    expect([...codes]).toEqual(["found", "HC-SURFACE-011"]);
    // A few are stopped before they arrive.
    expect(remote.requests.length).toBeGreaterThan(MAX_REQUESTS_A_MINUTE / 2);
    // What began before the limit was reached is finished.
    expect(remote.requests.length).toBeLessThan(MAX_REQUESTS_A_MINUTE + 100);
    const asked = remote.requests.length;
    expect(codeOf(await s.load("rusty"))).toBe("HC-SURFACE-011");
    expect(remote.requests).toHaveLength(asked);
    now += 60_000;
    expect((await s.load("rusty")).kind).toBe("loaded");
    // The clock was set back: what lies in the future counts no more.
    now = 0;
    expect((await s.search(ask())).kind).toBe("found");
  }, 30_000);

  it("a whole search and a whole download end after a time, though something keeps coming", async () => {
    const { service: s } = service({ longestMs: { search: 300, load: 300 } }), timers: ReturnType<typeof setInterval>[] = [];
    await findsOf(s, "rusty");
    const drip = (r: ServerResponse): void => {
      r.writeHead(200);
      timers.push(setInterval(() => r.write(" "), 20));
    };
    remote.answers.set(`/${FILES}/file/ph-assets/Textures/jpg/1k/rusty/rusty_diff_1k.jpg`, drip);
    expect(await s.load("rusty")).toMatchObject({ kind: "failed", error: { code: "HC-SURFACE-006", systemText: "Not finished within 0.3 s." } });
    // The balls are allowed to be missing, but not to hold up the search for ever.
    remote.answers.set(`/${PICTURES}/asset_img/thumbs/rusty.png`, drip);
    expect(await s.search(ask("rusty"))).toMatchObject({ kind: "failed", error: { code: "HC-SURFACE-006" } });
    timers.forEach(clearInterval);
  });

  it("without a connection it says so", async () => {
    const { service: s } = service();
    await remote.close();
    expect(codeOf(await s.search(ask()))).toBe("HC-SURFACE-005");
    remote = await startService({});
  });

  it("files of another form are a changed service when nothing is left, and an overloaded service is not hidden", async () => {
    const { service: s } = service();
    remote.answers.set(`/${API}/files/rusty`, json({ Diffuse: { "1k": { jpg: { size: "5", md5: "x", url: "y" } } } }));
    expect(codeOf(await s.search(ask("rusty")))).toBe("HC-SURFACE-007");
    remote.answers.set(`/${API}/files/rusty`, status(429));
    expect(codeOf(await s.search(ask("rusty")))).toBe("HC-SURFACE-006");
  });
});

describe("a list made to keep the program busy", () => {
  it("signs that become many are cut, accents and other scripts are not", () => {
    expect(wordsOf("\ufdfa".repeat(1000)).join("").length).toBeLessThanOrEqual(2000);
    expect(wordsOf("Weiße Eiche áéíóú ёй")).toEqual(["weisse", "eiche", "aeiou", "еи"]);
  });
});

describe("what is taken over of an answer", () => {
  it("texts without control and direction characters and halves, cut to a length; addresses only of the service", () => {
    const [a, b] = parseList({
      evil: listed("evil", `\u202eA\u0000B\n<b>\ud83d ${"x".repeat(5000)}`, "Wood", { authors: { "\u2066Mal\ud800\u0007": "All" }, thumbnail_url: "https://cdn.polyhaven.com.example.org/asset_img/thumbs/evil.png" }),
      empty: listed("empty", "\u200b", "Wood", { authors: "x", tags: "y", thumbnail_url: "file:///C:/x.png", download_count: -1 }),
      "../up": listed("../up", "Up", "Wood"),
    });
    expect(a!.name).toMatch(/^AB <b> x+$/);
    expect(a!.name.length).toBe(80);
    expect(a).toMatchObject({ author: "Mal", ball: null });
    expect(b).toMatchObject({ name: "empty", author: "", tags: [], ball: null, downloads: 0 });
    expect(parseList({ "../up": {}, ok: listed("ok", "Ok", "Wood") })).toHaveLength(1);
    for (const dimensions of [undefined, [1000], ["1", "2"], [0, 0], [-5, 10], [1e9, 10], [null, 5]]) expect(() => parseList({ a: listed("a", "A", "Wood", { dimensions }) })).toThrow(/no entry/);
  });

  it("files only at the service's own address, with size and checksum", () => {
    const file = (more: object) => ({ "1k": { jpg: { size: 5, md5: "a".repeat(32), url: `https://${FILES}/a.jpg`, ...more } } });
    const all = (more: object = {}) => ({ Diffuse: file(more), Rough: file({}), Displacement: file({}) });
    expect(parseFiles(all(), false)).toMatchObject({ color: { bytes: 5 } });
    for (const url of ["http://dl.polyhaven.org/a.jpg", "https://dl.polyhaven.org:8443/a.jpg", "https://a@dl.polyhaven.org/a.jpg", "https://example.org/a.jpg", "a.jpg", 5]) expect(() => parseFiles(all({ url }), false)).toThrow(/unknown address/);
    for (const wrong of [{ size: 0 }, { size: 1.5 }, { md5: "zz" }]) expect(() => parseFiles(all(wrong), false)).toThrow(/not described/);
    expect(parseFiles(all({ size: 17 * 1024 * 1024 }), false)).toBeNull();
    expect(parseFiles({ ...all(), Rough: undefined }, false)).toBeNull();
  });

  it("a ball only as a small WebP picture that stands still", () => {
    expect(isBallPicture(ball)).toBe(true);
    expect(isBallPicture(new Uint8Array(40))).toBe(false);
    const vp8x = (flags: number, width: number, inside: number[]): Uint8Array => {
      const w = width - 1, body = [...new TextEncoder().encode("VP8X"), 10, 0, 0, 0, flags, 0, 0, 0, w & 255, w >> 8, 0, 99, 0, 0, ...inside];
      return new Uint8Array([...new TextEncoder().encode("RIFF"), body.length + 4, 0, 0, 0, ...new TextEncoder().encode("WEBP"), ...body]);
    };
    // A picture of 100 x 100, and one that says 4000 inside a small frame.
    const lossless = (side: number): number[] => {
      const packed = (side - 1) | ((side - 1) << 14);
      return [...new TextEncoder().encode("VP8L"), 10, 0, 0, 0, 0x2f, packed & 255, (packed >> 8) & 255, (packed >> 16) & 255, (packed >> 24) & 255, 0, 0, 0, 0, 0];
    };
    expect(isBallPicture(vp8x(0, 100, lossless(100)))).toBe(true);
    expect(isBallPicture(vp8x(0, 100, lossless(4000)))).toBe(false);
    expect(isBallPicture(vp8x(0, 4000, lossless(100)))).toBe(false);
    expect(isBallPicture(vp8x(2, 100, lossless(100)))).toBe(false);
    expect(isBallPicture(vp8x(0, 100, []))).toBe(false);
  });
});

describe("the search words", () => {
  const index = indexOf(
    parseList({
      oak: listed("oak", "Oak Veneer", "Wood/Veneer/Oak Veneer", { tags: ["light"] }),
      rotten: listed("rotten", "Rotten Planks", "Wood/Boards & Planks"),
      brick: listed("brick", "Red Brick", "Brick & Block/Clay Brick/Running-Bond"),
      leather: listed("leather", "Brown Leather", "Textiles & Leather/Leather/Upholstery Leather"),
      denim: listed("denim", "Denim", "Textiles & Leather/Denim", { tags: ["fabric"], download_count: 99 }),
      sand: listed("sand", "Beach", "Ground & Terrain/Sand/Beach & Coastal Sand"),
    }),
  );
  const found = (query: string, group: Parameters<typeof searchIn>[2] = null) => searchIn(index, query, group).map((s) => s.id);

  it("find in all six languages, with endings, accents and small words", () => {
    for (const word of ["Eiche", "eichenbretter", "oak", "roble", "Chêne", "chene", "quercia", "дуб", "Дубовый"]) expect(found(word)).toContain("oak");
    for (const words of ["roter Ziegel", "ladrillo rojo", "brique rouge", "mattoni rossi", "красный кирпич", "Ziegel in Rot"]) expect(found(words)).toEqual(["brick"]);
    expect(found("Leder")).toEqual(["leather"]);
    expect(found("helle Eiche")).toEqual(["oak"]);
    // A whole word counts before the beginning of one.
    expect(found("rot")[0]).toBe("brick");
  });
  it("find nothing for what is not there, everything of a group without words, the most used first", () => {
    expect(found("Raumschiff")).toEqual([]);
    expect(found("!?")).toEqual([]);
    expect(found("  ")[0]).toBe("denim");
    expect(found("", "soft")).toEqual(["denim", "leather"]);
    expect(found("Eiche", "metal")).toEqual([]);
    expect(groupOf({ category: "Ground & Terrain/Sand" })).toBe("other");
  });
  it("a category that is a word of the language itself is a category like every other", () => {
    for (const category of ["constructor", "__proto__", "toString/x"]) expect(groupOf({ category })).toBe("other");
  });

  it("the word list has no word twice in a row, and no fill word", () => {
    const fill = new Set(wordsOf(FILL_WORDS));
    for (const [english, others] of SEARCH_WORDS) {
      const words = others.split(" ");
      expect({ others, different: new Set(words).size }).toEqual({ others, different: words.length });
      expect({ others, fill: words.flatMap(wordsOf).filter((w) => fill.has(w)) }).toEqual({ others, fill: [] });
      expect(english).toMatch(/^[a-z ]+$/);
    }
  });
});

describe("who may ask, and for what", () => {
  const own: Frame = { url: "app://halfcube/index.html", parent: null };
  it("only the program's own page, with the arguments of the contract", async () => {
    installNetSurfacesIpc({ service: service().service, isTrustedFrame: (frame) => frame === own, log: () => undefined });
    const call = (channel: string, raw?: unknown, frame: Frame = own) => handlers.get(channel)!({ senderFrame: frame }, raw);
    await expect(call(types.IPC_NET_SURFACES_SEARCH, ask(), { url: "https://example.org", parent: null })).rejects.toThrow(/own page/);
    for (const raw of [undefined, "oak", { ...ask(), url: "https://example.org" }, ask("x".repeat(101)), ask("", { from: -1 }), ask("", { from: 1.5 }), { ...ask(), group: "glass" }, { query: "" }])
      // oxlint-disable-next-line no-await-in-loop -- one after the other
      await expect(call(types.IPC_NET_SURFACES_SEARCH, raw)).rejects.toThrow(/netSurfacesSearch/);
    for (const raw of ["../x", "https://example.org/a", "", 5]) await expect(call(types.IPC_NET_SURFACES_LOAD, raw)).rejects.toThrow(/id of a find/); // oxlint-disable-line no-await-in-loop
    await expect(call(types.IPC_NET_SURFACES_CANCEL, "all")).rejects.toThrow(/is expected/);
    expect(remote.requests).toEqual([]);
    expect(await call(types.IPC_NET_SURFACES_SEARCH, ask("oak"))).toMatchObject({ kind: "found" });
  });
  it("requests go to the three hosts over https; a stand-in only on this computer and never in a packaged program", () => {
    for (const ok of ["https://api.polyhaven.com/assets", "https://dl.polyhaven.org/x", "https://cdn.polyhaven.com/x"]) expect(isServiceAddress(ok)).toBe(true);
    for (const no of ["http://api.polyhaven.com/", "https://polyhaven.com/", "https://api.polyhaven.com:444/", "https://api.polyhaven.com.example.org/", "https://u:p@api.polyhaven.com/", "file:///C:/", "x"]) expect(isServiceAddress(no)).toBe(false);
    const at = (url: string, packaged = false) => standInAddress({ packaged, env: { HALFCUBE_NET_SURFACES_URL: url }, log: () => undefined });
    expect(at("http://127.0.0.1:1234/")).toBe("http://127.0.0.1:1234");
    expect(at("http://127.0.0.1:1234/", true)).toBeUndefined();
    expect(at("https://example.org/")).toBeUndefined();
  });
});
