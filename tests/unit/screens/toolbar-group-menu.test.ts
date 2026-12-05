// The name button of a tool group (rendered to static markup, there is no layout in the unit tests): it must never be cut or overflow its group.
// The measured widths (scrollWidth against clientWidth) are a case of the end-to-end test "fonts.inside" of the main window.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { i18n } from "../../../app/src/i18n/runtime.ts";

// The component is loaded through a variable path: the node project of the tests has no JSX setting, Vitest compiles the file itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { ToolGroups } = await load<{ ToolGroups: ComponentType<{ groups: readonly unknown[] }> }>("../../../app/src/screens/main/Toolbar.tsx");

const view = (id: string) => ({ id, glyph: "check", label: id, testId: `tool-${id}`, variant: "button", compact: false, state: {} });
const layout = { id: "modify", labelKey: "main.toolbar.groupModify", buttons: [view("a")], menu: [view("b")], compact: false };

describe("the name button of a group with a menu", () => {
  for (const language of ["de", "en"] as const) {
    it(`takes the width of its label and chevron and keeps its hit area inside its own width (${language})`, () => {
      i18n.setLanguage(language);
      const html = renderToStaticMarkup(createElement(ToolGroups, { groups: [layout] }));
      const button = new RegExp('<button [^>]*data-testid="toolgroup-modify-menu"[^>]*>').exec(html)![0];
      const classes = /class="([^"]*)"/.exec(button)![1]!.split(" ");
      // The group cannot be made narrower than the label and chevron, whatever the room in the row.
      expect(classes).toContain("min-w-max");
      expect(classes).toContain("w-full");
      // A hit area sticking out sideways counts as overflow of the button (scrollWidth) in a group only as wide as its tools.
      expect(classes.filter((c) => /^after:-?(left|right)-/.test(c) && c.startsWith("after:-"))).toEqual([]);
      expect(html).toContain(language === "de" ? "Ändern" : "Modify");
    });
  }
});
