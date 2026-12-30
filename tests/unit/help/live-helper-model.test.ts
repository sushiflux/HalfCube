// The logic of the live helper without a window: what is remembered as seen, the hints of each view and how a run moves over the ones that are not on the page, and when
// the helper may open by itself (never over a dialog, a running command or the screens before the main window).
import { describe, expect, it } from "vitest";
import {
  autoStart,
  formatSeen,
  HINT_ORDER,
  HINT_VIEWS,
  hintAfter,
  hintBefore,
  INTRO_STEPS,
  isFree,
  parseSeen,
  runPosition,
  SEEN_IDS,
  visibleHints,
  type HelperGate,
  type HintId,
} from "../../../app/src/help/live-helper-model.ts";
import { catalogues, lookup } from "../../../app/src/i18n/core.ts";
import { HELP_SEEN_KEY, isSettingValue } from "../../../app/src/prefs/setting-keys.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";

const free: HelperGate = { ready: true, dialogOpen: false, busy: false };

describe("what has been seen", () => {
  it("is stored as a list of names in a fixed order and read back the same", () => {
    expect(formatSeen(new Set(["sketch", "intro"]))).toBe("intro,sketch");
    expect([...parseSeen("intro,main,sketch")]).toEqual(["intro", "main", "sketch"]);
    expect(formatSeen(new Set())).toBe("");
  });

  it("fits the stored setting with every view seen", () => {
    expect(isSettingValue(HELP_SEEN_KEY, formatSeen(new Set(SEEN_IDS)))).toBe(true);
  });

  it("ignores words that are no item, so an old or damaged value is harmless", () => {
    expect([...parseSeen("intro, bogus ,,main")]).toEqual(["intro", "main"]);
    expect(parseSeen(undefined).size).toBe(0);
    expect(parseSeen("").size).toBe(0);
  });
});

describe("the hints of a view", () => {
  it("each view has its list, the last one is the help (it carries the button of the manual), and the main window has about six and the sketch mode about seven", () => {
    expect(HINT_ORDER.main).toHaveLength(6);
    expect(HINT_ORDER.sketch).toHaveLength(7);
    for (const view of HINT_VIEWS) expect(HINT_ORDER[view].at(-1)).toBe("help");
  });

  it("every hint of every view has a title and a text in both languages", () => {
    for (const language of ["de", "en"] as const) {
      for (const view of HINT_VIEWS) {
        for (const id of HINT_ORDER[view]) {
          for (const field of ["title", "text"]) {
            const text = lookup(catalogues[language], `main.liveHelper.hints.${view}.${id}.${field}` as MessageKey);
            expect(text, `${language} ${view}.${id}.${field}`).toBeTruthy();
          }
        }
      }
    }
  });

  it("the intro has a title and a text for each of its steps in both languages", () => {
    for (const language of ["de", "en"] as const) {
      for (const step of ["welcome", "sketch", "draw", "extrude", "view", "help"]) {
        expect(lookup(catalogues[language], `main.liveHelper.intro.steps.${step}.title` as MessageKey)).toBeTruthy();
        expect(lookup(catalogues[language], `main.liveHelper.intro.steps.${step}.text` as MessageKey)).toBeTruthy();
      }
    }
    expect(INTRO_STEPS).toBe(6);
  });
});

describe("skipping a control that is not on the page", () => {
  const onPage = (...ids: HintId[]) => (id: HintId) => ids.includes(id);

  it("keeps only the hints whose control is shown, in their order", () => {
    expect(visibleHints("main", onPage("timeline", "start", "help"))).toEqual(["start", "timeline", "help"]);
    expect(visibleHints("sketch", onPage())).toEqual([]);
  });

  it("goes on to the next hint that is on the page and back to the previous one", () => {
    const visible = visibleHints("main", onPage("start", "browser", "help"));
    expect(hintAfter("main", "start", visible)).toBe("browser");
    expect(hintAfter("main", "browser", visible)).toBe("help");
    expect(hintAfter("main", "help", visible)).toBeNull();
    expect(hintBefore("main", "help", visible)).toBe("browser");
    expect(hintBefore("main", "start", visible)).toBeNull();
  });

  it("a current hint that went away counts as the next one that is there, so x of y never points at nothing", () => {
    const visible: HintId[] = ["start", "help"];
    expect(runPosition("main", "tools", visible)).toEqual({ index: 2, total: 2, last: true, id: "help" });
    expect(runPosition("main", "start", visible)).toEqual({ index: 1, total: 2, last: false, id: "start" });
  });

  it("a run with nothing from here on has no position (the host goes back or ends it)", () => {
    expect(runPosition("main", "help", ["start"])).toMatchObject({ id: null, index: 0 });
  });
});

describe("waiting", () => {
  it("is free only when the main window is the thing on the screen: no loading or welcome screen, no dialog, no running command", () => {
    expect(isFree(free)).toBe(true);
    expect(isFree({ ...free, ready: false })).toBe(false);
    expect(isFree({ ...free, dialogOpen: true })).toBe(false);
    expect(isFree({ ...free, busy: true })).toBe(false);
  });

  const input = { view: "main", seen: new Set<never>(), introRequested: false, open: false, gate: free } as const;

  it("the intro opens by itself on the first start, once", () => {
    expect(autoStart(input)).toEqual({ kind: "intro" });
    expect(autoStart({ ...input, seen: parseSeen("intro,main") })).toBeNull();
  });

  it("the intro waits while a dialog, a running command or the welcome screen owns the screen", () => {
    expect(autoStart({ ...input, gate: { ...free, dialogOpen: true } })).toBeNull();
    expect(autoStart({ ...input, gate: { ...free, busy: true } })).toBeNull();
    expect(autoStart({ ...input, gate: { ...free, ready: false } })).toBeNull();
  });

  it("nothing opens over the intro or a run of hints that is open", () => {
    expect(autoStart({ ...input, open: true })).toBeNull();
  });

  it("an asked-for intro opens although it was seen (the welcome screen's tour, the restart)", () => {
    expect(autoStart({ ...input, seen: parseSeen("intro,main"), introRequested: true })).toEqual({ kind: "intro" });
  });

  it("the hints of the main window never start by themselves, not even before they were seen", () => {
    expect(autoStart({ ...input, seen: parseSeen("intro") })).toBeNull();
  });

  it("the hints of another view start by themselves on its first visit, once, and after the intro", () => {
    const sketch = { ...input, view: "sketch" } as const;
    expect(autoStart({ ...sketch, seen: parseSeen("intro,main") })).toEqual({ kind: "hints", view: "sketch" });
    expect(autoStart({ ...sketch, seen: parseSeen("intro,main,sketch") })).toBeNull();
    // The intro comes first.
    expect(autoStart(sketch)).toEqual({ kind: "intro" });
    // And they wait like the intro.
    expect(autoStart({ ...sketch, seen: parseSeen("intro,main"), gate: { ...free, busy: true } })).toBeNull();
  });
});
