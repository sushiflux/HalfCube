// The decisions behind the node "Ansichten" of the browser tree: the digit key slots, the key picker's note, the context menu entries,
// arrow keys on a grid, the rule for a typed name, where a popover goes, the tree rows and the address.
import { describe, expect, it } from "vitest";
import type { NamedView, ViewPose } from "../../../app/src/document/types.ts";
import { MAX_VIEW_NAME_LENGTH } from "../../../app/src/document/views.ts";
import { viewRowId, viewRows, VIEWS_ROW_ID } from "../../../app/src/screens/main/tree-model.ts";
import { applyUrlPatch, isViewOp, parseUrlState } from "../../../app/src/screens/main/url-state.ts";
import { keySlots, moveOnGrid, nameRuleIssue, pickerNote, placePopover, STRIP_KEYS, usedKeyCount, viewMenuEntries } from "../../../app/src/screens/main/view-list-model.ts";

const pose: ViewPose = { target: { x: 0, y: 0, z: 0 }, eye: { x: 1, y: -1, z: 1 }, up: { x: 0, y: 0, z: 1 }, projection: "perspective", orthoHeight: 100 };
const view = (id: string, name: string, key: NamedView["key"]): NamedView => ({ id, name, key, pose });

const views = [view("v1", "Übersicht", "1"), view("v2", "Halter", "2"), view("v3", "Lüftung", null)];

describe("keySlots", () => {
  it("lists the ten keys in the order of the digit row, with the view on each and whether the camera stands on it", () => {
    const slots = keySlots(views, new Set(["v2"]));
    expect(slots.map((s) => s.key)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"]);
    expect(slots[0]).toMatchObject({ key: "1", view: { id: "v1" }, current: false });
    expect(slots[1]).toMatchObject({ key: "2", view: { id: "v2" }, current: true });
    expect(slots[2]).toMatchObject({ key: "3", view: null, current: false });
    expect(slots[9]).toMatchObject({ key: "0", view: null });
  });

  it("counts only views that sit on a key", () => {
    expect(usedKeyCount(views)).toBe(2);
    expect(usedKeyCount([])).toBe(0);
  });
});

describe("pickerNote", () => {
  it("is the hint while no key is under the pointer or focus", () => {
    expect(pickerNote(views, "v3", null)).toEqual({ kind: "hint" });
  });

  it("says a key is free, is the view's own, or belongs to another view", () => {
    expect(pickerNote(views, "v3", "4")).toEqual({ kind: "free", key: "4" });
    expect(pickerNote(views, "v1", "1")).toEqual({ kind: "own", key: "1" });
    expect(pickerNote(views, "v3", "2")).toMatchObject({ kind: "taken", key: "2", other: { id: "v2", name: "Halter" } });
  });
});

describe("viewMenuEntries", () => {
  it("lists jump, update, rename, key, remove key and delete, with separators and the delete entry marked", () => {
    const entries = viewMenuEntries(views[0]!, { hasCamera: true });
    expect(entries.map((e) => e.action)).toEqual(["jump", "update", "rename", "assignKey", "removeKey", "delete"]);
    expect(entries.filter((e) => e.separatorAbove).map((e) => e.action)).toEqual(["rename", "delete"]);
    expect(entries.filter((e) => e.danger).map((e) => e.action)).toEqual(["delete"]);
    expect(entries.every((e) => e.enabled)).toBe(true);
  });

  it("disables jump and update without a camera, and remove key for a view without a key", () => {
    const noCamera = viewMenuEntries(views[0]!, { hasCamera: false });
    expect(noCamera.filter((e) => !e.enabled).map((e) => e.action)).toEqual(["jump", "update"]);
    const noKey = viewMenuEntries(views[2]!, { hasCamera: true });
    expect(noKey.filter((e) => !e.enabled).map((e) => e.action)).toEqual(["removeKey"]);
  });
});

describe("moveOnGrid", () => {
  it("steps left and right by one and stops at the ends", () => {
    expect(moveOnGrid(3, "ArrowRight", 5, 10)).toBe(4);
    expect(moveOnGrid(3, "ArrowLeft", 5, 10)).toBe(2);
    expect(moveOnGrid(0, "ArrowLeft", 5, 10)).toBe(0);
    expect(moveOnGrid(9, "ArrowRight", 5, 10)).toBe(9);
  });

  it("jumps a whole row up and down and stays where there is no row", () => {
    expect(moveOnGrid(2, "ArrowDown", 5, 10)).toBe(7);
    expect(moveOnGrid(7, "ArrowUp", 5, 10)).toBe(2);
    expect(moveOnGrid(7, "ArrowDown", 5, 10)).toBe(7);
    expect(moveOnGrid(2, "ArrowUp", 5, 10)).toBe(2);
  });

  it("goes to the first and the last cell with Home and End and ignores other keys", () => {
    expect(moveOnGrid(4, "Home", 5, 10)).toBe(0);
    expect(moveOnGrid(4, "End", 5, 10)).toBe(9);
    expect(moveOnGrid(4, "a", 5, 10)).toBe(4);
    expect(STRIP_KEYS).toHaveLength(10);
  });
});

describe("nameRuleIssue", () => {
  it("is null for a good name and names the rule with the current state otherwise", () => {
    expect(nameRuleIssue("Halter von oben")).toBeNull();
    expect(nameRuleIssue("")).toEqual({ key: "rules.required" });
    expect(nameRuleIssue("  ")).toEqual({ key: "rules.required" });
    expect(nameRuleIssue("x".repeat(MAX_VIEW_NAME_LENGTH + 4))).toEqual({ key: "rules.tooLong", params: { current: MAX_VIEW_NAME_LENGTH + 4, max: MAX_VIEW_NAME_LENGTH } });
    expect(nameRuleIssue("x".repeat(MAX_VIEW_NAME_LENGTH))).toBeNull();
  });
});

describe("placePopover", () => {
  const win = { width: 1000, height: 700 };
  const size = { width: 300, height: 200 };

  it("puts the popover where it was asked for when it fits", () => {
    expect(placePopover({ x: 100, y: 100 }, 80, size, win)).toEqual({ left: 100, top: 100 });
  });

  it("pushes it left from the right edge and keeps a margin on the left", () => {
    expect(placePopover({ x: 900, y: 100 }, 80, size, win)).toEqual({ left: 692, top: 100 });
    expect(placePopover({ x: -50, y: 100 }, 80, size, win)).toEqual({ left: 8, top: 100 });
  });

  it("goes above the anchor row when there is no room below", () => {
    expect(placePopover({ x: 100, y: 600 }, 580, size, win)).toEqual({ left: 100, top: 380 });
    expect(placePopover({ x: 100, y: 600 }, 100, size, win).top).toBe(8);
  });
});

describe("viewRows", () => {
  it("is the closed node with its count alone when it is closed", () => {
    const rows = viewRows(views, false, { views: "Ansichten" });
    expect(rows).toEqual([{ id: VIEWS_ROW_ID, kind: "views", label: "Ansichten", depth: 0, hasChildren: true, expanded: false, count: 3 }]);
  });

  it("lists one row per view in the order they were saved when it is open, one level below the node", () => {
    const rows = viewRows(views, true, { views: "Ansichten" });
    expect(rows.map((r) => [r.id, r.kind, r.depth, r.label])).toEqual([
      ["views", "views", 0, "Ansichten"],
      ["view:v1", "view", 1, "Übersicht"],
      ["view:v2", "view", 1, "Halter"],
      ["view:v3", "view", 1, "Lüftung"],
    ]);
    expect(rows[1]?.viewId).toBe("v1");
    expect(viewRowId("v9")).toBe("view:v9");
  });

  it("shows the node with a count of 0 for a document without views", () => {
    expect(viewRows([], true, { views: "Views" })).toEqual([{ id: "views", kind: "views", label: "Views", depth: 0, hasChildren: true, expanded: true, count: 0 }]);
  });
});

describe("the open edit of a view in the address", () => {
  it("reads the view and what is open on it, only as a pair", () => {
    expect(parseUrlState("?screen=main&view=v3&viewop=rename")).toEqual({ screen: "main", view: "v3", viewop: "rename" });
    expect(parseUrlState("?view=v12&viewop=key")).toEqual({ view: "v12", viewop: "key" });
    expect(parseUrlState("?view=v3&viewop=delete")).toEqual({ view: "v3", viewop: "delete" });
    expect(parseUrlState("?view=v3")).toEqual({});
    expect(parseUrlState("?viewop=rename")).toEqual({});
  });

  it("ignores anything that is not a view id or a known edit", () => {
    expect(parseUrlState("?view=f3&viewop=rename")).toEqual({});
    expect(parseUrlState("?view=v0&viewop=rename")).toEqual({});
    expect(parseUrlState("?view=v3;drop&viewop=rename")).toEqual({});
    expect(parseUrlState("?view=v3&viewop=explode")).toEqual({});
    expect(isViewOp("rename")).toBe(true);
    expect(isViewOp("move")).toBe(false);
  });

  it("writes both keys together, removes both together and keeps the rest of the address", () => {
    const opened = applyUrlPatch("?screen=main&lang=en", { view: "v4", viewop: "rename" });
    expect(opened).toBe("?screen=main&lang=en&view=v4&viewop=rename");
    expect(parseUrlState(opened)).toEqual({ screen: "main", view: "v4", viewop: "rename" });
    expect(applyUrlPatch(opened, { view: null, viewop: null })).toBe("?screen=main&lang=en");
  });
});
