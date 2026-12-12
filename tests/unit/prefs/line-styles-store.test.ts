// The store of the user's line styles: reads every theme and mode at the start, applies a change at once and writes it after a short rest, resets one theme
// and mode without touching the others.
import { describe, expect, it } from "vitest";
import { lineStylesKey } from "../../../app/src/prefs/line-styles-schema.ts";
import { createLineStylesStore, LINE_STYLES_WRITE_DELAY_MS } from "../../../app/src/prefs/line-styles-store.ts";

function fakePreferences(start: Record<string, string> = {}) {
  const values = new Map(Object.entries(start));
  return {
    values,
    get: (key: string) => values.get(key),
    set: (key: string, value: string) => void values.set(key, value),
    remove: (key: string) => void values.delete(key),
  };
}

function fakeTimers() {
  const waiting = new Map<number, { run: () => void; ms: number }>();
  let next = 1;
  return {
    waiting,
    set: (run: () => void, ms: number) => {
      waiting.set(next, { run, ms });
      return next++;
    },
    clear: (handle: unknown) => void waiting.delete(handle as number),
    runAll: () => {
      for (const [id, job] of [...waiting]) {
        waiting.delete(id);
        job.run();
      }
    },
  };
}

describe("the line styles store", () => {
  it("reads what is stored, ignoring a text that is not valid", () => {
    const preferences = fakePreferences({
      [lineStylesKey("praezision", "light")]: '{"bodyEdge":{"c":"#ff00ff"}}',
      [lineStylesKey("graphit", "dark")]: '{"bodyEdge":{"c":"red"}}',
    });
    const store = createLineStylesStore({ preferences, timers: fakeTimers() });
    expect(store.get("praezision", "light")).toEqual({ bodyEdge: { c: "#ff00ff" } });
    expect(store.get("praezision", "dark")).toEqual({});
    expect(store.get("graphit", "dark")).toEqual({});
  });

  it("applies a change at once and writes it only after the rest", () => {
    const preferences = fakePreferences();
    const timers = fakeTimers();
    const store = createLineStylesStore({ preferences, timers });
    let heard = 0;
    store.subscribe(() => heard++);
    const before = store.getState();
    store.setLine("praezision", "dark", "gridMajor", { c: "#00ff00", w: 2 });
    store.setLine("praezision", "dark", "gridMajor", { c: "#00ff00", w: 2 });
    expect(heard).toBe(1);
    expect(store.getState()).not.toBe(before);
    expect(store.get("praezision", "dark")).toEqual({ gridMajor: { c: "#00ff00", w: 2 } });
    expect(preferences.values.size).toBe(0);
    expect([...timers.waiting.values()].map((j) => j.ms)).toEqual([LINE_STYLES_WRITE_DELAY_MS]);
    timers.runAll();
    expect(preferences.values.get(lineStylesKey("praezision", "dark"))).toBe('{"gridMajor":{"c":"#00ff00","w":2}}');
  });

  it("flush writes at once; a line set back removes the key when nothing is left", () => {
    const preferences = fakePreferences();
    const store = createLineStylesStore({ preferences, timers: fakeTimers() });
    store.setLine("skizze", "light", "bodyEdge", { c: "#112233" });
    store.flush();
    expect(preferences.values.get(lineStylesKey("skizze", "light"))).toBe('{"bodyEdge":{"c":"#112233"}}');
    store.setLine("skizze", "light", "bodyEdge", undefined);
    store.flush();
    expect(preferences.values.has(lineStylesKey("skizze", "light"))).toBe(false);
  });

  it("reset all clears one theme and mode and writes at once; the other mode and themes keep theirs", () => {
    const preferences = fakePreferences({
      [lineStylesKey("praezision", "light")]: '{"bodyEdge":{"c":"#ff00ff"},"hover":{"w":3}}',
      [lineStylesKey("praezision", "dark")]: '{"bodyEdge":{"c":"#00ffff"}}',
      [lineStylesKey("graphit", "light")]: '{"axisX":{"c":"#ff0000"}}',
    });
    const store = createLineStylesStore({ preferences, timers: fakeTimers() });
    store.resetAll("praezision", "light");
    expect(store.get("praezision", "light")).toEqual({});
    expect(preferences.values.has(lineStylesKey("praezision", "light"))).toBe(false);
    expect(store.get("praezision", "dark")).toEqual({ bodyEdge: { c: "#00ffff" } });
    expect(store.get("graphit", "light")).toEqual({ axisX: { c: "#ff0000" } });
  });
});
