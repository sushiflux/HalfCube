// The contract of panel windows between the page and the main process (roadmap 1.3, stage 2): the window name and the features text the page
// writes, and the strict check in the main process that refuses everything else.
import { describe, expect, it } from "vitest";
import { panelWindowFeatures, panelWindowName, parsePanelWindowRequest } from "../../../../app/src/screens/main/panels/panel-window-bridge.ts";

const win = { x: -1800, y: 140, w: 300, h: 420, display: "2528732444" };

describe("panel window requests", () => {
  it("reads back what the page writes", () => {
    const features = panelWindowFeatures(win, "#15ABcd");
    expect(features).toBe("popup,left=-1800,top=140,width=300,height=420,display=2528732444,bg=15abcd");
    expect(parsePanelWindowRequest("about:blank", panelWindowName("browser", "k3x9"), features)).toEqual({ id: "browser", rect: win, background: "#15abcd" });
    const plain = panelWindowFeatures({ x: 10, y: 20, w: 252, h: 480 }, null);
    expect(parsePanelWindowRequest("about:blank", panelWindowName("palette", "k3x9"), plain)).toEqual({ id: "palette", rect: { x: 10, y: 20, w: 252, h: 480 }, background: null });
  });

  it("names the window after the panel and the page", () => {
    expect(panelWindowName("browser", "k3x9")).toBe("halfcube-panel-browser-k3x9");
    expect(panelWindowName("palette", "k3x9")).toBe("halfcube-panel-palette-k3x9");
  });

  it("refuses every other address, name or feature", () => {
    const ok = panelWindowFeatures(win, null);
    const name = panelWindowName("browser", "k3x9");
    const bad: [string, string, string][] = [
      ["https://example.com/", name, ok],
      ["app://halfcube/index.html", name, ok],
      ["about:blank#x", name, ok],
      ["about:blank", "halfcube-panel-timeline-k3x9", ok],
      ["about:blank", "halfcube-panel-browser", ok], // no page tag
      ["about:blank", "halfcube-panel-browser-K3X9", ok],
      ["about:blank", "halfcube-panel-browser-k3x9-2", ok],
      ["about:blank", "panel-browser-k3x9", ok],
      ["about:blank", "_blank", ok],
      ["about:blank", name, ""],
      ["about:blank", name, "left=0,top=0,width=300,height=420"], // not a popup
      ["about:blank", name, `${ok},nodeIntegration=yes`],
      ["about:blank", name, `${ok},left=5`], // twice
      ["about:blank", name, "popup,left=0,top=0,width=100,height=420"], // smaller than the smallest panel
      ["about:blank", name, "popup,left=40000,top=0,width=300,height=420"],
      ["about:blank", name, "popup,left=1.5,top=0,width=300,height=420"],
      ["about:blank", name, "popup,left=0,top=0,width=300"],
      ["about:blank", name, "popup,left=0,top=0,width=300,height=420,display=a b"],
      ["about:blank", name, "popup,left=0,top=0,width=300,height=420,bg=fff"],
      ["about:blank", name, "popup,left=0,top=0,width=300,height=420,bg=zzzzzz"],
      ["about:blank", name, "popup=yes,left=0,top=0,width=300,height=420"],
      ["about:blank", name, `popup,left=0,top=0,width=300,height=420,${"x".repeat(200)}`],
    ];
    for (const [url, frame, features] of bad) expect({ url, frame, features, parsed: parsePanelWindowRequest(url, frame, features) }).toEqual({ url, frame, features, parsed: null });
  });
});
