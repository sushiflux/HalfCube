import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { manualResponseHeaders, responseHeaders } from "../../../config/security.ts";
import { parseOpenManualRequest } from "../../../desktop/src/manual-path.ts";
import { isInsideFolder, manualContentType, manualFilePath, parseManualRequest, parseByteRange, clipsIndexOf, CLIPS_INDEX } from "../../../desktop/src/manual-serve.ts";

describe("parseManualRequest", () => {
  it("reads the language and the file of a manual address", () => {
    expect(parseManualRequest("/handbuch/de/index.html")).toEqual({ language: "de", file: "index.html" });
    expect(parseManualRequest("/handbuch/en/clips/line.webm")).toEqual({ language: "en", file: "clips/line.webm" });
    expect(parseManualRequest("/handbuch/de/fonts/Geist-Regular.woff2")).toEqual({ language: "de", file: "fonts/Geist-Regular.woff2" });
  });

  it("serves the start page for the folder itself", () => {
    expect(parseManualRequest("/handbuch/de/")).toEqual({ language: "de", file: "index.html" });
    expect(parseManualRequest("/handbuch/en")).toEqual({ language: "en", file: "index.html" });
  });

  it("is no manual request outside /handbuch/", () => {
    expect(parseManualRequest("/index.html")).toBeNull();
    expect(parseManualRequest("/assets/handbuch/de/index.html")).toBeNull();
    expect(parseManualRequest("/handbuchde/index.html")).toBeNull();
  });

  it("refuses a language the manual does not exist in", () => {
    expect(parseManualRequest("/handbuch/fr/index.html")).toBeNull();
    expect(parseManualRequest("/handbuch/DE/index.html")).toBeNull();
    expect(parseManualRequest("/handbuch//index.html")).toBeNull();
    expect(parseManualRequest("/handbuch/")).toBeNull();
  });

  it("refuses every way out of the folder", () => {
    for (const path of [
      "/handbuch/de/../index.html",
      "/handbuch/de/../../package.json",
      "/handbuch/de/clips/../../en/index.html",
      "/handbuch/de/./index.html",
      "/handbuch/de/..",
      "/handbuch/de//etc/passwd",
      "/handbuch/de/C:/Windows/win.ini",
      "/handbuch/de/c:\\Windows\\win.ini",
      "/handbuch/de/..\\index.html",
      "/handbuch/de/clips\\..\\..\\x.html",
      "/handbuch/de/index.html\u0000.png",
      "/handbuch/de/index.html.",
      "/handbuch/de/index.html ",
      "/handbuch/de/.hidden.html",
    ]) {
      expect([path, parseManualRequest(path)]).toEqual([path, null]);
    }
  });
});

describe("manualContentType", () => {
  it("knows the kinds of file the manual consists of, with the video included", () => {
    expect(manualContentType("index.html")).toBe("text/html; charset=utf-8");
    expect(manualContentType("clips/line.webm")).toBe("video/webm");
    expect(manualContentType("bilder/a.PNG")).toBe("image/png");
    expect(manualContentType("fonts/a.woff2")).toBe("font/woff2");
    expect(manualContentType("manual.css")).toBe("text/css; charset=utf-8");
    expect(manualContentType("manual.js")).toBe("text/javascript; charset=utf-8");
    expect(manualContentType("assets/wordmark-light.svg")).toBe("image/svg+xml");
  });

  it("serves nothing else", () => {
    for (const file of ["manual.js.map", "run.exe", "a.dll", "page.htm", "noextension", "x.mp4", "x.webm.exe", "data.bin"]) expect([file, manualContentType(file)]).toEqual([file, null]);
  });
});

describe("manualFilePath", () => {
  const dir = resolve("C:/work/handbuch/de");

  it("names the file inside the folder", () => {
    expect(manualFilePath(dir, { language: "de", file: "index.html" })).toBe(join(dir, "index.html"));
    expect(manualFilePath(dir, { language: "de", file: "clips/line.webm" })).toBe(join(dir, "clips", "line.webm"));
  });

  it("refuses a kind of file the manual does not serve", () => {
    expect(manualFilePath(dir, { language: "de", file: "secret.sqlite" })).toBeNull();
    expect(manualFilePath(dir, { language: "de", file: "manual.js.map" })).toBeNull();
  });

  it("refuses a name that would leave the folder even when it got past the address check", () => {
    expect(manualFilePath(dir, { language: "de", file: "../en/index.html" })).toBeNull();
    expect(manualFilePath(dir, { language: "de", file: "clips/../../index.html" })).toBeNull();
    expect(manualFilePath(dir, { language: "de", file: "D:/x/index.html" })).toBeNull();
  });
});

describe("isInsideFolder", () => {
  it("compares the real paths", () => {
    const dir = resolve("C:/work/handbuch/de");
    expect(isInsideFolder(dir, join(dir, "index.html"))).toBe(true);
    expect(isInsideFolder(dir, join(dir, "clips", "line.webm"))).toBe(true);
    expect(isInsideFolder(dir, dir)).toBe(false);
    expect(isInsideFolder(dir, resolve("C:/work/handbuch/en/index.html"))).toBe(false);
    expect(isInsideFolder(dir, resolve("C:/work/handbuch/de-evil/index.html"))).toBe(false);
    expect(isInsideFolder(dir, resolve("C:/Windows/win.ini"))).toBe(false);
    expect(isInsideFolder(dir, resolve("D:/handbuch/de/index.html"))).toBe(false);
  });
});

describe("headers of the manual files", () => {
  it("only the window itself may frame them; everything else of the policy is the program's", () => {
    expect(responseHeaders["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(manualResponseHeaders["Content-Security-Policy"]).toContain("frame-ancestors 'self'");
    expect(manualResponseHeaders["Content-Security-Policy"]).not.toContain("frame-ancestors 'none'");
    expect(manualResponseHeaders["Content-Security-Policy"].replace("frame-ancestors 'self'", "frame-ancestors 'none'")).toBe(responseHeaders["Content-Security-Policy"]);
    // The strict parts stay: own origin only, no inline script, no network.
    expect(manualResponseHeaders["Content-Security-Policy"]).toContain("default-src 'self'");
    expect(manualResponseHeaders["Content-Security-Policy"]).toContain("script-src 'self'");
    expect(manualResponseHeaders["Cross-Origin-Embedder-Policy"]).toBe("require-corp");
  });
});

describe("parseOpenManualRequest", () => {
  it("accepts a language with a section id and a theme", () => {
    expect(parseOpenManualRequest({ language: "de", anchor: "s-4-6", theme: "dark" })).toEqual({ ok: true, request: { language: "de", anchor: "s-4-6", theme: "dark" } });
    expect(parseOpenManualRequest({ language: "en" })).toEqual({ ok: true, request: { language: "en", anchor: undefined, theme: undefined } });
  });

  it("refuses everything that is not exactly that", () => {
    for (const raw of [null, "de", 3, { language: "fr" }, { language: "de", anchor: "javascript:alert(1)" }, { language: "de", anchor: "s-4-6?x=1" }, { language: "de", anchor: "../s-4" }, { language: "de", anchor: 4 }, { language: "de", theme: "red" }]) {
      expect([JSON.stringify(raw), parseOpenManualRequest(raw).ok]).toEqual([JSON.stringify(raw), false]);
    }
  });
});

describe("the byte ranges a video asks for", () => {
  it("answers a part, an open end, the last bytes, and the whole file when there is no usable header", () => {
    expect(parseByteRange("bytes=0-99", 1000)).toEqual({ start: 0, end: 99 });
    expect(parseByteRange("bytes=500-", 1000)).toEqual({ start: 500, end: 999 });
    expect(parseByteRange("bytes=900-5000", 1000)).toEqual({ start: 900, end: 999 });
    expect(parseByteRange("bytes=-100", 1000)).toEqual({ start: 900, end: 999 });
    expect(parseByteRange("bytes=-5000", 1000)).toEqual({ start: 0, end: 999 });
    expect(parseByteRange(null, 1000)).toBeNull();
    expect(parseByteRange("bytes=0-1,5-9", 1000)).toBeNull();
    expect(parseByteRange("items=0-9", 1000)).toBeNull();
    expect(parseByteRange("bytes=-", 1000)).toBeNull();
  });

  it("refuses a range outside the file or backwards", () => {
    for (const header of ["bytes=1000-", "bytes=2000-3000", "bytes=50-10", "bytes=-0"]) expect([header, parseByteRange(header, 1000)]).toEqual([header, "invalid"]);
  });
});

describe("the list of the clips", () => {
  it("is made from the file names: the tools' ids of the webm files, sorted, nothing else", () => {
    expect(JSON.parse(clipsIndexOf(["line.webm", "clips.json", "circle.webm", "patternRect.webm", "x.exe", "a.webm.exe", "sketch-fillet.webm", "-bad.webm"]))).toEqual(["circle", "line", "patternRect", "sketch-fillet"]);
  });

  it("is a list also without clips, and is a request the server answers itself", () => {
    expect(clipsIndexOf([])).toBe("[]");
    expect(parseManualRequest("/handbuch/de/" + CLIPS_INDEX)).toMatchObject({ language: "de", file: CLIPS_INDEX });
  });
});
