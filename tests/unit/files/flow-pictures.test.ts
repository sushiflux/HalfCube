// The rendered pictures of a project in the file flow: they go into the file and come back from it, neither a reload of the page nor a restored backup nor a
// change while the file is written loses one unnoticed, and they are never part of the automatic backup.
import { describe, expect, it, vi } from "vitest";
import { ProjectPictures, type ProjectPicture } from "../../../app/src/render/pictures.ts";
import { edit, engineError, newDoc, opened, rig, saved } from "./flow-helpers.ts";

const picture = (n: number): ProjectPicture => ({ checksum: String(n).padStart(64, "0"), width: 16, height: 16, createdAt: "2026-12-24T10:00:00.000Z", mood: "studio", quality: "draft", samples: 8, transparent: false, stopped: false, bytes: new Uint8Array([n]) });

function withPictures(options: Parameters<typeof rig>[0] = {}) {
  const pictures = new ProjectPictures();
  const replaced = vi.fn<() => void>();
  return { ...rig({ ...options, pictures, replaced }), pictures, replaced };
}

describe("saving", () => {
  it("hands the pictures to the file; one that is finished while it is written leaves the project unsaved", async () => {
    const r = withPictures();
    r.pictures.add(picture(1));
    r.store.markUnsaved();
    r.bridge.saveResults.push(saved());
    expect(await r.flow.save()).toBe("done");
    expect(r.engine.pack.mock.calls[0]![2]).toEqual([picture(1)]);
    expect(r.store.isDirty).toBe(false);

    r.bridge.save.mockImplementationOnce(async () => {
      r.pictures.add(picture(2));
      return saved();
    });
    edit(r.store);
    expect(await r.flow.save()).toBe("done");
    expect(r.engine.pack.mock.calls[1]![2]).toEqual([picture(1)]);
    expect(r.store.isDirty).toBe(true);
  });
});

describe("opening", () => {
  it("brings the pictures of the file and ends what was being made for the project before", async () => {
    const r = withPictures();
    r.pictures.add(picture(1));
    r.bridge.openResults.push(opened());
    r.engine.unpacks.push({ doc: newDoc("00000000-0000-4000-8000-000000000002"), pictures: [picture(2), picture(3)] });
    expect(await r.flow.open()).toBe("done");
    expect(r.pictures.list()).toEqual([picture(2), picture(3)]);
    expect(r.replaced).toHaveBeenCalledTimes(1);
    expect(r.store.isDirty).toBe(false);
  });

  it("a file that cannot be read leaves pictures and work as they are", async () => {
    const r = withPictures();
    r.pictures.add(picture(1));
    r.bridge.openResults.push(opened());
    r.engine.unpacks.push(engineError("damaged_project_file", "broken"));
    expect(await r.flow.open()).toBe("failed");
    expect(r.pictures.list()).toEqual([picture(1)]);
    expect(r.replaced).not.toHaveBeenCalled();
  });
});

describe("after a restored backup, which has no pictures", () => {
  const restored = async () => {
    const r = withPictures();
    const doc = newDoc("00000000-0000-4000-8000-000000000003");
    r.bridge.restoreResults.push({ kind: "restored", id: "a", displayName: "Halter.hcube", bytes: new Uint8Array([1]), original: { token: "tok-9", displayName: "Halter.hcube", displayPath: "C:\\work\\Halter.hcube", lock: "held" }, originalGone: false });
    r.engine.unpacks.push({ doc });
    expect(await r.flow.restoreEntry("a")).toBe("done");
    r.pictures.add(picture(5));
    return { ...r, doc };
  };

  it("a save first fetches them from the file, so it does not write the file without them", async () => {
    const r = await restored();
    r.bridge.openResults.push(opened("tok-9"));
    r.engine.unpacks.push({ doc: r.doc, pictures: [picture(1), picture(2)] });
    r.bridge.saveResults.push(saved("tok-9"));
    expect(await r.flow.save()).toBe("done");
    expect(r.engine.pack.mock.calls.at(-1)![2]).toEqual([picture(1), picture(2), picture(5)]);
  });

  it("a file that cannot be read keeps the save from going through, with its reason, but not forever", async () => {
    const r = await restored();
    for (const [i, outcome] of (["failed", "failed", "done"] as const).entries()) {
      r.bridge.openResults.push(opened("tok-9"));
      r.engine.unpacks.push(engineError("damaged_project_file", "broken"));
      if (outcome === "done") r.bridge.saveResults.push(saved("tok-9"));
      expect(await r.flow.save(), `try ${i + 1}`).toBe(outcome);
      expect(r.asker.problems()).toHaveLength(Math.min(i + 1, 2));
    }
    expect(r.engine.pack.mock.calls.at(-1)![2]).toEqual([picture(5)]);
  });
});
