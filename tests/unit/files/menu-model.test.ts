// The Datei menu as data: the entries, which are usable, the shortcuts and the arrow-key movement.
import { describe, expect, it } from "vitest";
import { entryEnabled, FILE_COMMAND, FILE_MENU, fileShortcut, moveActive, worksInTextFields } from "../../../app/src/files/menu-model.ts";
import { makeState } from "../../../app/src/i18n/core.ts";

const key = (k: string, extra: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...extra });

describe("the entries", () => {
  it("are Neu, Öffnen…, Speichern, Speichern unter… with their shortcuts, one Importieren…, one Exportieren… and one 3D drucken… without a shortcut, never one entry per format", () => {
    const t = makeState("de").t;
    expect(FILE_MENU.map((e) => t(e.label))).toEqual(["Neu", "Öffnen…", "Speichern", "Speichern unter…", "Importieren…", "Exportieren…", "3D drucken…"]);
    expect(FILE_MENU.map((e) => (e.shortcut === null ? null : t(e.shortcut)))).toEqual(["Strg+N", "Strg+O", "Strg+S", "Strg+Umschalt+S", null, null, null]);
    const en = makeState("en").t;
    expect(FILE_MENU.map((e) => en(e.label))).toEqual(["New", "Open…", "Save", "Save as…", "Import…", "Export…", "3D print…"]);
    expect(FILE_MENU.map((e) => (e.shortcut === null ? null : en(e.shortcut)))).toEqual(["Ctrl+N", "Ctrl+O", "Ctrl+S", "Ctrl+Shift+S", null, null, null]);
    expect(FILE_MENU.map((e) => FILE_COMMAND[e.key])).toEqual(["document.new", "document.open", "document.save", "document.saveAs", "import.open", "export.open", "print.open"]);
    expect(FILE_MENU.filter((e) => e.separatorAbove).map((e) => e.key)).toEqual(["save", "import"]);
  });

  it("Exportieren… is usable whenever the file service is, even with nothing to save, and has no keyboard shortcut", () => {
    expect(entryEnabled("export", { available: true, canSave: false })).toBe(true);
    expect(entryEnabled("export", { available: false, canSave: true })).toBe(false);
    expect(worksInTextFields("export")).toBe(false);
    expect(fileShortcut(key("e", { ctrlKey: true }))).toBeNull();
  });

  it("Speichern waits for something to save; nothing works without the file service", () => {
    expect(entryEnabled("save", { available: true, canSave: false })).toBe(false);
    expect(entryEnabled("save", { available: true, canSave: true })).toBe(true);
    expect(entryEnabled("saveAs", { available: true, canSave: false })).toBe(true);
    expect(entryEnabled("new", { available: false, canSave: true })).toBe(false);
  });
});

describe("the shortcuts", () => {
  it("Ctrl+N, Ctrl+O, Ctrl+S and Ctrl+Shift+S (also Cmd), either letter case", () => {
    expect(fileShortcut(key("n", { ctrlKey: true }))).toBe("new");
    expect(fileShortcut(key("O", { ctrlKey: true }))).toBe("open");
    expect(fileShortcut(key("s", { ctrlKey: true }))).toBe("save");
    expect(fileShortcut(key("S", { ctrlKey: true, shiftKey: true }))).toBe("saveAs");
    expect(fileShortcut(key("s", { metaKey: true }))).toBe("save");
  });

  it("nothing without Ctrl, nothing with Alt (AltGr), nothing for other letters or Shift+N", () => {
    expect(fileShortcut(key("s"))).toBeNull();
    expect(fileShortcut(key("s", { ctrlKey: true, altKey: true }))).toBeNull();
    expect(fileShortcut(key("z", { ctrlKey: true }))).toBeNull();
    expect(fileShortcut(key("n", { ctrlKey: true, shiftKey: true }))).toBeNull();
  });

  it("only Save and Save as work while a text field has the focus", () => {
    expect(worksInTextFields("save")).toBe(true);
    expect(worksInTextFields("saveAs")).toBe(true);
    expect(worksInTextFields("new")).toBe(false);
    expect(worksInTextFields("open")).toBe(false);
  });
});

describe("moving in the menu", () => {
  const enabled = [true, true, false, true];
  it("the arrows skip a disabled entry and wrap round", () => {
    expect(moveActive(enabled, -1, "ArrowDown")).toBe(0);
    expect(moveActive(enabled, 1, "ArrowDown")).toBe(3);
    expect(moveActive(enabled, 3, "ArrowDown")).toBe(0);
    expect(moveActive(enabled, 0, "ArrowUp")).toBe(3);
    expect(moveActive(enabled, 3, "ArrowUp")).toBe(1);
  });

  it("arrow up from nothing goes to the last entry, Home and End to the ends", () => {
    expect(moveActive(enabled, -1, "ArrowUp")).toBe(3);
    expect(moveActive(enabled, 1, "Home")).toBe(0);
    expect(moveActive(enabled, 1, "End")).toBe(3);
  });

  it("with nothing usable there is nothing to move to", () => {
    expect(moveActive([false, false], -1, "ArrowDown")).toBe(-1);
    expect(moveActive([false, false], 0, "End")).toBe(-1);
  });
});
