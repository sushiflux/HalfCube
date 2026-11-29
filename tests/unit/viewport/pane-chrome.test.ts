// What a view shows around its canvas (pane-chrome.ts): when it has a header, whether that header is the active one, the size of its
// navigator, whether it has a Home button, what the button on the right of the header does, and the status line about the active view.
import { describe, expect, it } from "vitest";
import { HEADER_HEIGHT, NAVIGATOR_SIZE_SINGLE, NAVIGATOR_SIZE_WITH_HEADER, paneChrome, projectionOfTitle, viewStatus, type PaneChromeInput } from "../../../app/src/viewport/pane-chrome.ts";
import { canBeCoupled, viewStatusReserve, viewStatusText } from "../../../app/src/screens/main/view-status.ts";
import { catalogues, lookup, formatMessage } from "../../../app/src/i18n/core.ts";
import type { Translate } from "../../../app/src/i18n/core.ts";
import { viewContents } from "../../../app/src/viewport/view-layout.ts";

const base: PaneChromeInput = { multi: false, solo: false, active: true, locked: false, sketchOpen: false };

describe("the header of a view", () => {
  it("a single view without a larger layout behind it has none: it keeps the whole area, the large navigator and a Home button", () => {
    expect(paneChrome(base)).toEqual({ header: false, headerActive: false, navigatorSize: NAVIGATOR_SIZE_SINGLE, home: true, soloAction: null, headerDisabled: false });
  });

  it("every view of a layout with several views has one, with the small navigator; the button on the right shows it alone", () => {
    const c = paneChrome({ ...base, multi: true, active: false });
    expect(c).toMatchObject({ header: true, headerActive: false, navigatorSize: NAVIGATOR_SIZE_WITH_HEADER, soloAction: "solo" });
    expect(NAVIGATOR_SIZE_WITH_HEADER).toBe(84);
    expect(HEADER_HEIGHT).toBe(30);
  });

  it("only the active view of several has the active header", () => {
    expect(paneChrome({ ...base, multi: true, active: true }).headerActive).toBe(true);
    expect(paneChrome({ ...base, multi: true, active: false }).headerActive).toBe(false);
  });

  it("a view shown alone has a header too (the button shows all views again) but is not 'the active one of several'", () => {
    expect(paneChrome({ ...base, solo: true })).toMatchObject({ header: true, headerActive: false, soloAction: "all", navigatorSize: 84 });
  });

  it("a view whose direction is held has no Home button; a free one has", () => {
    expect(paneChrome({ ...base, multi: true, locked: true }).home).toBe(false);
    expect(paneChrome({ ...base, multi: true, locked: false }).home).toBe(true);
  });

  it("while a sketch is open the name and the button stay but do nothing", () => {
    expect(paneChrome({ ...base, multi: true, sketchOpen: true }).headerDisabled).toBe(true);
    expect(paneChrome({ ...base, multi: true }).headerDisabled).toBe(false);
  });
});

describe("the projection a header names", () => {
  it("is perspective for the perspective view and orthographic for every standard view and a turned orthographic view", () => {
    expect(projectionOfTitle("perspective")).toBe("perspective");
    for (const t of ["top", "front", "right", "left", "back", "bottom", "orthographic"] as const) expect(projectionOfTitle(t)).toBe("orthographic");
  });
});

describe("the status line about the active view", () => {
  it("says the position only with several views, and 'coupled' only for a held direction among several", () => {
    expect(viewStatus({ title: "top", slot: 2, count: 4, locked: true })).toEqual({ title: "top", position: { n: 3, of: 4 }, coupled: true });
    expect(viewStatus({ title: "perspective", slot: 1, count: 4, locked: false })).toEqual({ title: "perspective", position: { n: 2, of: 4 }, coupled: false });
    expect(viewStatus({ title: "front", slot: 0, count: 1, locked: false })).toEqual({ title: "front", position: null, coupled: false });
    // A view shown alone has nothing to be coupled with.
    expect(viewStatus({ title: "front", slot: 0, count: 1, locked: true }).coupled).toBe(false);
  });

  for (const language of ["de", "en"] as const) {
    const t: Translate = (key, params) => formatMessage(lookup(catalogues[language], key), params);

    it(`is put into words in ${language} and the reserve is at least as long as every text the line can have`, () => {
      const reserve = viewStatusReserve(t);
      const titles = [...viewContents, "orthographic"] as const;
      for (const title of titles) {
        for (const position of [null, { n: 1, of: 2 }, { n: 4, of: 4 }]) {
          for (const coupled of canBeCoupled(title) ? [false, true] : [false]) {
            expect(viewStatusText(t, { title, position, coupled }).length).toBeLessThanOrEqual(reserve.length);
          }
        }
      }
    });
  }

  it("reads as the design says in German", () => {
    const t: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
    expect(viewStatusText(t, { title: "top", position: { n: 1, of: 4 }, coupled: true })).toBe("Ansicht: Oben (1 von 4) · gekoppelt");
    expect(viewStatusText(t, { title: "perspective", position: { n: 2, of: 4 }, coupled: false })).toBe("Ansicht: Perspektive (2 von 4)");
    expect(viewStatusText(t, { title: "perspective", position: null, coupled: false })).toBe("Ansicht: Perspektive");
  });
});
