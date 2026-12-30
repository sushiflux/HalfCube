// Surfaces from the net as the window works with them, with a stand-in for the main process: nothing is asked for unprompted, the states of a search, putting a find on
// a part in one undo step, and that what is late, stopped or refused changes nothing.
import { describe, expect, it, vi } from "vitest";
import { appearancesOf, findAppearance } from "../../../app/src/document/materials.ts";
import { surfacePicturesOf } from "../../../app/src/document/surface.ts";
import { pictureHeader } from "../../../app/src/materials/picture-file.ts";
import { SurfacePictures } from "../../../app/src/materials/surface-pictures.ts";
import { NetSurfaces, type NetPut } from "../../../app/src/net-surfaces/net-surfaces.ts";
import { isNetOrigin, netOriginOf } from "../../../app/src/net-surfaces/origin.ts";
import { NET_SURFACE_CODES } from "../../../app/src/net-surfaces/types.ts";
import { FakeNetBridge, found, loaded } from "../../fixtures/net-surfaces/bridge.ts";
import { asFile, checker } from "../../fixtures/surfaces/patterns.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const B1 = { kind: "bodies", targets: { bodies: ["b1"] } } as const;
const offline = { kind: "failed", error: { code: NET_SURFACE_CODES.offline, systemText: "net::ERR_INTERNET_DISCONNECTED" } } as const;

function ready(unpack: () => Promise<void> = () => Promise.resolve()) {
  const s = setup(), { model, store, commands } = s;
  store.commit((d) => ({ ...d, components: [{ id: "root", name: "Teil", bodies: [{ id: "b1", name: "A", createdBy: "f1", visible: true }, { id: "b2", name: "B", createdBy: "f1", visible: true }] }] }));
  // No decoder in Node: every picture is grey, one 8 pixels wide has a little red and green and much blue.
  const decode = ({ width, height }: { width: number; height: number }) => ({ width, height, rgba: Uint8Array.from({ length: width * height * 4 }, (_, i) => (width !== 8 ? 128 : i % 4 === 2 ? 204 : 51)) });
  const pictures = new SurfacePictures(model.meshes, { decode: (_f, header) => unpack().then(() => decode(header)) });
  Object.defineProperty(model, "surfacePictures", { value: pictures });
  const bridge = new FakeNetBridge(), dropped: string[] = [];
  let urls = 0;
  const net = new NetSurfaces({ bridge, store, pictures, run: (id, params) => commands.run(id, params), urls: { make: () => `blob:${++urls}`, drop: (url) => dropped.push(url) } });
  return { ...s, bridge, net, dropped };
}
const withFinds = (...ids: string[]) => withFindsAnd(undefined, ...ids);
async function withFindsAnd(unpack: (() => Promise<void>) | undefined, ...ids: string[]) {
  const s = ready(unpack), done = s.net.search("Holz");
  s.bridge.searches[0]!.answer({ kind: "found", finds: ids.map((id) => found(id)), next: null });
  await done;
  const { search } = s.net.getState();
  if (search.kind !== "found") throw new Error(search.kind);
  return { ...s, finds: search.finds };
}

describe("searching", () => {
  it("asks for nothing before the user searches, and is not there without a bridge", () => {
    const { bridge, net, store } = ready();
    expect([bridge.searches.length, bridge.loads.length, net.getState().search.kind, net.available]).toEqual([0, 0, "idle", true]);
    const demo = new NetSurfaces({ bridge: undefined, store, pictures: { take: vi.fn<SurfacePictures["take"]>(), averageIn: vi.fn<SurfacePictures["averageIn"]>() }, run: vi.fn<() => Promise<never>>() });
    expect(demo.available).toBe(false);
  });

  it("shows how far it is, then the finds, then more of them, and lets go of the balls with the next search", async () => {
    const { bridge, net, dropped } = ready(), done = net.search("  Holz ", "wood");
    expect(bridge.searches[0]!.request).toEqual({ query: "Holz", group: "wood", from: 0 });
    bridge.tell({ of: "search", done: 5, total: 10 });
    bridge.tell({ of: "search", done: 6, total: 20 });
    expect(net.getState().search).toEqual({ kind: "searching", asked: { query: "Holz", group: "wood" }, part: 0.5 });
    bridge.searches[0]!.answer({ kind: "found", finds: [found("a"), found("b", { ball: null })], next: 24 });
    await done;
    expect(net.getState().search).toMatchObject({ kind: "found", more: "there", finds: [{ id: "a", ball: "blob:1" }, { id: "b", ball: null }] });
    const more = net.more();
    void net.more();
    expect(bridge.searches).toHaveLength(2);
    expect(bridge.searches[1]!.request.from).toBe(24);
    bridge.searches[1]!.answer(offline);
    await more;
    expect(net.getState().search).toMatchObject({ kind: "found", more: offline.error, finds: [{ id: "a" }, { id: "b" }] });
    const again = net.more();
    bridge.searches[2]!.answer({ kind: "found", finds: [found("c")], next: null });
    await again;
    expect(net.getState().search).toMatchObject({ kind: "found", more: "none", finds: [{ id: "a" }, { id: "b" }, { id: "c" }] });
    void net.search("Stein");
    expect(dropped).toEqual(["blob:1", "blob:2"]);
    net.dispose();
  });

  it("an answer to an older search changes nothing, a stopped one is as if nothing had been asked, a failure keeps its reason", async () => {
    const { bridge, net } = ready(), first = net.search("Holz"), second = net.search("Stein");
    bridge.searches[0]!.answer({ kind: "found", finds: [found("a")], next: null });
    await first;
    expect(net.getState().search.kind).toBe("searching");
    bridge.searches[1]!.answer(offline);
    await second;
    expect(net.getState().search).toEqual({ kind: "failed", asked: { query: "Stein", group: null }, error: offline.error });
    const third = net.search("Leder");
    net.cancelSearch();
    await third;
    expect(net.getState().search).toEqual({ kind: "idle" });
    const fourth = net.search("Beton");
    bridge.searches[3]!.fail(new Error("no handler"));
    await fourth;
    expect(net.getState().search).toMatchObject({ kind: "failed", error: { code: NET_SURFACE_CODES.internal, systemText: "no handler" } });
  });
});

describe("putting a find on a part", () => {
  it("downloads it and lays it in one undo step, with its size, its average colour and where it came from; the second time it comes from the project", async () => {
    const { bridge, net, store, finds, commands } = await withFinds("oak_veneer_01"), base = undoDepth(store), before = store.getSnapshot();
    const put = net.put(B1, finds[0]!);
    bridge.tell({ of: "load", done: 700_000, total: 1_500_000 });
    expect(net.getState().loading).toEqual({ id: "oak_veneer_01", bytes: 700_000, total: 1_500_000 });
    bridge.loads[0]!.answer(await loaded());
    const answer = await put;
    expect(answer.kind).toBe("done");
    if (answer.kind === "done") okResult(answer.result);
    expect(net.getState().loading).toBeNull();
    expect(undoDepth(store)).toBe(base + 1);
    const id = net.inProject(store.getSnapshot(), "oak_veneer_01")!, a = findAppearance(store.getSnapshot(), id)!;
    expect(a).toMatchObject({ name: "Surface oak_veneer_01", baseColor: "#808080", source: "custom", libraryId: "polyhaven/oak_veneer_01?width=1830", texture: { tileWidth: 1830, tileHeight: 1830, relief: 0.5 } });
    expect(netOriginOf(a)).toEqual({ id: "oak_veneer_01", width: 1830, service: "Poly Haven", url: "https://polyhaven.com/a/oak_veneer_01", licence: "CC0 1.0" });
    expect((await net.put({ kind: "bodies", targets: { bodies: ["b2"] } }, finds[0]!)).kind).toBe("done");
    expect(bridge.loads).toHaveLength(1);
    expect(store.getSnapshot().components[0]!.bodies.map((b) => b.appearance)).toEqual([id, id]);
    // Replaced everywhere it stays in the project: the service may be gone one day.
    okResult(await commands.run("body.setSurface", { bodies: ["b1", "b2"], none: true }));
    expect(net.inProject(store.getSnapshot(), "oak_veneer_01")).toBe(id);
    for (let i = 0; i < 3; i++) store.undo();
    expect(store.getSnapshot()).toEqual(before);
  });

  /** A find whose download is here and whose pictures are being unpacked; open() lets that go on. "c" is in the project already. */
  async function unpacking() {
    let open = (): void => undefined, held = false;
    const s = await withFindsAnd(() => (held ? new Promise<void>((done) => (open = done)) : Promise.resolve()), "a", "b", "c"), { bridge, net, finds, store } = s;
    const third = net.put({ kind: "bodies", targets: { bodies: ["b2"] } }, finds[2]!);
    bridge.loads[0]!.answer(await loaded());
    await third;
    // Other pictures than the ones that are there, so that they have to be unpacked.
    const files = { ...(await loaded()), color: new Uint8Array((await asFile(checker(24))).bytes) };
    held = true;
    const first = net.put(B1, finds[0]!);
    bridge.loads[1]!.answer(files);
    await flush();
    held = false;
    return { ...s, first, before: store.getSnapshot(), base: undoDepth(store), open: () => open() };
  }

  it("stopped while its pictures are unpacked, it does not land on the part any more", async () => {
    const { net, store, first, before, open } = await unpacking();
    net.cancelLoad();
    const { loading } = net.getState();
    open();
    expect((await first).kind).toBe("cancelled");
    expect(store.getSnapshot()).toBe(before);
    expect(loading).toBeNull();
  });

  it.each([["another find", 1, "b"], ["one of the project", 2, "c"]] as const)("replaced by %s while its pictures are unpacked, only the second click counts", async (_name, index, id) => {
    const { net, store, bridge, finds, first, base, open } = await unpacking(), second = net.put(B1, finds[index]!);
    bridge.loads[2]?.answer(await loaded());
    open();
    expect([(await first).kind, (await second).kind]).toEqual(["cancelled", "done"]);
    await flush();
    expect(undoDepth(store)).toBe(base + 1);
    expect(net.inProject(store.getSnapshot(), "a")).toBeNull();
    expect(store.getSnapshot().components[0]!.bodies[0]!.appearance).toBe(net.inProject(store.getSnapshot(), id));
  });

  it("a click while another surface is being stored waits for it: the last one clicked is the one on the part", async () => {
    const s = await withFinds("a", "b"), { bridge, store, finds, commands } = s, order: string[] = [];
    let go = (): void => undefined;
    const slow = new NetSurfaces({ bridge, store, pictures: (s.model as unknown as { surfacePictures: SurfacePictures }).surfacePictures, run: async (id, params) => {
      const { name } = params as { name: string };
      order.push(`start ${name}`);
      if (name === "Surface a") await new Promise<void>((done) => (go = done));
      const r = await commands.run(id, params);
      order.push(`end ${name}`);
      return r;
    } });
    const first = slow.put(B1, finds[0]!);
    bridge.loads[0]!.answer(await loaded());
    await vi.waitFor(() => expect(order).toEqual(["start Surface a"]));
    const second = slow.put(B1, finds[1]!);
    bridge.loads[1]!.answer(await loaded());
    await flush();
    go();
    expect([(await first).kind, (await second).kind]).toEqual(["done", "done"]);
    expect(order).toEqual(["start Surface a", "end Surface a", "start Surface b", "end Surface b"]);
    expect(store.getSnapshot().components[0]!.bodies[0]!.appearance).toBe(slow.inProject(store.getSnapshot(), "b"));
  });

  it("a picture in the project that only says it is the find does not take its place: the find is downloaded", async () => {
    const s = await withFinds("a"), { bridge, net, store, finds } = s;
    const first = net.put(B1, finds[0]!);
    bridge.loads[0]!.answer(await loaded());
    await first;
    const own = net.inProject(store.getSnapshot(), "a")!, was = findAppearance(store.getSnapshot(), own)!;
    // As a project file of somebody else has it: the same origin, another picture.
    const other = { ...was, texture: { ...was.texture!, color: { ...was.texture!.color!, checksum: "e".repeat(64) } } };
    store.commit((d) => ({ ...d, appearances: [other] }));
    expect(netOriginOf(other)?.id).toBe("a");
    expect(net.inProject(store.getSnapshot(), "a")).toBeNull();
    expect(bridge.loads).toHaveLength(1);
    const second = net.put(B1, finds[0]!);
    expect(bridge.loads).toHaveLength(2);
    bridge.loads[1]!.answer(await loaded());
    expect(await second).toMatchObject({ kind: "done", result: { ok: true } });
    const now = net.inProject(store.getSnapshot(), "a");
    expect(now).not.toBeNull();
    expect(now).not.toBe(own);
    expect(store.getSnapshot().components[0]!.bodies[0]!.appearance).toBe(now);
  });

  it("one of an earlier session is downloaded again and is still there only once", async () => {
    const s = await withFinds("a"), { bridge, store, finds, commands, model } = s;
    const first = s.net.put(B1, finds[0]!);
    bridge.loads[0]!.answer(await loaded());
    await first;
    // Another start of the program: the same project, but nothing downloaded yet.
    const { surfacePictures } = model as unknown as { surfacePictures: SurfacePictures };
    const later = new NetSurfaces({ bridge, store, pictures: { take: (...a) => surfacePictures.take(...a), averageIn: (f, p) => surfacePictures.averageIn(f, p) }, run: (id, params) => commands.run(id, params) });
    expect(later.inProject(store.getSnapshot(), "a")).toBeNull();
    const again = later.put({ kind: "bodies", targets: { bodies: ["b2"] } }, finds[0]!);
    bridge.loads[1]!.answer(await loaded());
    expect((await again).kind).toBe("done");
    expect(appearancesOf(store.getSnapshot())).toHaveLength(1);
    expect(later.inProject(store.getSnapshot(), "a")).toBe(appearancesOf(store.getSnapshot())[0]!.id);
  });

  it("takes how much of it is metal from the average of the picture for it, which stays out of the project; without one it is no metal", async () => {
    const file = new Uint8Array((await asFile(checker(8))).bytes);
    for (const [metal, metalness] of [[null, 0], [{ file, packed: false }, 0.243], [{ file, packed: true }, 0.8]] as const) {
      const { bridge, net, store, finds, model } = await withFinds("rusty_metal"), base = undoDepth(store), put = net.put(B1, finds[0]!), files = vi.spyOn(model.meshes, "add");
      bridge.loads[0]!.answer({ ...(await loaded()), metal });
      expect((await put).kind).toBe("done");
      expect(appearancesOf(store.getSnapshot())).toMatchObject([{ metalness, roughness: 0.502 }]);
      expect(undoDepth(store)).toBe(base + 1);
      expect(surfacePicturesOf(store.getSnapshot()).map((p) => p.width)).not.toContain(8);
      expect(files.mock.calls.map(([, bytes]) => pictureHeader(bytes)!.width)).not.toContain(8);
    }
    const { bridge, net, store, finds } = await withFinds("rusty_metal"), before = store.getSnapshot(), put = net.put(B1, finds[0]!);
    bridge.loads[0]!.answer({ ...(await loaded()), metal: { file: new Uint8Array([1, 2, 3]), packed: false } });
    expect(await put).toMatchObject({ kind: "refused", refused: { code: "HC-SURFACE-001" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("a second click takes the place of the first; what is stopped, fails or comes when another project is open changes nothing", async () => {
    const { bridge, net, store, finds } = await withFinds("a", "b"), before = store.getSnapshot();
    const kinds = async (...puts: Promise<NetPut>[]): Promise<string[]> => (await Promise.all(puts)).map((p) => p.kind);
    const first = net.put(B1, finds[0]!), second = net.put(B1, finds[1]!);
    bridge.loads[0]!.answer(await loaded());
    await first;
    expect(net.getState().loading?.id).toBe("b");
    net.cancelLoad();
    expect(await kinds(first, second)).toEqual(["cancelled", "cancelled"]);
    const third = net.put(B1, finds[0]!);
    bridge.loads[2]!.answer(offline);
    expect(await third).toEqual(offline);
    expect(store.getSnapshot()).toBe(before);
    expect(net.getState().loading).toBeNull();
    const fourth = net.put(B1, finds[0]!);
    store.load({ ...before, documentId: "00000000-0000-4000-8000-000000000009" });
    const other = store.getSnapshot();
    bridge.loads[3]!.answer(await loaded());
    expect(await kinds(fourth)).toEqual(["cancelled"]);
    expect(store.getSnapshot()).toBe(other);
  });

  it("pictures that cannot be used are refused with their code", async () => {
    const { bridge, net, store, finds } = await withFinds("a"), before = store.getSnapshot(), put = net.put(B1, finds[0]!);
    bridge.loads[0]!.answer({ ...(await loaded()), roughness: new Uint8Array([1, 2, 3]) });
    expect(await put).toMatchObject({ kind: "refused", refused: { code: "HC-SURFACE-001" } });
    await flush();
    expect(store.getSnapshot()).toBe(before);
    expect(net.getState().loading).toBeNull();
  });
});

describe("where a surface came from", () => {
  it("is only taken when it can be one of the service, and only with pictures", async () => {
    expect(["polyhaven/oak_veneer_01", "polyhaven/oak_veneer_01?width=1830.5", "polyhaven/", "polyhaven/../x", "polyhaven/a?width=-1", "polyhaven/a?width=1&b=2", "polyhaven/a\n", "surface/oak", "https://x"].map(isNetOrigin)).toEqual([true, true, false, false, false, false, false, false, false]);
    // Without a width, or with one no surface can have, the origin still counts.
    expect(["polyhaven/a", "polyhaven/a?width=0", "polyhaven/a?width=99999", "polyhaven/a?width=250.5"].map((libraryId) => netOriginOf({ libraryId })?.width)).toEqual([null, null, null, 250.5]);
    expect(netOriginOf({ libraryId: "surface/oaknatural" })).toBeNull();
    const { commands } = ready();
    expect(await commands.run("body.setSurface", { bodies: ["b1"], surface: "oaknatural", origin: "polyhaven/a" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });
});
