// HALFCUBE_RENDERER: the main process forces the WebGL 2 fallback of the 3D view through the start address (desktop/src/renderer-choice.ts).
import { describe, expect, it } from "vitest";
import { addressWithRenderer, parseRendererChoice } from "../../../desktop/src/renderer-choice.ts";

describe("forcing the WebGL 2 fallback from the environment", () => {
  it("reads webgl2 (any case), treats unset, empty and auto as the normal choice, and refuses anything else", () => {
    expect(parseRendererChoice("webgl2")).toBe("webgl2");
    expect(parseRendererChoice("WebGL2")).toBe("webgl2");
    expect(parseRendererChoice(undefined)).toBe("auto");
    expect(parseRendererChoice("")).toBe("auto");
    expect(parseRendererChoice("auto")).toBe("auto");
    expect(parseRendererChoice("webgpu")).toBeNull();
    expect(parseRendererChoice("1")).toBeNull();
  });

  it("adds renderer=webgl2 to the app address and to the dev server address, keeping what is there", () => {
    expect(addressWithRenderer("app://halfcube/index.html", "webgl2")).toBe("app://halfcube/index.html?renderer=webgl2");
    expect(addressWithRenderer("http://127.0.0.1:5313/", "webgl2")).toBe("http://127.0.0.1:5313/?renderer=webgl2");
    expect(addressWithRenderer("app://halfcube/index.html?lang=de#x", "webgl2")).toBe("app://halfcube/index.html?lang=de&renderer=webgl2#x");
  });

  it("leaves the address alone for the normal choice", () => {
    expect(addressWithRenderer("app://halfcube/index.html", "auto")).toBe("app://halfcube/index.html");
  });
});
