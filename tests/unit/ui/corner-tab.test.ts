// The corner tab (ui/CornerTabFrame.tsx): what the markup carries (the name, the kind, the form classes under a header and on a note without one), that
// every corner action is the same class, the contrast of the tab and its symbol in the seven themes, light and dark (rest and hover), and guards that no
// window or dialog has a header without its separator line and that none draws its own corner X. The real geometry in a window is in tests/e2e/specs/corner-tab.spec.ts.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { contrastRatio, luminance } from "../../../app/src/theme/contrast.ts";
import { modes, themes } from "../../../app/src/theme/themes.ts";

// The components are loaded through variable paths: the node project of the tests has no JSX setting, Vitest compiles the files itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { CornerTab, CornerTabHeader, CornerTabFrame } = await load<{
  CornerTab: ComponentType<Record<string, unknown>>;
  CornerTabHeader: ComponentType<Record<string, unknown>>;
  CornerTabFrame: ComponentType<Record<string, unknown>>;
}>(
  "../../../app/src/ui/CornerTabFrame.tsx",
);

const noop = (): void => undefined;
const header = (props: Record<string, unknown>): string => renderToStaticMarkup(createElement(CornerTabHeader, props));
const bare = (props: Record<string, unknown>): string => renderToStaticMarkup(createElement(CornerTab, { ...close, ...props }));
const tabOf = (html: string): string => /<button[^>]*data-corner-tab[^>]*>/.exec(html)![0];
const classOf = (tag: string): string[] => /class="([^"]*)"/.exec(tag)![1]!.split(" ");

const close = { kind: "close", label: "Fenster „Extrudieren“ schließen", onClick: noop, testId: "extrude-close" };
const remove = { kind: "delete", label: "Event „Weihnachten“ löschen", onClick: noop, testId: "event-delete" };

describe("the corner tab", () => {
  it("is a named button: the label names the object, the kind and the test id are on it", () => {
    const tag = tabOf(header({ action: close }));
    expect(tag).toContain('aria-label="Fenster „Extrudieren“ schließen"');
    expect(tag).toContain('data-testid="extrude-close"');
    expect(tag).toContain('data-corner-tab="close"');
    expect(tag).toContain('type="button"');
    expect(tabOf(header({ action: remove }))).toContain('data-corner-tab="delete"');
  });

  it("shows the X for close and the trash can for delete", () => {
    const x = header({ action: close });
    const can = header({ action: remove });
    // The glyph of the close X is two crossing strokes, the trash can's path starts with the lid line.
    expect(x).toContain("M18 6L6 18M6 6l12 12");
    expect(can).toContain("M4 7h16");
  });

  it("is 48 px wide and at least 48 px high, filled in the tab's own colour with its symbol colour, rounded like the frame's corner", () => {
    const classes = classOf(tabOf(header({ action: close })));
    for (const wanted of ["w-12", "min-h-12", "bg-corner-tab", "text-on-corner-tab", "rounded-tr-[calc(var(--radius-card)-1px)]"]) expect(classes).toContain(wanted);
  });

  it("is square at its bottom left under a header and rounded a little on a note without one", () => {
    expect(classOf(tabOf(header({ action: close })))).toContain("rounded-bl-none");
    expect(classOf(tabOf(header({ action: close })))).not.toContain("rounded-bl-ctl");
    const note = classOf(tabOf(bare({ line: false, stretch: false })));
    expect(note).toContain("rounded-bl-ctl");
    expect(note).not.toContain("rounded-bl-none");
  });

  it("is as tall as the header row, or keeps its own 48 px at the top of a card whose body grows", () => {
    expect(classOf(tabOf(header({ action: close })))).toContain("self-stretch");
    const own = classOf(tabOf(bare({ line: false, stretch: false })));
    expect(own).toContain("h-12");
    expect(own).toContain("self-start");
    expect(own).not.toContain("self-stretch");
  });

  it("is the same class for the X and the trash can, with and without a line", () => {
    const a = classOf(tabOf(header({ action: close })));
    const b = classOf(tabOf(header({ action: remove })));
    expect(a).toEqual(b);
  });

  it("takes the hover fill of the theme under the pointer, without a filter that would change the symbol too; its keyboard ring lies inside, in the symbol colour", () => {
    const classes = classOf(tabOf(header({ action: close })));
    expect(classes).toContain("hover:bg-corner-tab-hover");
    expect(classes.filter((c) => c.includes("brightness"))).toEqual([]);
    for (const wanted of ["focus-visible:outline-2", "focus-visible:outline-offset-[-5px]", "focus-visible:outline-on-corner-tab"]) expect(classes).toContain(wanted);
  });

  it("always puts the separator line on the header row, and lets the title wrap in the room left of the tab", () => {
    const withLine = header({ action: close, children: "Titel" });
    expect(withLine).toContain('data-corner-header="line"');
    expect(withLine).toContain("border-b border-line");
    expect(withLine).toContain("min-h-12");
    expect(withLine).toMatch(/<div class="[^"]*min-w-0 flex-1[^"]*">Titel<\/div>/);
  });

  it("the frame is a closed 1 px outline with the card radius and no cut-out", () => {
    const html = renderToStaticMarkup(createElement(CornerTabFrame, { "data-testid": "x" }, "inhalt"));
    expect(html).toContain("rounded-card");
    expect(html).toContain("border border-line-strong");
    expect(html).not.toContain("<svg");
    expect(html).not.toContain("<path");
  });
});

describe("contrast of the corner tab in the seven themes, light and dark", () => {
  // Where a light symbol and the window leave no room for the theme's own targets (tests/unit/theme/themes.test.ts says why), these hold instead.
  const least: Record<string, { tab: number; symbol: number }> = { "blaupause dark": { tab: 3, symbol: 3.5 }, "kontrast dark": { tab: 3.75, symbol: 4.5 } };
  for (const theme of themes) {
    for (const mode of modes) {
      it(`${theme.key} ${mode}: a light symbol on the red, the tab clear of the window, at rest and under the pointer`, () => {
        const { surface, cornerTab, cornerTabHover, onCornerTab } = theme.tokens[mode];
        const need = least[`${theme.key} ${mode}`] ?? (theme.highContrast ? { tab: 4.5, symbol: 7 } : { tab: 3, symbol: 4.5 });
        for (const [state, fill] of [["at rest", cornerTab], ["under the pointer", cornerTabHover]] as const) {
          expect(contrastRatio(fill, surface), `tab against the window, ${state}`).toBeGreaterThanOrEqual(need.tab);
          expect(contrastRatio(onCornerTab, fill), `symbol on the tab, ${state}`).toBeGreaterThanOrEqual(need.symbol);
          // The symbol is the light one of the two in every theme and mode.
          expect(luminance(onCornerTab), `light symbol, ${state}`).toBeGreaterThan(luminance(fill));
        }
        expect(luminance(onCornerTab)).toBeGreaterThan(0.85);
      });
    }
  }
});

/** Every file under a folder with this extension. */
function files(dir: string, ext: RegExp, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files(path, ext, out);
    else if (ext.test(name)) out.push(path);
  }
  return out;
}

describe("no corner action of its own", () => {
  const root = join(import.meta.dirname, "../../../app/src");
  const sources = files(root, /\.tsx?$/).map((path) => ({ path: relative(root, path).replaceAll("\\", "/"), text: readFileSync(path, "utf8") }));

  it("the old cut-out frame is gone: no file, no import, no name", () => {
    expect(sources.some((s) => s.path.endsWith("NotchFrame.tsx"))).toBe(false);
    const left = sources.filter((s) => /NotchFrame|NotchCloseButton|NOTCH_(SIZE|BUTTON)|notchPath/.test(s.text)).map((s) => s.path);
    expect(left).toEqual([]);
  });

  it("the X glyph is drawn in the corner tab and only where a control is not a corner action (clear a field, a row, a plaque)", () => {
    const allowed = new Set([
      "ui/CornerTabFrame.tsx",
      // clears the text of a search field
      "ui/SearchField.tsx",
      "about/AboutLicences.tsx",
      // a row action of the parameter table (discard the new row)
      "screens/main/ParametersDialog.tsx",
      // the plaque "way back" (rule for small elements: it follows its neighbours)
      "screens/main/ViewBack.tsx",
      // stops the download of one tile (rule for small elements: frameless in its corner)
      "screens/main/surfaces/NetResults.tsx",
    ]);
    const found = sources.filter((s) => /<Glyph name="close"/.test(s.text)).map((s) => s.path);
    expect(found.filter((p) => !allowed.has(p))).toEqual([]);
  });

  it("no window has a header without the separator line: only a note without a header uses the bare tab", () => {
    // The bare tab has the rounded bottom left; everything with a header goes through CornerTabHeader, which always draws the line.
    const direct = sources.filter((s) => /<CornerTab[\s/>]/.test(s.text) && s.path !== "ui/CornerTabFrame.tsx").map((s) => s.path);
    expect(direct).toEqual(["ui/ErrorNotice.tsx"]);
    const headless = sources.filter((s) => /<CornerTabFrame[\s>]/.test(s.text) && !/<CornerTabHeader[\s>]/.test(s.text)).map((s) => s.path);
    expect(headless).toEqual([]);
  });

  it("the dialog without a close button and the report window of the crash page have the same line", () => {
    const dialog = sources.find((s) => s.path === "ui/Dialog.tsx")!.text;
    expect(dialog).toMatch(/<div className="[^"]*min-h-12[^"]*border-b border-line[^"]*" data-dialog-header/);
    // The crash page draws its own window in plain CSS (it must work when the app's styles are broken).
    const css = readFileSync(join(root, "screens/crash/crash.css"), "utf8");
    expect(/\.pcc-rep-head \{[^}]*\}/.exec(css)![0]).toContain("border-bottom: 1px solid");
    expect(/\.pcc-rep-close \{[^}]*\}/.exec(css)![0]).toContain("border-radius: 0 5px 0 0;");
  });

  it("every window with a close button names the window in its label", () => {
    const dialog = sources.find((s) => s.path === "ui/Dialog.tsx")!.text;
    expect(dialog).toContain('t("common.closeWindow", { name: title })');
  });
});
