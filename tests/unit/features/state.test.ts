import { describe, expect, it, vi } from "vitest";
import { createFeaturesStore, featuresFromUrl, featuresToPatch, type FeaturesState } from "../../../app/src/features/state.ts";
import { applyUrlPatch, parseUrlState } from "../../../app/src/screens/main/url-state.ts";

describe("the feature overview in the address", () => {
  it("reads the area and ignores what is not an id", () => {
    expect(parseUrlState("?features=view")).toEqual({ features: "view" });
    expect(parseUrlState("?features=../x")).toEqual({});
    expect(parseUrlState("?features=")).toEqual({});
    expect(parseUrlState("?features=Sketch")).toEqual({});
    expect(parseUrlState("?features=body&about=info")).toEqual({ features: "body", about: "info" });
  });

  it("opens the chosen area, or the first one for an unknown id, and stays closed without the key", () => {
    expect(featuresFromUrl({ features: "install" })).toEqual({ area: "install" });
    expect(featuresFromUrl({ features: "nothing" })).toEqual({ area: "sketch" });
    expect(featuresFromUrl({})).toBeNull();
  });

  it("writes and removes only its own key", () => {
    expect(applyUrlPatch("?lang=de", featuresToPatch({ area: "ui" }))).toBe("?lang=de&features=ui");
    expect(applyUrlPatch("?lang=de&features=ui", featuresToPatch(null))).toBe("?lang=de");
  });
});

describe("the features store", () => {
  it("opens on the first area by default, switches area, closes and remembers the last state", () => {
    const persist = vi.fn<(state: FeaturesState | null) => void>();
    const store = createFeaturesStore(null, persist);
    expect(store.get()).toBeNull();
    store.open();
    expect(store.get()).toEqual({ area: "sketch" });
    store.setArea("view");
    expect(store.get()).toEqual({ area: "view" });
    store.close();
    expect(store.get()).toBeNull();
    expect(store.lastOpen()).toEqual({ area: "view" });
    expect(persist.mock.calls.map((c) => c[0])).toEqual([{ area: "sketch" }, { area: "view" }, null]);
  });

  it("opens on a given area and ignores a switch while closed", () => {
    const store = createFeaturesStore(null);
    store.setArea("body");
    expect(store.get()).toBeNull();
    store.open("general");
    expect(store.get()).toEqual({ area: "general" });
  });

  it("notifies listeners only on a real change", () => {
    const store = createFeaturesStore(null);
    const listener = vi.fn<() => void>();
    const off = store.subscribe(listener);
    store.open("body");
    store.open("body");
    store.close();
    store.close();
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    store.open();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
