// The support button (app/src/support/): while its switch is off, nothing of it is in the window, and it cannot be switched on without the official symbol.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseExternalUrl } from "../../../app/src/about/external-url.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { createSearchStore } from "../../../app/src/screens/main/search/search-store.ts";
import { SUPPORT_ENABLED, SUPPORT_URL } from "../../../app/src/support/config.ts";

// Loaded through a variable path: the node project of the tests has no JSX setting, Vitest compiles the files itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { TitleBar } = await load<{ TitleBar: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/TitleBar.tsx");

const source = join(__dirname, "..", "..", "..", "app", "src");
const nothing = () => undefined;
const bar = (extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(TitleBar, { arrived: true, documentName: "Teil", unsaved: false, canUndo: false, canRedo: false, onUndo: nothing, onRedo: nothing, onSettings: nothing, helpOpen: false, onHelp: nothing, onHints: nothing, hintsWaiting: false, search: createSearchStore(), ...extra }),
  );
const symbols = readdirSync(join(source, "support", "symbol")).filter((f) => /^ko-fi\.(?:svg|png)$/.test(f));

describe("the switch", () => {
  it.runIf(!SUPPORT_ENABLED)("leaves nothing of it in the title bar while it is off", () => {
    for (const language of ["de", "en"] as const) {
      i18n.setLanguage(language);
      const html = bar();
      expect(html).toContain('data-testid="help-button"');
      expect(html).not.toMatch(/support|ko-fi|unterstütz|donat|spende/i);
      expect(html).toContain("100vw-710px");
    }
    i18n.setLanguage("de");
  });

  it("is the only place the rest of the program knows it from", () => {
    const users: string[] = [];
    for (const file of readdirSync(source, { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(file) || /^(?:support|i18n)[\\/]/.test(file)) continue;
      if (/support\/(?:config|SupportButton|symbol)|main\.support\.|ko-fi/.test(readFileSync(join(source, file), "utf8"))) users.push(file.replaceAll("\\", "/"));
    }
    expect(users).toEqual(["screens/main/TitleBar.tsx"]);
  });

  it("can only be on with Ko-fi's own symbol in its folder", () => {
    expect(existsSync(join(source, "support", "symbol", "README.md"))).toBe(true);
    expect(SUPPORT_ENABLED && symbols.length === 0).toBe(false);
  });
});

describe("switched on", () => {
  it("stands between the question mark and the i, closed, and the document name gives way by its width", () => {
    const html = bar({ support: true });
    const at = (id: string) => html.indexOf(`data-testid="${id}"`);
    expect(at("support-button")).toBeGreaterThan(at("hint-button"));
    expect(at("support-button")).toBeLessThan(html.indexOf('data-testid="about-button"'));
    expect(html).toContain("100vw-748px");
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("support-card");
  });

  it("leads to the one address, which the allow-list of outside links takes", () => {
    expect(SUPPORT_URL).toBe("https://ko-fi.com/sushiflux");
    expect(parseExternalUrl(SUPPORT_URL)).toBe(SUPPORT_URL);
  });
});
