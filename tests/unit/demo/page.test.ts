// What the page of the demo adds to the program: the list of open tools, the download of the engine, examples and saving, settings, licences, headers.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REPOSITORY_URL } from "../../../app/src/about/catalogue.ts";
import { THIRD_PARTY } from "../../../app/src/about/third-party.generated.ts";
import { createEngineDownload } from "../../../app/src/demo/engine-download.ts";
import { BrowserEngineHost } from "../../../app/src/demo/engine-host.ts";
import { exampleDocument } from "../../../app/src/demo/examples.ts";
import { createDemoFiles, createExampleQuestion, EXAMPLE_IDS } from "../../../app/src/demo/files.ts";
import { demoLimits, isLocked } from "../../../app/src/demo/limits.ts";
import { OPEN_BODY_TOOLS, OPEN_FILE_ENTRIES, OPEN_SKETCH_TOOLS } from "../../../app/src/demo/open-tools.ts";
import { createDemoSettings, handedOverChoices } from "../../../app/src/demo/settings.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { EngineStalledError } from "../../../app/src/engine/errors.ts";
import { EngineSession } from "../../../app/src/engine/session.ts";
import { DesktopTransport } from "../../../app/src/engine/transports/desktop-transport.ts";
import { engineProblemToError } from "../../../app/src/ui/loading/engine.ts";
import { FILE_MENU } from "../../../app/src/files/menu-model.ts";
import { lockedReason, setPlatformLimits } from "../../../app/src/platform-limits.ts";
import { toolbarTools } from "../../../app/src/screens/main/toolbar-registry.ts";
import { drawTools } from "../../../app/src/screens/sketch/draw-registry.ts";
import { repoRoot } from "../../../config/build-info.ts";
import { demoContentSecurityPolicy, demoHeaders, demoMetaPolicy } from "../../../config/demo/headers.ts";
import { demoItems, noticesPage, REPOSITORY } from "../../../config/demo/notices.ts";
import { contentSecurityPolicy } from "../../../config/security.ts";

const page = (lang: string) => vi.stubGlobal("document", { documentElement: { lang }, baseURI: "https://demo.test/" });
afterEach(() => {
  vi.unstubAllGlobals();
  setPlatformLimits(undefined);
});

describe("the tools of the demo", () => {
  it("names only tools that exist", () => {
    const body = new Set(toolbarTools().map((t) => t.id));
    const sketch = new Set<string>(drawTools.map((t) => t.id));
    expect([...OPEN_BODY_TOOLS].filter((id) => !body.has(id))).toEqual([]);
    expect([...OPEN_SKETCH_TOOLS].filter((id) => !sketch.has(id))).toEqual([]);
    expect([...OPEN_FILE_ENTRIES].filter((id) => !FILE_MENU.some((e) => e.key === id))).toEqual([]);
  });

  it("locks everything else, with the reason in the language of the window", () => {
    setPlatformLimits(demoLimits({ get: () => null, subscribe: () => () => undefined }));
    page("de");
    expect(lockedReason("bodyTool", "loft")).toBe("Nur im Programm möglich");
    expect(lockedReason("bodyTool", "extrude")).toBeUndefined();
    expect(lockedReason("sketchTool", "select")).toBeUndefined();
    // Lamps and light groups belong to the pictures, which the page cannot make; a tool for them is locked like every other it does not name.
    expect(lockedReason("bodyTool", "lamp")).toBe("Nur im Programm möglich");
    expect(isLocked("workspace", "render")).toBe(true);
    page("fr");
    expect(lockedReason("sketchTool", "text")).toBe("Only in the program");
    expect(FILE_MENU.filter((e) => isLocked("file", e.key)).map((e) => e.key)).toEqual(["save", "import", "export", "print"]);
    for (const id of ["drop", "table"]) expect(isLocked("file", id)).toBe(true);
  });

  it("the program itself locks nothing", () => {
    expect(lockedReason("bodyTool", "loft")).toBeUndefined();
    expect(lockedReason("file", "export")).toBeUndefined();
  });
});

describe("the examples", () => {
  it.each(EXAMPLE_IDS)("%s is sound in both languages and uses open tools only", (id) => {
    for (const language of ["de", "en"] as const) {
      const doc = exampleDocument(id, language);
      expect(documentProblems(doc)).toEqual([]);
      expect(doc.timeline.map((f) => f.type).filter((type) => isLocked("bodyTool", type))).toEqual([]);
    }
    expect(JSON.stringify(exampleDocument(id, "en"))).not.toMatch(/[äöüßÄÖÜ]/);
  });
});

describe("opening and saving", () => {
  it("opens the chosen example under its name, and nothing when the question is closed", async () => {
    page("en");
    const question = createExampleQuestion();
    const files = createDemoFiles(question);
    const opened = files.open();
    expect(question.isOpen()).toBe(true);
    question.answer("shelf");
    expect(question.isOpen()).toBe(false);
    expect(await opened).toMatchObject({ kind: "opened", token: "example:shelf", displayName: "Shelf with compartments.hcube" });
    const closed = files.open();
    question.answer(null);
    expect(await closed).toEqual({ kind: "cancelled" });
    expect(await files.open({ token: "example:bracket" })).toMatchObject({ kind: "opened", displayName: "Bracket.hcube" });
    expect(await files.open({ token: "C:/a.hcube" })).toMatchObject({ kind: "error", error: { path: "C:/a.hcube" } });
    expect(await files.open({ importOnly: true })).toEqual({ kind: "cancelled" });
  });

  it("saves as a download", async () => {
    const saved: [string, number][] = [];
    const files = createDemoFiles(createExampleQuestion(), (name, bytes) => saved.push([name, bytes.byteLength]));
    expect(await files.save({ token: null, saveAs: true, suggestedName: "Part.hcube", bytes: new Uint8Array(3) })).toMatchObject({ kind: "saved", displayName: "Part.hcube" });
    expect(saved).toEqual([["Part.hcube", 3]]);
  });

  it("keeps settings for the tab only, and in memory when the browser refuses", () => {
    const stored = new Map<string, string>();
    const storage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) };
    createDemoSettings(() => storage).set("language", "de");
    expect(createDemoSettings(() => storage).get("language")).toBe("de");
    const refused = createDemoSettings(() => {
      throw new Error("denied");
    });
    refused.set("language", "en");
    expect(refused.get("language")).toBe("en");
    refused.remove("language");
    expect(refused.get("language")).toBeUndefined();
  });
});

describe("what the page that links to the demo hands over", () => {
  it("takes an offered language and light or dark, and ignores everything else", () => {
    expect(handedOverChoices("?lang=de&mode=dark")).toEqual({ language: "de", "theme.mode": "dark" });
    expect(handedOverChoices("?lang=en")).toEqual({ language: "en" });
    expect(handedOverChoices("?lang=xx&mode=blue")).toEqual({});
    expect(handedOverChoices("?lang=pseudo&mode=")).toEqual({});
    expect(handedOverChoices("")).toEqual({});
  });

  it("is the first choice of the visit only: the tab's own choice wins, and nothing is stored by it", () => {
    const stored = new Map<string, string>();
    const storage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) };
    const settings = createDemoSettings(() => storage, handedOverChoices("?lang=de&mode=dark"));
    expect(settings.get("language")).toBe("de");
    expect(stored.size).toBe(0);
    settings.set("language", "en");
    expect(createDemoSettings(() => storage, handedOverChoices("?lang=de")).get("language")).toBe("en");
    expect(settings.get("theme.key")).toBeUndefined();
  });
});

describe("the download of the engine", () => {
  // The smallest WebAssembly module: its header alone.
  const wasm = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
  const inParts = () =>
    new Response(
      new ReadableStream({
        start(c) {
          for (let i = 0; i < wasm.length; i += 2) c.enqueue(wasm.slice(i, i + 2));
          c.close();
        },
      }),
    );

  it("shows the share that has arrived and compiles once", async () => {
    page("de");
    let asked = 0;
    const download = createEngineDownload("engine.wasm", wasm.length, () => {
      asked += 1;
      return Promise.resolve(inParts());
    });
    const seen: string[] = [];
    download.subscribe(() => {
      const s = download.get()!;
      seen.push(`${s.state} ${s.detail ?? s.label}`);
    });
    expect(await download.load()).toBeInstanceOf(WebAssembly.Module);
    expect(await download.load()).toBe(await download.load());
    expect(asked).toBe(1);
    expect(seen).toEqual(["active 0 %", "active 25 %", "active 50 %", "active 75 %", "active 100 %", "done Engine geladen"]);
  });

  it("names the address and the answer of a failed download, and tries again", async () => {
    page("en");
    let answer: () => Promise<Response> = () => Promise.resolve(new Response("", { status: 404, statusText: "Not Found" }));
    const download = createEngineDownload("engine.wasm", wasm.length, () => answer());
    await expect(download.load()).rejects.toThrow("The engine could not be downloaded from engine.wasm: the server answered 404 Not Found.");
    expect(download.get()!.state).toBe("failed");
    answer = () => Promise.reject(new TypeError("Failed to fetch"));
    await expect(download.load()).rejects.toThrow("The engine could not be downloaded from engine.wasm: Failed to fetch");
    answer = () => Promise.resolve(inParts());
    expect(await download.load()).toBeInstanceOf(WebAssembly.Module);
  });
});

describe("an engine that does not come", () => {
  const wasm = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
  /** A server that sends one byte after each of these pauses (ms), then nothing more; it closes when every byte is sent. */
  const sending = (pauses: readonly number[]) => () => {
    let at = 0;
    return Promise.resolve(
      new Response(
        new ReadableStream({
          async pull(c) {
            if (at === pauses.length) return new Promise<void>(() => undefined);
            await new Promise((done) => setTimeout(done, pauses[at]));
            c.enqueue(wasm.slice(at, ++at));
            if (at === wasm.length) c.close();
          },
        }),
      ),
    );
  };
  /** Lets this much time pass, in steps, so that everything that waits for a turn of the page gets one. */
  const pass = async (seconds: number): Promise<void> => {
    for (let s = 0; s < seconds; s++) {
      await vi.advanceTimersByTimeAsync(1000);
      await new Promise((turn) => setImmediate(turn));
    }
  };
  const settled = (work: Promise<unknown>) => {
    const seen: { value?: unknown; error?: Error } = {};
    work.then((value) => (seen.value = value), (error: Error) => (seen.error = error));
    return seen;
  };
  beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
  afterEach(() => void vi.useRealTimers());

  it("a server that never answers: the wait ends, the request is given up, and the next try starts anew", async () => {
    page("en");
    let signal: AbortSignal | undefined, answer = (): Promise<Response> => new Promise(() => undefined);
    const download = createEngineDownload("engine.wasm", wasm.length, (_url, s) => ((signal = s), answer()));
    const first = settled(download.load());
    await pass(44);
    expect(first).toEqual({});
    await pass(2);
    expect(first.error).toMatchObject({ name: "EngineStalledError", stage: "download", message: "The engine could not be downloaded from engine.wasm: the server gave no answer for 45 s." });
    expect(signal!.aborted).toBe(true);
    expect(download.get()!.state).toBe("failed");
    answer = sending(Array.from(wasm, () => 0));
    const second = settled(download.load());
    await pass(3);
    await vi.waitFor(() => expect(second.value).toBeInstanceOf(WebAssembly.Module));
    expect(download.get()!.state).toBe("done");
  });

  it("a download that stops in the middle says how much had arrived", async () => {
    page("en");
    const download = createEngineDownload("engine.wasm", wasm.length, sending([0, 0, 0, 0])), work = settled(download.load());
    await pass(40);
    expect(work).toEqual({});
    expect(download.get()!.detail).toBe("50 %");
    await pass(8);
    expect(work.error).toMatchObject({ stage: "download", message: "The engine could not be downloaded from engine.wasm: no new data for 45 s, after 4 of 8 bytes." });
    expect(download.get()!.state).toBe("failed");
  });

  it("a slow line is let finish, however long it takes altogether", async () => {
    page("en");
    const download = createEngineDownload("engine.wasm", wasm.length, sending(Array.from(wasm, () => 40_000))), work = settled(download.load());
    await pass(330);
    await vi.waitFor(() => expect(work.value).toBeInstanceOf(WebAssembly.Module));
    expect(work.error).toBeUndefined();
  });

  it("a browser that never gets done compiling is given up, long after the last byte", async () => {
    page("en");
    vi.spyOn(WebAssembly, "compileStreaming").mockImplementation(async (source) => {
      await (await source).arrayBuffer();
      return new Promise<never>(() => undefined);
    });
    try {
      const download = createEngineDownload("engine.wasm", wasm.length, sending(Array.from(wasm, () => 0))), work = settled(download.load());
      await pass(170);
      expect(work).toEqual({});
      await pass(15);
      expect(work.error).toMatchObject({ name: "EngineStalledError", stage: "compile", message: "The browser did not finish compiling the engine within 180 s (engine.wasm, 8 bytes)." });
    } finally {
      vi.restoreAllMocks();
    }
  });

  it.each([["download", "engine_download_stalled"], ["compile", "engine_compile_stalled"]] as const)("the visitor gets the card of a failed start with a code of its own (%s)", async (stage, code) => {
    const host = new BrowserEngineHost({ moduleUrl: "engine.mjs", loadModule: () => Promise.reject(new EngineStalledError("It stopped.", stage)), createWorker: () => { throw new Error("not asked"); }, deliver: () => undefined });
    const session = new EngineSession({ createTransport: () => new DesktopTransport({ startEngine: () => host.start() }, () => Promise.reject(new Error("not asked"))) });
    const { phase, problem } = await session.start();
    expect(phase).toBe("failed");
    expect(problem).toMatchObject({ code, message: "It stopped.\nEngine: engine.mjs" });
    expect(problem!.details).toContain(`Code: ${code}`);
    expect(engineProblemToError(problem!, (key) => key)).toMatchObject({ code, headline: `engineProblem.${code}`, actions: [{ id: "retry" }] });
  });
});

describe("licences and headers", () => {
  it("lists every part of the engine and the interface with its source, and none of the desktop frame or the picture program", () => {
    expect(REPOSITORY).toBe(REPOSITORY_URL);
    const ids = demoItems("v1").map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(THIRD_PARTY.filter((e) => e.group !== "shell" && !e.desktopOnly).map((e) => e.id)));
    expect(ids.filter((id) => THIRD_PARTY.some((e) => e.id === id && (e.group === "shell" || e.desktopOnly)))).toEqual([]);
    expect(THIRD_PARTY.filter((e) => e.desktopOnly).map((e) => e.id)).toContain("cycles");
    expect(ids).toEqual(expect.arrayContaining(["emscripten", "musl", "llvm-libcxx", "llvm-libcxxabi", "llvm-libunwind", "llvm-compiler-rt"]));
    // The texts of the compiler's runtime come from the engine build; every other text is in the repository.
    const missing = demoItems("v1").flatMap(({ textFile }) => (textFile === null || existsSync(join(repoRoot, "app/public", textFile)) ? [] : [textFile]));
    expect(missing).toEqual(["emscripten", "musl", "llvm-libcxx", "llvm-libcxxabi", "llvm-libunwind", "llvm-compiler-rt"].map((id) => `licenses/${id}.txt`));
  });

  it("says in both languages how to build the engine with changed libraries, without a script", () => {
    for (const language of ["de", "en"] as const) {
      const html = noticesPage(language, "v1");
      expect(html).toContain(`<html lang="${language}">`);
      expect(html).toContain("engine/scripts/build-wasm.ps1 -Demo -FreshOcct");
      expect(html).toContain("Open CASCADE Technology");
      expect(html).not.toMatch(/<script| style=/i);
    }
  });

  it("allows WebAssembly and nothing else beyond the program's own policy", () => {
    expect(demoContentSecurityPolicy).toBe(contentSecurityPolicy.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'"));
    expect(demoContentSecurityPolicy).not.toMatch(/'unsafe-eval'|'unsafe-inline'|https?:/);
    expect(demoHeaders["Content-Security-Policy"]).toBe(demoContentSecurityPolicy);
    expect(demoMetaPolicy).not.toContain("frame-ancestors");
  });
});
