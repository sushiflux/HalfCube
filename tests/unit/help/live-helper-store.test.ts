// The store of the live helper: opening the intro and a run of hints marks them as seen at once and remembers it (in the settings, and in memory when the settings refuse),
// the restart forgets everything and asks for the intro, and the requests of the question mark are counted so each one is answered.
import { describe, expect, it } from "vitest";
import { createPreferences, type PreferenceStorage } from "../../../app/src/prefs/preferences.ts";
import { createHelperStore } from "../../../app/src/help/live-helper-store.ts";
import { HELP_SEEN_KEY } from "../../../app/src/prefs/setting-keys.ts";

function memoryStorage(initial: Record<string, string> = {}): PreferenceStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

describe("the intro", () => {
  it("opens at its first step and counts, with the hints of the main window, as seen at once", () => {
    const storage = memoryStorage();
    const store = createHelperStore(createPreferences(() => storage, ""));
    expect(store.get().seen.size).toBe(0);
    store.openIntro();
    expect(store.get().intro).toBe(0);
    expect([...store.get().seen]).toEqual(["intro", "main"]);
    expect(storage.data.get(HELP_SEEN_KEY)).toBe("intro,main");
  });

  it("moves between its six steps and never past them", () => {
    const store = createHelperStore(createPreferences(() => memoryStorage(), ""));
    store.openIntro();
    store.introTo(3);
    expect(store.get().intro).toBe(3);
    store.introTo(99);
    expect(store.get().intro).toBe(5);
    store.introTo(-4);
    expect(store.get().intro).toBe(0);
    store.closeIntro();
    expect(store.get().intro).toBeNull();
    store.introTo(2);
    expect(store.get().intro).toBeNull();
  });

  it("is not opened again by itself after a restart of the program: what was seen is read back", () => {
    const storage = memoryStorage({ [HELP_SEEN_KEY]: "intro,main" });
    const store = createHelperStore(createPreferences(() => storage, ""));
    expect([...store.get().seen]).toEqual(["intro", "main"]);
  });

  it("a request opens it although it was seen, and opening clears the request", () => {
    const store = createHelperStore(createPreferences(() => memoryStorage({ [HELP_SEEN_KEY]: "intro,main" }), ""));
    store.requestIntro();
    expect(store.get().introRequested).toBe(true);
    store.openIntro();
    expect(store.get().introRequested).toBe(false);
  });
});

describe("the hints", () => {
  it("a run starts at the first hint, marks its view as seen and ends", () => {
    const storage = memoryStorage({ [HELP_SEEN_KEY]: "intro,main" });
    const store = createHelperStore(createPreferences(() => storage, ""));
    store.startHints("sketch", "draw", true);
    expect(store.get().hints).toEqual({ view: "sketch", current: "draw", auto: true });
    expect(storage.data.get(HELP_SEEN_KEY)).toBe("intro,main,sketch");
    store.setHint("finish");
    expect(store.get().hints?.current).toBe("finish");
    store.endHints();
    expect(store.get().hints).toBeNull();
  });

  it("the question mark's requests are counted, so every request is answered", () => {
    const store = createHelperStore(createPreferences(() => memoryStorage(), ""));
    const before = store.get().hintsRequests;
    store.requestHints();
    store.requestHints();
    expect(store.get().hintsRequests).toBe(before + 2);
  });
});

describe("the restart of the settings", () => {
  it("forgets everything that was seen, removes the stored value and asks for the intro", () => {
    const storage = memoryStorage({ [HELP_SEEN_KEY]: "intro,main,sketch" });
    const store = createHelperStore(createPreferences(() => storage, ""));
    store.restartAll();
    expect(store.get().seen.size).toBe(0);
    expect(store.get().introRequested).toBe(true);
    expect(storage.data.has(HELP_SEEN_KEY)).toBe(false);
  });
});

describe("a settings store that refuses", () => {
  it("keeps what was seen in memory for the running session", () => {
    const refusing: PreferenceStorage = {
      getItem: () => {
        throw new Error("locked");
      },
      setItem: () => {
        throw new Error("locked");
      },
      removeItem: () => {
        throw new Error("locked");
      },
    };
    const preferences = createPreferences(() => refusing, "");
    const store = createHelperStore(preferences);
    store.openIntro();
    expect(preferences.get(HELP_SEEN_KEY)).toBe("intro,main");
    expect(preferences.persistent).toBe(false);
    // A second store on the same preferences (a reload of the window in the same session) reads it back and does not open the intro again.
    expect([...createHelperStore(preferences).get().seen]).toEqual(["intro", "main"]);
  });
});
