import { describe, expect, it } from "vitest";
import { applyUrlPatch, isSettingsTab, parseUrlState } from "../../../app/src/screens/main/url-state.ts";

describe("parseUrlState", () => {
  it("reads the screen, the open sketch and the settings tab", () => {
    expect(parseUrlState("?screen=main&sketch=f12&settings=sketch")).toEqual({ screen: "main", sketch: "f12", settings: "sketch" });
  });

  it("ignores anything that is not exactly one of the known values", () => {
    expect(parseUrlState("?workspace=drawing&sketch=z20")).toMatchObject({ sketch: "z20" });
    expect(parseUrlState("?screen=other&sketch=f0&settings=colours")).toEqual({});
    expect(parseUrlState("?sketch=f1;drop&settings=")).toEqual({});
    expect(parseUrlState("?sketch=../x")).toEqual({});
    expect(parseUrlState("")).toEqual({});
  });

  it("is not confused by the dev parameters", () => {
    expect(parseUrlState("?theme=graphit&mode=dark&lang=en&demo=welcome&settings=display")).toEqual({ settings: "display" });
  });
});

describe("where surfaces are looked for", () => {
  it("keeps the net and nothing else, and never what was searched for", () => {
    expect(parseUrlState("?surfaces=net")).toEqual({ surfaces: "net" });
    expect(parseUrlState("?surfaces=here&query=Holz")).toEqual({});
    expect(applyUrlPatch("?beside=surfaces", { surfaces: "net" })).toContain("surfaces=net");
    expect(applyUrlPatch("?beside=surfaces&surfaces=net", { surfaces: null })).not.toContain("surfaces=net");
  });
});

describe("the tabs of the settings dialog in the address", () => {
  it("knows all six tabs, the 3D view, graphics and navigation tabs included", () => {
    for (const tab of ["display", "view", "graphics", "navigation", "sketch", "updates"]) expect(parseUrlState(`?settings=${tab}`)).toEqual({ settings: tab });
    expect(isSettingsTab("navigation")).toBe(true);
    expect(isSettingsTab("view")).toBe(true);
    expect(isSettingsTab("graphics")).toBe(true);
    expect(isSettingsTab("3d")).toBe(false);
  });

  it("knows the page Darstellung → Linien and its chosen line type, which only counts on that page", () => {
    expect(parseUrlState("?settings=lines")).toEqual({ settings: "lines" });
    expect(parseUrlState("?settings=lines&line=bodyEdge")).toEqual({ settings: "lines", line: "bodyEdge" });
    expect(parseUrlState("?settings=display&line=bodyEdge")).toEqual({ settings: "display" });
    expect(parseUrlState("?settings=lines&line=body-edge;x")).toEqual({ settings: "lines" });
    expect(applyUrlPatch("?screen=main&settings=lines", { line: "gridMajor" })).toBe("?screen=main&settings=lines&line=gridMajor");
    expect(applyUrlPatch("?screen=main&settings=lines&line=gridMajor", { settings: "view", line: null })).toBe("?screen=main&settings=view");
  });

  it("writes the navigation tab and keeps the rest of the address", () => {
    expect(applyUrlPatch("?screen=main&lang=en", { settings: "navigation" })).toBe("?screen=main&lang=en&settings=navigation");
  });

  it("writes the graphics tab, round-trips it and keeps the open sketch", () => {
    const search = applyUrlPatch("?screen=main&sketch=f2&lang=de", { settings: "graphics" });
    expect(search).toBe("?screen=main&sketch=f2&lang=de&settings=graphics");
    expect(parseUrlState(search)).toEqual({ screen: "main", sketch: "f2", settings: "graphics" });
    expect(parseUrlState("?settings=graphic")).toEqual({});
  });
});

describe("applyUrlPatch", () => {
  it("adds, changes and removes only its own keys and keeps the rest", () => {
    expect(applyUrlPatch("?lang=en&theme=graphit", { screen: "main" })).toBe("?lang=en&theme=graphit&screen=main");
    expect(applyUrlPatch("?screen=main&sketch=f1", { sketch: "f3" })).toBe("?screen=main&sketch=f3");
    expect(applyUrlPatch("?screen=main&sketch=f1&lang=de", { sketch: null })).toBe("?screen=main&lang=de");
    expect(applyUrlPatch("?settings=display", { settings: null })).toBe("");
  });

  it("leaves a key alone when the patch does not mention it", () => {
    expect(applyUrlPatch("?screen=main&sketch=f1", { settings: "display" })).toBe("?screen=main&sketch=f1&settings=display");
  });

  it("round-trips through the parser", () => {
    const search = applyUrlPatch(applyUrlPatch("", { screen: "main" }), { sketch: "f7", settings: "sketch" });
    expect(parseUrlState(search)).toEqual({ screen: "main", sketch: "f7", settings: "sketch" });
  });
});

describe("update views in the address", () => {
  it("reads the update view, the news window and the updates tab of the settings", () => {
    expect(parseUrlState("?update=window")).toEqual({ update: "window" });
    expect(parseUrlState("?update=restart&news=1&settings=updates")).toEqual({ update: "restart", news: "1", settings: "updates" });
    expect(parseUrlState("?update=error")).toEqual({ update: "error" });
  });

  it("reads the source of the dialog Alle Änderungen", () => {
    expect(parseUrlState("?changes=app")).toEqual({ changes: "app" });
    expect(parseUrlState("?changes=update&update=window")).toEqual({ changes: "update", update: "window" });
    expect(applyUrlPatch("?lang=de", { changes: "update" })).toBe("?lang=de&changes=update");
    expect(applyUrlPatch("?changes=app", { changes: null })).toBe("");
  });

  it("ignores values that are not exactly known", () => {
    expect(parseUrlState("?update=install&news=yes&settings=update&changes=all")).toEqual({});
  });

  it("writes and removes the keys and round-trips", () => {
    const search = applyUrlPatch(applyUrlPatch("?lang=en&updates-demo=found", { update: "window" }), { news: "1" });
    expect(search).toBe("?lang=en&updates-demo=found&update=window&news=1");
    expect(parseUrlState(search)).toEqual({ update: "window", news: "1" });
    expect(applyUrlPatch(search, { update: null, news: null })).toBe("?lang=en&updates-demo=found");
  });
});
