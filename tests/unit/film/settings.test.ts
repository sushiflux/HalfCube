// The settings of a film and what they would become: pictures, time, room.
import { describe, expect, it } from "vitest";
import { planOf } from "../../../app/src/film/plan.ts";
import { changeFilmSettings, DEFAULT_FILM_SETTINGS, FILM_PIXELS, FREE_RESERVE_BYTES, MAX_TURN_SECONDS, MIN_TURN_SECONDS } from "../../../app/src/film/settings.ts";
import { PictureTimes } from "../../../app/src/render/times.ts";

const plan = (over = {}, { end = 0, films = [] as never[], times = new PictureTimes(), free = null as number | null } = {}) => planOf({ ...DEFAULT_FILM_SETTINGS, ...over }, end, films, times, free);

describe("the settings", () => {
  it("start with a turn of 8 seconds", () => {
    expect(DEFAULT_FILM_SETTINGS).toMatchObject({ kind: "turntable", seconds: 8 });
  });
  it("take only what is possible", () => {
    const change = (patch: object) => changeFilmSettings(DEFAULT_FILM_SETTINGS, patch);
    expect(change({ seconds: 1 }).seconds).toBe(MIN_TURN_SECONDS);
    expect(change({ seconds: 1e9 }).seconds).toBe(MAX_TURN_SECONDS);
    expect(change({ seconds: Number.NaN }).seconds).toBe(8);
    expect(change({ seconds: 5.4 }).seconds).toBe(5);
    expect(change({ size: "8k", quality: "best", direction: "up", kind: "gif", animation: 3, more: 1 })).toEqual(DEFAULT_FILM_SETTINGS);
  });
});

describe("the plan", () => {
  it("does not know the time before a picture of exactly this quality and size was calculated here", () => {
    const times = new PictureTimes();
    times.add("standard", FILM_PIXELS.hd, 5);
    times.add("draft", FILM_PIXELS.fullHd, 5);
    expect(plan({}, { times })).toMatchObject({ count: 240, seconds: 8, time: null });
    times.add("standard", FILM_PIXELS.fullHd, 12);
    expect(plan({}, { times }).time).toEqual({ secondsPerPicture: 12, seconds: 2880 });
  });
  it("takes the mean of a film of this kind of pictures before a single one", () => {
    const times = new PictureTimes();
    times.add("standard", FILM_PIXELS.fullHd, 12);
    const films = [{ quality: "standard", size: "hd", secondsPerPicture: 1 }, { quality: "standard", size: "fullHd", secondsPerPicture: null }, { quality: "standard", size: "fullHd", secondsPerPicture: 10 }] as never[];
    expect(plan({}, { times, films }).time?.secondsPerPicture).toBe(10);
  });
  it("counts an animation by its length, and nothing without one", () => {
    expect(plan({ kind: "animation", animation: "z1" }, { end: 5000 })).toMatchObject({ count: 151, seconds: 5 });
    expect(plan({ kind: "animation", animation: null }, { end: 5000 }).count).toBe(0);
    expect(plan({ kind: "animation", animation: "z1" }).count).toBe(0);
  });
  it("says whether there is room, leaving some for the rest of the computer", () => {
    const { bytes } = plan();
    expect(bytes).toBe(240 * 1920 * 1080);
    expect(plan({}, { free: bytes + FREE_RESERVE_BYTES }).fits).toBe(true);
    expect(plan({}, { free: bytes + FREE_RESERVE_BYTES - 1 }).fits).toBe(false);
    expect(plan().fits).toBeNull();
  });
});
