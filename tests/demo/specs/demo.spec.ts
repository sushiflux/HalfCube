// The browser demo in a real browser: the examples, a new part, saving, what is locked and why, errors, narrow windows.
import { existsSync } from "node:fs";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { EXAMPLE_IDS } from "../../../app/src/demo/files.ts";
import { nativeReleaseExe } from "../../unit/engine/helpers/builds.ts";
import { startEngine } from "../../unit/engine/helpers/harness.ts";
import { expect, facts, open, openExample, run, saveAs, test } from "../support/demo.ts";

test("offers the examples on the welcome screen, and names the own file as something for the program", async ({ demo }) => {
  await demo.goto(`${process.env.HALFCUBE_DEMO_URL}?lang=en`);
  await expect(demo.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  const welcome = demo.getByRole("dialog");
  await welcome.getByRole("button", { name: "Next" }).click();
  await welcome.getByRole("button", { name: "Next" }).click();
  await welcome.getByText("Open an example").click();
  await expect(demo.getByTestId("demo-own-file")).toBeDisabled();
  await expect(demo.getByTestId("demo-own-file")).toContainText("Only in the program");
  await demo.getByTestId("demo-example-shelf").click();
  await expect.poll(async () => (await facts(demo)).documentId).toBe("example-shelf");
});

for (const id of EXAMPLE_IDS) {
  test(`opens the example ${id}, and a change of it computes`, async ({ demo }) => {
    await open(demo);
    await openExample(demo, id);
    await expect.poll(async () => (await facts(demo)).volumes.length).toBeGreaterThan(0);
    const before = await facts(demo);
    expect(before.problems).toEqual([]);
    const [parameter] = before.parameters;
    if (parameter) await run(demo, "parameter.set", { id: parameter.id, value: id === "shelf" ? "200 mm" : "140 mm" });
    else await run(demo, "timeline.setSuppressed", { steps: [before.steps.at(-1)!.id], suppressed: true });
    await expect.poll(async () => (await facts(demo)).volumes[0]).not.toBeCloseTo(before.volumes[0]!, 3);
    expect((await facts(demo)).problems).toEqual([]);
  });
}

test("a new part: sketch, extrude, save as; the program's engine reads the file and computes the same", async ({ demo }) => {
  await open(demo);
  await demo.getByTestId("tool-sketch").click();
  await demo.getByTestId("tree-row-plane:xy").click();
  await expect(demo.getByTestId("finish-sketch")).toBeVisible();
  const drawn = await demo.evaluate(() =>
    (window as unknown as { __halfcube: { editor: { addRectangle(a: object, b: object): Promise<{ ok: boolean }> } } }).__halfcube.editor.addRectangle({ x: 0, y: 0 }, { x: 40, y: 25 }),
  );
  expect(drawn.ok).toBe(true);
  await demo.getByTestId("finish-sketch").click();
  await demo.getByTestId("tool-extrude").click();
  await demo.getByTestId("extrude-distance").fill("10");
  await demo.getByTestId("extrude-ok").click();
  await expect.poll(async () => (await facts(demo)).volumes[0] ?? 0).toBeCloseTo(10_000, 3);

  const saved = await saveAs(demo);
  expect(saved.name).toMatch(/\.hcube$/);
  await expect(demo.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
  test.skip(!existsSync(nativeReleaseExe), "the native engine is not built");
  const program = await startEngine({ kind: "native", path: nativeReleaseExe });
  try {
    const { doc } = await createFileEngine(() => program.client).unpack(new Uint8Array(saved.bytes));
    expect(doc.timeline.map((f) => f.type)).toEqual(["sketch", "extrude"]);
  } finally {
    await program.client.stop();
  }
});

for (const [lang, reason] of [["de", "Nur im Programm möglich"], ["en", "Only in the program"]] as const) {
  test(`locked entries stay visible with their reason (${lang})`, async ({ demo }) => {
    await open(demo, lang);
    await demo.getByTestId("file-menu-button").click();
    for (const key of ["save", "import", "export", "print"]) {
      const entry = demo.getByTestId(`file-menu-${key}`);
      await expect(entry).toBeDisabled();
      await expect(entry).toContainText(reason);
    }
    for (const key of ["new", "open", "saveAs"]) await expect(demo.getByTestId(`file-menu-${key}`)).toBeEnabled();
    await demo.keyboard.press("Escape");
    await demo.getByTestId("toolgroup-create-menu").click();
    const loft = demo.getByTestId("toolmenu-loft");
    await expect(loft).toBeDisabled();
    await expect(loft).toContainText(reason);
    await demo.keyboard.press("Escape");
    // The workspaces that need the program.
    await demo.getByTestId("workspace-button").click();
    for (const id of ["animation", "render", "drawing"]) {
      await expect(demo.getByTestId(`workspace-${id}`)).toBeDisabled();
      await expect(demo.getByTestId(`workspace-${id}`)).toContainText(reason);
    }
    await demo.keyboard.press("Escape");
    // The shortcut of a locked entry says why nothing happens.
    await demo.keyboard.press("Control+s");
    await expect(demo.getByText(reason).first()).toBeVisible();
  });
}

for (const [lang, reason] of [["de", "Nur im Programm möglich"], ["en", "Only in the program"]] as const) {
  test(`drawings stay in the program: the button is grey, and neither a click nor the address opens a sheet or its output (${lang})`, async ({ demo }) => {
    await open(demo, lang);
    await openExample(demo, "bracket");
    await expect.poll(async () => (await facts(demo)).volumes.length).toBe(1);
    const button = demo.getByTestId("drawing-button");
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute("aria-disabled", "true");
    // The reason stands in the tooltip of the button.
    await expect(demo.locator(".hc-tip", { has: button })).toHaveAttribute("data-tip", reason);
    await button.click({ force: true });
    await expect(demo.getByTestId("drawing-stage")).toHaveCount(0);
    await expect(demo.getByTestId("output-button")).toHaveCount(0);
    await demo.goto(`${process.env.HALFCUBE_DEMO_URL}?screen=main&lang=${lang}&workspace=drawing`);
    await expect(demo.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
    await expect(demo.getByTestId("tool-sketch")).toBeEnabled();
    await expect(demo.getByTestId("drawing-stage")).toHaveCount(0);
    await expect(demo.getByTestId("output-button")).toHaveCount(0);
  });
}

test("a crash of the engine is told with its full text, and the part is there again after the restart", async ({ demo }) => {
  await open(demo);
  await openExample(demo, "bracket");
  await expect.poll(async () => (await facts(demo)).volumes.length).toBe(1);
  const before = (await facts(demo)).volumes[0]!;
  const message = await demo.evaluate(async () => {
    const { client } = (window as unknown as { __halfcubeSession: { client: { request(c: object): { reply: Promise<unknown> } } } }).__halfcubeSession;
    return client.request({ type: "diagnostics.crash", mode: "intdiv" }).reply.then(
      () => "no crash",
      (e: Error) => e.message,
    );
  });
  expect(message).toContain("The WebAssembly engine crashed: RuntimeError: divide by zero");
  await expect(demo.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await run(demo, "parameter.add", { name: "Test", value: "1 mm" });
  await expect.poll(async () => (await facts(demo)).volumes[0] ?? 0, { timeout: 60_000 }).toBeCloseTo(before, 3);
});

test("a failed download says what was asked and answered, and the retry works", async ({ page }) => {
  let broken = true;
  await page.route("**/*.wasm", (route) => (broken ? route.fulfill({ status: 503 }) : route.fallback()));
  await page.goto(`${process.env.HALFCUBE_DEMO_URL}?screen=main&lang=en`);
  const screen = page.getByTestId("loading-screen");
  await screen.getByRole("button", { name: "Show details" }).click();
  await expect(screen).toContainText(/The engine could not be downloaded from http.*\.wasm: the server answered 503/);
  await expect(screen.getByRole("button", { name: /copy/i })).toBeVisible();
  broken = false;
  await screen.getByRole("button", { name: /try again|retry|restart/i }).click();
  await expect(screen).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled();
});

test("a download the server never answers ends after 45 s with its own code, and the retry works", async ({ page }) => {
  let silent = true;
  let asked = 0;
  await page.route("**/*.wasm", async (route) => {
    asked += 1;
    if (!silent) await route.fallback();
  });
  await page.clock.install();
  await page.goto(`${process.env.HALFCUBE_DEMO_URL}?screen=main&lang=de`);
  const screen = page.getByTestId("loading-screen");
  await expect.poll(() => asked).toBe(1);
  await expect(screen).toHaveAttribute("aria-busy", "true");
  await page.clock.fastForward("00:46");
  await expect(screen).toContainText("engine_download_stalled");
  await expect(screen).toHaveAttribute("aria-busy", "false");
  silent = false;
  await screen.getByRole("button", { name: "Erneut versuchen" }).click();
  await expect(screen).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled();
});

test("a computer without WebGPU draws with WebGL 2, and one without both gets the full error", async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem("halfcube.demo.help.seen", "intro,main,sketch,render");
    Object.defineProperty(Navigator.prototype, "gpu", { get: () => undefined });
  });
  await page.goto(`${process.env.HALFCUBE_DEMO_URL}?screen=main&lang=en`);
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("viewport").locator("canvas").first()).toBeVisible();
  await expect(page.getByText("HC-VIEW-001")).toHaveCount(0);
  await page.addInitScript(() => {
    for (const { prototype } of [HTMLCanvasElement, OffscreenCanvas]) Object.defineProperty(prototype, "getContext", { value: () => null });
  });
  await page.reload();
  await expect(page.getByText("HC-VIEW-001").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Copy" }).first()).toBeVisible();
});

test("a narrow window gets a note and downloads no engine; made wider, it starts", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => asked.push(r.url()));
  await page.setViewportSize({ width: 800, height: 700 });
  await page.goto(`${process.env.HALFCUBE_DEMO_URL}?screen=main&lang=en`);
  await expect(page.getByTestId("demo-gate")).toContainText("at least 960 pixels wide");
  await page.waitForTimeout(500);
  expect(asked.filter((u) => u.endsWith(".wasm"))).toEqual([]);
  await page.setViewportSize({ width: 1200, height: 700 });
  await expect(page.getByTestId("demo-gate")).toHaveCount(0);
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
});

test("a phone gets the note that the demo needs a computer", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.goto(`${process.env.HALFCUBE_DEMO_URL}?lang=de`);
  await expect(page.getByTestId("demo-gate")).toContainText("Maus und Tastatur");
  await context.close();
});

test("the licences page names OCCT, the source code and the way to relink, in both languages", async ({ demo }) => {
  await open(demo);
  const href = await demo.getByTestId("demo-bar-notices").getAttribute("href");
  await demo.goto(new URL(href!, process.env.HALFCUBE_DEMO_URL).href);
  await expect(demo.getByRole("heading", { name: "Open CASCADE Technology and planegcs" })).toBeVisible();
  await expect(demo.getByText("build-wasm.ps1 -Demo -FreshOcct")).toBeVisible();
  for (const link of await demo.locator("a[href^='licenses/']").all()) {
    const answer = await demo.request.get(new URL((await link.getAttribute("href"))!, process.env.HALFCUBE_DEMO_URL).href);
    expect(answer.status()).toBe(200);
  }
  await demo.getByRole("link", { name: "Deutsch" }).click();
  await expect(demo.getByRole("heading", { name: "Lizenzen und Quellcode" })).toBeVisible();
});

test("a shipped surface loads its pictures only when it is used, and the body shows it", async ({ demo }) => {
  const pictures: string[] = [];
  demo.on("request", (r) => {
    if (/\/assets\/[^/]+\.(?:jpg|webp)$/.test(r.url())) pictures.push(r.url());
  });
  await open(demo);
  await openExample(demo, "bracket");
  await expect.poll(async () => (await facts(demo)).volumes.length).toBe(1);
  expect(pictures).toEqual([]);

  const body = await demo.evaluate(() => (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { id: string }[] } } } }).__halfcube.model.getModelView().bodies[0]!.id);
  await run(demo, "body.setSurface", { bodies: [body], surface: "oaknatural" });
  await expect.poll(() => pictures.length).toBeGreaterThan(0);
  const textured = await demo.evaluate(() => {
    const doc = (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { appearances?: { libraryId?: string; texture?: object }[] } } } } }).__halfcube.model.document.getSnapshot();
    return (doc.appearances ?? []).filter((a) => a.libraryId === "surface/oaknatural" && a.texture !== undefined).length;
  });
  expect(textured).toBe(1);
  expect((await facts(demo)).problems).toEqual([]);
});
