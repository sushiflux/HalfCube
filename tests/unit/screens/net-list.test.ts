// The list of surfaces from the net, without a window: the words of a search, sizes, the unused tiles that can be taken out, and the preview of the window, which
// downloads without changing the document and lets go of every picture.
import { describe, expect, it } from "vitest";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { shippedLibrary } from "../../../app/src/materials/shipped.ts";
import { SurfacePictures } from "../../../app/src/materials/surface-pictures.ts";
import type { NetFind } from "../../../app/src/net-surfaces/net-surfaces.ts";
import { NET_SURFACE_CODES } from "../../../app/src/net-surfaces/types.ts";
import { loadedText, megabytes, netIdOf, netValue, searchWords } from "../../../app/src/screens/main/surfaces/net-model.ts";
import { NetPreview } from "../../../app/src/screens/main/surfaces/net-preview.ts";
import { startSettings } from "../../../app/src/screens/main/surfaces/pattern-model.ts";
import { surfaceSections } from "../../../app/src/screens/main/surfaces/surface-catalogue.ts";
import { FakeNetBridge, found, loaded } from "../../fixtures/net-surfaces/bridge.ts";
import { setup } from "../commands/helpers.ts";

const color = { checksum: "c".repeat(64), type: "png", width: 8, height: 8, bytes: 10 } as const;
const own = (id: string, libraryId?: string) => ({ id, name: id, baseColor: "#808080", metalness: 0, roughness: 0.5, source: "custom", ...(libraryId ? { libraryId } : {}), texture: { color, tileWidth: 1830, tileHeight: 1830, rotation: 0 } });

describe("the words and sizes", () => {
  it("names the text, the kind, both or nothing, and shortens a long text", () => {
    expect([searchWords(" Stoff ", ""), searchWords("", "Holz"), searchWords("alt", "Holz"), searchWords("", "")]).toEqual(["Stoff", "Holz", "alt · Holz", ""]);
    expect(searchWords("x".repeat(60), "")).toBe(`${"x".repeat(28)}…`);
  });
  it("never says a download has no size", () => {
    expect([megabytes(40_000, true), megabytes(1_510_000, true), megabytes(12_940_000, false), loadedText(0, false)]).toEqual(["0,1", "1,5", "12.9", "0.0"]);
  });
  it("keeps the value of a find apart from every other", () => {
    expect([netIdOf(netValue("denim")), netIdOf("doc:y1"), netIdOf("surface:oak")]).toEqual(["denim", null, null]);
  });
});

describe("a surface from the net in the project", () => {
  it("goes back to its real size, not to the one of an own picture; without a note of it the size stays", () => {
    expect(startSettings(own("y1", "polyhaven/denim?width=550") as never)).toEqual({ size: 550, rotation: 0, strength: 1, seamless: false });
    expect(startSettings(own("y1", "polyhaven/denim") as never)).toMatchObject({ size: 1830, rotation: 0, strength: 1, seamless: false });
    expect(startSettings(own("y1") as never)).toMatchObject({ size: 100 });
  });
  it("can be taken out only when no body, no face and no material uses it", () => {
    const doc = {
      appearances: [own("y1"), own("y2"), own("y3"), own("y4", "polyhaven/denim")],
      materials: [{ id: "m1", name: "M", density: 1, appearance: "y3" }],
      components: [{ id: "root", name: "Teil", bodies: [{ id: "b1", name: "A", createdBy: "f1", visible: true, appearance: "y1", faceAppearances: [{ face: "x", appearance: "y2" }] }] }],
    } as unknown as HalfCubeDocument;
    const [project] = surfaceSections(doc, shippedLibrary(), { query: "", kind: "", language: "de", noneName: "Keine" });
    expect(project!.tiles.filter((x) => x.unused !== undefined).map((x) => x.unused)).toEqual(["y4"]);
  });
});

describe("the preview of the window", () => {
  const ready = () => {
    const { model, store } = setup();
    const surfacePictures = new SurfacePictures(model.meshes, { decode: (_f, { width, height }) => Promise.resolve({ width, height, rgba: new Uint8Array(width * height * 4).fill(128) }) });
    const bridge = new FakeNetBridge(), preview = new NetPreview({ document: store, surfacePictures }, bridge);
    return { store, bridge, preview, find: found("denim", { name: "Denim", width: 2000 }) as unknown as NetFind };
  };
  it("brings the surface with its three pictures and its origin, and leaves the document alone", async () => {
    const { store, bridge, preview, find } = ready(), before = store.getSnapshot();
    const work = preview.bring(find);
    bridge.loads[0]!.answer(await loaded());
    const got = await work;
    if (!("surface" in got)) throw new Error(got.kind);
    expect(got.surface).toMatchObject({ name: "Denim", libraryId: "polyhaven/denim?width=2000", texture: { tileWidth: 2000 } });
    expect(Object.keys(got.surface.texture!)).toEqual(expect.arrayContaining(["color", "roughness", "height"]));
    expect(store.getSnapshot()).toBe(before);
    got.release();
  });
  it("says why nothing came, and stops what is on its way when the window closes", async () => {
    const { bridge, preview, find } = ready(), first = preview.bring(find);
    bridge.loads[0]!.answer({ kind: "failed", error: { code: NET_SURFACE_CODES.offline, systemText: "x" } });
    expect(await first).toMatchObject({ kind: "failed" });
    const second = preview.bring(find);
    preview.dispose();
    expect(await second).toEqual({ kind: "cancelled" });
    expect(bridge.cancelled).toEqual(["load"]);
  });
});
