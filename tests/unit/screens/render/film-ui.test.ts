// The interface of the films without a window: what the desk of the render workspace brings to the front, and the few things that are worked out for the screen.
import { describe, expect, it } from "vitest";
import { animationEnd, filmAnimation, filmFileName, filmPercent, filmSizeOf, pictureSizeOf } from "../../../../app/src/screens/main/film/film-model.ts";
import { RenderDesk, type RenderNote } from "../../../../app/src/screens/main/render/render-desk.ts";
import type { Animation } from "../../../../app/src/document/types.ts";
import { FakeFilmStore } from "../../../fixtures/film/fake-film-store.ts";

const IDLE = { available: true, phase: "idle", job: null, failure: null, last: null, devices: [], program: null, sandbox: null };

function rig(films = new FakeFilmStore()) {
  let state: Record<string, unknown> = IDLE;
  const session = new Set<() => void>();
  const desk = new RenderDesk({
    session: { getState: () => state, subscribe: (l: () => void) => (session.add(l), () => void session.delete(l)) } as never,
    pictures: { byChecksum: () => undefined, subscribe: () => () => undefined },
    films,
    now: () => 100,
  });
  const notes: RenderNote[] = [];
  desk.listenEnd((note) => notes.push(note));
  desk.connect();
  return {
    desk,
    films,
    notes,
    session: (patch: object) => {
      state = { ...state, ...patch };
      for (const l of session) l();
    },
  };
}

describe("films on the desk of the render workspace", () => {
  it("shows what is being prepared, then the film itself, and says when it is finished", () => {
    const r = rig();
    r.films.set({ preparing: { kind: "turntable", part: 0.2 } });
    expect(r.desk.getState().shown).toEqual({ kind: "film", id: null });
    const film = r.films.put({ phase: "running", count: 4 });
    r.films.set({ preparing: null });
    expect(r.desk.getState().shown).toEqual({ kind: "film", id: film.id });
    r.films.calculate(4);
    expect(r.notes).toEqual(["filmReady"]);
  });

  it("goes back to the model when preparing is cancelled or the film is deleted", async () => {
    const r = rig();
    r.films.set({ preparing: { kind: "turntable", part: 0.2 } });
    r.films.set({ preparing: null });
    expect(r.desk.getState().shown).toBeNull();
    const film = r.films.put({ phase: "running" });
    await r.films.delete(film.id);
    expect(r.desk.getState().shown).toBeNull();
  });

  it("says that a film paused because of a failure, and nothing when the user paused it", async () => {
    const r = rig();
    const film = r.films.put({ phase: "running" });
    await r.films.pause(film.id);
    expect(r.notes).toEqual([]);
    await r.films.resume(film.id);
    r.films.fail({ kind: "film", reason: "picture_lost", detail: "" });
    expect(r.notes).toEqual(["filmPaused"]);
  });

  it("knows which films were paused already when the program started, and never goes on with one by itself", () => {
    const films = new FakeFilmStore();
    const old = films.put({ phase: "paused", done: 12 });
    films.set({ loaded: false });
    const r = rig(films);
    r.films.set({ loaded: true });
    expect([...r.desk.getState().reopened]).toEqual([old.id]);
    expect(r.films.getState().films[0]!.phase).toBe("paused");
    r.desk.reset();
    expect([...r.desk.getState().reopened]).toEqual([old.id]);
  });

  it("does not take a trial picture for a picture of the project", () => {
    const r = rig();
    const job = { id: 1, quality: "draft", sizeName: "small", size: { width: 1280, height: 720 }, part: 0, startedAt: 100, trial: true };
    r.session({ phase: "preparing", job });
    r.session({ phase: "idle", job: null, failure: { kind: "render" } });
    expect(r.desk.getState().shown).toBeNull();
    expect(r.notes).toEqual([]);
  });

  it("opens the tab of a film with it, and ends the preview with any other change", () => {
    const { desk } = rig();
    desk.setMake("turntable");
    expect(desk.getState().panel).toBe("film");
    desk.setPreview(true);
    desk.setPanel("light");
    expect(desk.getState().preview).toBe(false);
    desk.setPreview(true);
    desk.show({ kind: "film", id: "x" });
    expect(desk.getState().preview).toBe(false);
    desk.setPanel("film");
    desk.setMake("picture");
    expect(desk.getState().panel).toBe("light");
  });
});

describe("what a film is made of on the screen", () => {
  const animation = (id: string, moves: { start: number; duration: number }[]) => ({ id, name: id, moves }) as unknown as Animation;

  it("takes an animation only with something that happens in it", () => {
    const all = [animation("a1", []), animation("a2", [{ start: 500, duration: 700 }]), animation("a3", [{ start: 0, duration: 100 }])];
    expect(filmAnimation(all, null)?.id).toBe("a2");
    expect(filmAnimation(all, "a3")?.id).toBe("a3");
    expect(filmAnimation(all, "a1")?.id).toBe("a2");
    expect(filmAnimation([all[0]!], null)).toBeUndefined();
    expect(animationEnd(all[1])).toBe(1200);
    expect(animationEnd(undefined)).toBe(0);
  });

  it("names the saved file after the project the film was made of", () => {
    expect(filmFileName("Regal.hcube", "Drehteller")).toBe("Regal-Drehteller");
    expect(filmFileName("Regal", "Video")).toBe("Regal-Video");
    expect(filmFileName("a/b:c.hcube", "Video")).toBe("a_b_c-Video");
    expect(filmFileName("", "Drehteller")).toBe("Drehteller");
  });

  it("shares the size with the pictures and never says 100 % before the end", () => {
    expect([filmSizeOf("small"), filmSizeOf("fullHd"), filmSizeOf("wqhd"), filmSizeOf("4k")]).toEqual(["hd", "fullHd", "fullHd", "4k"]);
    expect([pictureSizeOf("hd"), pictureSizeOf("fullHd"), pictureSizeOf("4k")]).toEqual(["small", "fullHd", "4k"]);
    expect(filmPercent({ done: 239, count: 240 })).toBe(99);
  });
});
