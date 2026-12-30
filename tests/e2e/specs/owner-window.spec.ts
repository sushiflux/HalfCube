// The windows of a test run can be moved and resized by hand, and the test notices nothing (support/owner-window-main.cjs, owner-window.ts). The hand is
// played with the system's own window messages (support/owner-hand.ts); the mouse of the PC stays where it is.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ElectronApplication, Page } from "@playwright/test";
import { mm, must } from "../support/block4.ts";
import { modelSettled } from "../support/block5.ts";
import { launchElectron, resizeWindow, sizeWindow, type LaunchedElectron } from "../support/electron-app.ts";
import { cameraSettled } from "../support/faces.ts";
import { expect, test as base, type AppUnderTest } from "../support/fixtures.ts";
import { decodePng, differenceOf } from "../support/png.ts";
import { ownerHand, type Grip, type OwnerHand } from "../support/owner-hand.ts";

base.skip(process.platform !== "win32", "the windows are moved with Windows' own messages");

const folder = mkdtempSync(join(tmpdir(), "halfcube-owner-window-"));

// A program of this file only: its windows must not write or follow the place the owner really chose.
const test = base.extend<object, { electronHandle: LaunchedElectron; hand: OwnerHand }>({
  electronHandle: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, provide) => {
      const launched = await launchElectron({ language: "en", colorMode: "light", env: { HALFCUBE_E2E_WINDOW_FOLDER: folder } });
      await provide(launched);
      await launched.close();
      rmSync(folder, { recursive: true, force: true });
    },
    { scope: "worker" },
  ],
  hand: [
    async ({ electronHandle }, provide) => {
      const hand = await ownerHand(electronHandle.app);
      await provide(hand);
      hand.close();
    },
    { scope: "worker" },
  ],
});
test.describe.configure({ mode: "serial" });

interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The place and size the window really has (Win32), and what the program and the test are told. */
const windowNow = (app: ElectronApplication): Promise<{ real: Bounds; told: Bounds; focusable: boolean; focused: boolean }> =>
  app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.getParentWindow() === null)!;
    const prototype = Object.getPrototypeOf(win) as { getBounds: () => Electron.Rectangle };
    return { real: prototype.getBounds.call(win), told: win.getBounds(), focusable: win.isFocusable(), focused: win.isFocused() };
  });

interface Journey {
  facts: string[];
  pictures: Map<string, Buffer>;
}

/**
 * The same facts and the same pictures. Two pictures of an untouched window differ by one colour step in a few pixels (the graphics card). After the page was
 * shown at another scale the card also keeps the outlines of small symbols from there: some edge pixels of an icon are a shade lighter or darker
 * (measured: up to 218 pixels, up to 61 steps). Anything the test could notice, like a button that lights up, changes thousands.
 */
const CARD = { pixels: 100, largest: 1 };
const SYMBOL_EDGES = { pixels: 400, largest: 80 };
function expectSame(now: Journey, before: Journey, allowed: typeof CARD): void {
  expect(now.facts).toEqual(before.facts);
  expect([...now.pictures.keys()]).toEqual([...before.pictures.keys()]);
  const different = [...now.pictures].flatMap(([name, png]) => {
    const [a, b] = [decodePng(png), decodePng(before.pictures.get(name)!)];
    if (a.width !== b.width || a.height !== b.height) return [`${name}: ${a.width} x ${a.height} instead of ${b.width} x ${b.height}`];
    const { pixels, largest, at } = differenceOf(a, b);
    if (largest <= allowed.largest && pixels <= allowed.pixels) return [];
    void test.info().attach(`${name} (now)`, { body: png, contentType: "image/png" });
    void test.info().attach(`${name} (untouched)`, { body: before.pictures.get(name)!, contentType: "image/png" });
    return [`${name}: ${pixels} pixels by up to ${largest}, at ${at?.x},${at?.y}`];
  });
  expect(different).toEqual([]);
}

const pageSize = (page: Page) => page.evaluate(() => `${innerWidth}x${innerHeight}@${devicePixelRatio}`);

/** Clicks, types, turns and zooms the 3D view, changes the size of the page in every way the suite uses, and writes down all it sees. */
async function journey(app: AppUnderTest): Promise<Journey> {
  const { page } = app;
  const seen: string[] = [];
  const pictures = new Map<string, Buffer>();
  const note = async (name: string, take = () => page.screenshot({ animations: "disabled" })): Promise<void> => {
    await modelSettled(page);
    await cameraSettled(page);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    // What still fades in or out has come to rest when two pictures in a row are the same.
    let last: Buffer | undefined;
    await expect(async () => {
      const before = last;
      last = await take();
      expect(before?.equals(last)).toBe(true);
    }).toPass({ intervals: [150], timeout: 20_000 });
    pictures.set(name, last!);
    seen.push(`${name}: ${await pageSize(page)}`);
  };
  const pose = async (name: string): Promise<void> => {
    await cameraSettled(page);
    seen.push(`${name}: ${await page.evaluate(() => JSON.stringify((window as unknown as { __halfcube: { viewport: { getCameraPose(): unknown } } }).__halfcube.viewport.getCameraPose(), (_key, value: unknown) => (typeof value === "number" ? Number(value.toFixed(9)) : value)))}`);
  };
  await app.open("?screen=main&lang=en");
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.evaluate(() => {
    const events: string[] = ((window as unknown as { __events: string[] }).__events = []);
    for (const type of ["pointerdown", "pointerup", "click", "wheel"] as const)
      window.addEventListener(type, (e) => events.push(`${type} ${e.clientX},${e.clientY} ${(e as WheelEvent).deltaY ?? ""} ${(e.target as Element).tagName}`), true);
    window.addEventListener("resize", () => events.push(`resize ${innerWidth}x${innerHeight}`));
  });
  await must(page, "box.create", { plane: "xy", width: mm(60), depth: mm(40), height: mm(25), centerX: 0, centerY: 0 });
  await page.getByTestId("nav-fit").click();
  await note("box");

  const view = (await page.getByTestId("viewport-host").boundingBox())!;
  const middle = { x: Math.round(view.x + view.width / 2), y: Math.round(view.y + view.height / 2) };
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down({ button: "middle" });
  await page.keyboard.down("Shift");
  for (let i = 1; i <= 25; i++) {
    await page.mouse.move(middle.x + i * 7, middle.y + i * 3.5);
    await page.waitForTimeout(20);
  }
  await page.keyboard.up("Shift");
  await page.mouse.up({ button: "middle" });
  await pose("dragged");
  await page.mouse.wheel(0, -200);
  await pose("zoomed");
  await page.mouse.move(2, 2);
  await note("turned");

  await page.getByTestId("settings-button").click();
  await expect(page.getByTestId("settings-dialog")).toBeVisible();
  await note("dialog", () => page.getByTestId("settings-dialog").screenshot({ animations: "disabled" }));
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-dialog")).toHaveCount(0);

  await sizeWindow(app.electron, page, 1100, 800);
  await note("window 1100 x 800");
  const ownSize = await page.evaluate(() => `resize ${innerWidth}x${innerHeight}`);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1000, deviceScaleFactor: 2, mobile: false });
  await expect.poll(() => pageSize(page)).toBe("1280x1000@2");
  await note("1280 x 1000 at scale 2", async () => Buffer.from((await cdp.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  await note("a part of it", async () => Buffer.from((await cdp.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 640, height: 300, scale: 1 } })).data, "base64"));
  // Another monitor: only the device scale factor changes, and the 3D view has to hear of it.
  const drawnAt = () => page.evaluate(() => Math.round((10 * document.querySelector<HTMLCanvasElement>("[data-testid='viewport-host'] canvas")!.width) / document.querySelector("[data-testid='viewport-host'] canvas")!.clientWidth) / 10);
  await page.screenshot();
  for (const factor of [1.5, 1]) {
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1000, deviceScaleFactor: factor, mobile: false });
    await expect.poll(drawnAt, { message: `the 3D view draws at ${factor}` }).toBe(factor);
    await page.screenshot();
  }
  await cdp.send("Emulation.clearDeviceMetricsOverride");
  // Two changes of size right after each other may reach the page as one "resize", so the first has to arrive before the second is made. The event comes
  // with the next frame, after the size itself can be read.
  await expect.poll(() => page.evaluate(() => (window as unknown as { __events: string[] }).__events.findLast((event) => event.startsWith("resize")))).toBe(ownSize);
  await cdp.detach();
  await page.setViewportSize({ width: 960, height: 600 });
  await expect.poll(() => pageSize(page)).toBe("960x600@1");
  await note("960 x 600");
  // A held page hears of a new device scale factor with an additional "resize" to the size it has.
  const events = await page.evaluate(() => (window as unknown as { __events: string[] }).__events);
  seen.push(...events.filter((event, i) => !event.startsWith("resize") || event !== events[i - 1]));
  return { facts: seen, pictures };
}

/** The real mouse of the PC may lie over the window; every movement of it would be an input the journey does not know. */
const withoutRealMouse = (app: AppUnderTest) => app.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setIgnoreMouseEvents(true));
let undisturbed: Journey;

test.describe("a run that clicks, types, drags and compares pictures", () => {
  test.beforeEach(({ app }) => {
    test.setTimeout(120_000);
    return withoutRealMouse(app);
  });

  test("warms up", async ({ app }) => {
    expect((await journey(app)).facts).not.toEqual([]);
  });

  test("sees this in a window nobody touches", async ({ app }) => {
    undisturbed = await journey(app);
    const { real, told } = await windowNow(app.electron);
    expect(real).toEqual(told);
  });

  test("sees the same every time", async ({ app }) => {
    expectSame(await journey(app), undisturbed, CARD);
  });

  test("sees the same after its window was minimized in the middle of the run", async ({ app, hand }) => {
    const before = (await windowNow(app.electron)).real;
    await hand.click("minimize");
    await expect.poll(async () => (await hand.visible()).height).toBeLessThan(60);
    try {
      expectSame(await journey(app), undisturbed, CARD);
    } finally {
      await hand.click("middle");
    }
    await expect.poll(async () => (await windowNow(app.electron)).real).toEqual(before);
  });

  test("sees the same while its window is moved and resized all the time", async ({ app, hand }) => {
    let stop = false;
    let drags = 0;
    const ways: [Grip, number, number][] = [
      ["corner", -500, -300],
      ["title", 50, 60],
      ["right", 260, 0],
      ["bottom", 0, -150],
      ["title", -50, -60],
      ["corner", 180, 110],
    ];
    const owner = (async () => {
      for (; !stop; drags++) await hand.drag(...ways[drags % ways.length]!);
    })();
    let disturbed: Journey;
    try {
      disturbed = await journey(app);
    } finally {
      stop = true;
      await owner;
    }
    expect(drags, "the window was dragged all the time").toBeGreaterThan(8);
    const { real, told } = await windowNow(app.electron);
    expect(real.width).not.toBe(told.width);
    expectSame(disturbed, undisturbed, SYMBOL_EDGES);
  });
});

test("a window moves with its title bar and grows and shrinks at its edges, the page keeps its size, the focus stays away", async ({ app, hand }) => {
  await app.open("?screen=main&lang=en");
  await expect(app.page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  const page = await pageSize(app.page);
  const before = await windowNow(app.electron);

  await hand.drag("title", 60, 45);
  let now = await windowNow(app.electron);
  expect(now.real).toEqual({ ...before.real, x: before.real.x + 60, y: before.real.y + 45 });
  expect(now.told, "the test still sees the old place").toEqual(before.told);

  // From whatever size it has, far below the smallest window of the program.
  await hand.drag("corner", 700 - now.real.width, 400 - now.real.height);
  const small = await windowNow(app.electron);
  expect(small.real.width, "smaller than the program's smallest window").toBeLessThan(960);
  expect(small.real.height).toBeLessThan(600);
  expect({ x: small.real.x, y: small.real.y }).toEqual({ x: now.real.x, y: now.real.y });
  expect(small.told).toEqual(before.told);
  // The window keeps the proportions of the page: nothing is left empty beside it.
  const [width, height] = page.split("@")[0]!.split("x").map(Number) as [number, number];
  const frame = { width: before.told.width - width, height: before.told.height - height };
  expect(Math.abs((small.real.width - frame.width) / width - (small.real.height - frame.height) / height)).toBeLessThan(0.002);
  expect(await pageSize(app.page)).toBe(page);

  await hand.drag("left", -100, 0);
  now = await windowNow(app.electron);
  expect(now.real.x + now.real.width, "the right edge stays").toBe(small.real.x + small.real.width);
  expect(now.real.width).toBeGreaterThan(small.real.width + 80);
  expect(await pageSize(app.page)).toBe(page);
  expect({ focusable: now.focusable, focused: now.focused }).toEqual({ focusable: false, focused: false });

  await hand.drag("top-left", 60, 40);
  const cut = await windowNow(app.electron);
  expect({ x: cut.real.x + cut.real.width, y: cut.real.y + cut.real.height }, "the opposite corner stays").toEqual({ x: now.real.x + now.real.width, y: now.real.y + now.real.height });
  expect(cut.real.width).toBeLessThan(now.real.width - 30);
  now = cut;

  // A size the test sets counts for the page; the window stays as the owner made it.
  await sizeWindow(app.electron, app.page, 1000, 700);
  const sized = await windowNow(app.electron);
  expect({ width: sized.told.width - frame.width, height: sized.told.height - frame.height }).toEqual({ width: 984, height: 661 });
  expect(sized.real).toEqual(now.real);
});

test("a click on the title bar without a movement leaves nothing on the mouse", async ({ app, hand }) => {
  const before = (await windowNow(app.electron)).real;
  await hand.pressAndWander(150, 90, true);
  expect((await windowNow(app.electron)).real).toEqual(before);
  // Let go where no window of the run heard of it.
  await hand.pressAndWander(-150, 90, false);
  expect((await windowNow(app.electron)).real).toEqual(before);
  // A press on a button is called off by letting go beside it, and the page hears nothing of it.
  await app.page.evaluate(() => {
    const heard: string[] = ((window as unknown as { __heard: string[] }).__heard = []);
    for (const type of ["pointerdown", "pointerup"]) window.addEventListener(type, () => heard.push(type), true);
  });
  await hand.slideOff();
  expect((await windowNow(app.electron)).real).toEqual(before);
  expect(await app.page.evaluate(() => (window as unknown as { __heard: string[] }).__heard)).toEqual([]);
});


test.describe("the next window", () => {
  let own = "";
  test.beforeEach(() => {
    test.setTimeout(180_000);
    own = mkdtempSync(join(tmpdir(), "halfcube-owner-place-"));
  });
  test.afterEach(() => rmSync(own, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

  const start = () => launchElectron({ env: { HALFCUBE_E2E_WINDOW_FOLDER: own } });
  /** How a window appeared (its very first place), and what the test is told about it. */
  const appeared = async (program: LaunchedElectron) => {
    const main = () =>
      program.app.evaluate(({ BrowserWindow }) => {
        const { __ownerWindow } = globalThis as unknown as { __ownerWindow: { shownAt(id: number): Bounds | null } };
        return __ownerWindow.shownAt(BrowserWindow.getAllWindows().find((w) => w.getParentWindow() === null)!.webContents.id);
      });
    await expect.poll(main).not.toBeNull();
    return { first: await main(), ...(await windowNow(program.app)), page: await pageSize(program.page) };
  };
  const move = async (program: LaunchedElectron, ...drags: Parameters<OwnerHand["drag"]>[]) => {
    const hand = await ownerHand(program.app);
    for (const drag of drags) await hand.drag(...drag);
    hand.close();
    return (await windowNow(program.app)).real;
  };

  test("a minimized kept place gives the same pixels as a normal window, drawn at full speed", async () => {
    /** The journey in a program of its own, as the next one of a run finds the kept place. */
    const travel = async (): Promise<{ journey: Journey; real: Bounds; seen: Bounds }> => {
      const program = await start();
      const hand = await ownerHand(program.app);
      try {
        await withoutRealMouse({ electron: program.app } as AppUnderTest);
        const open = async (search = ""): Promise<void> => {
          await resizeWindow(program.app, 1440, 900);
          await program.page.goto(`app://halfcube/index.html${search}`);
        };
        const result = await journey({ page: program.page, electron: program.app, open } as AppUnderTest);
        // A page that is throttled because nothing of it can be seen draws one frame a second or none.
        const frames = await program.page.evaluate(
          () =>
            new Promise<{ state: string; milliseconds: number }>((done) => {
              const from = performance.now();
              let left = 60;
              const next = (): void => {
                if (--left) requestAnimationFrame(next);
                else done({ state: document.visibilityState, milliseconds: performance.now() - from });
              };
              requestAnimationFrame(next);
            }),
        );
        expect(frames.state).toBe("visible");
        expect(frames.milliseconds, "60 frames").toBeLessThan(5000);
        return { journey: result, real: (await windowNow(program.app)).real, seen: await hand.visible() };
      } finally {
        hand.close();
        await program.close();
      }
    };
    const normal = await travel();
    expect(normal.seen.height, "the whole window").toBeGreaterThan(500);

    const owner = await start();
    await appeared(owner);
    const hand = await ownerHand(owner.app);
    await hand.click("minimize");
    await expect.poll(async () => (await hand.visible()).height).toBeLessThan(60);
    hand.close();
    await owner.close();

    const minimized = await travel();
    expect(minimized.seen.height, "it opened minimized").toBeLessThan(60);
    expect({ width: minimized.real.width, height: minimized.real.height }, "at its full size").toEqual({ width: normal.real.width, height: normal.real.height });
    expectSame(minimized.journey, normal.journey, CARD);
  });

  for (const scale of ["1", "monitor"])
    test(`appears where the owner left the last one and in that size, round after round (scale: ${scale})`, async () => {
      const before = process.env.HALFCUBE_E2E_FORCE_DPR;
      process.env.HALFCUBE_E2E_FORCE_DPR = scale;
      try {
        const first = await start();
        const usual = await appeared(first);
        expect(usual.real).toEqual(usual.told);
        const left = await move(first, ["title", 41, 33], ["corner", -503, -301]);
        expect(left.width).toBeLessThan(usual.real.width);
        // Ended from outside, the way a test does it: the place was kept when the owner let go.
        await first.kill();
        await first.close().catch(() => undefined);

        for (let round = 1; round <= 3; round++) {
          const next = await start();
          const now = await appeared(next);
          expect(now.first, `round ${round}: when it appears`).toEqual(left);
          expect(now.real, `round ${round}: afterwards`).toEqual(left);
          expect(now.told, "the test sees the usual window").toEqual(usual.told);
          expect(now.page).toBe(usual.page);
          await next.close();
        }
      } finally {
        if (before === undefined) delete process.env.HALFCUBE_E2E_FORCE_DPR;
        else process.env.HALFCUBE_E2E_FORCE_DPR = before;
      }
    });

  test("the buttons of the title bar make it small and large without the focus, and the next window keeps the small one", async () => {
    let program = await start();
    const usual = await appeared(program);
    const area = await program.app.evaluate(({ screen }, rect) => screen.getDisplayMatching(rect).workArea, usual.real);
    let hand = await ownerHand(program.app);
    const next = async (): Promise<Bounds | null> => {
      hand.close();
      await program.close();
      program = await start();
      hand = await ownerHand(program.app);
      const now = await appeared(program);
      expect(now.told).toEqual(usual.told);
      expect(now.page).toBe(usual.page);
      return now.first;
    };
    /** Waits for the window to have come to rest at another place than before. */
    const changed = async (before: Bounds): Promise<Bounds> => {
      await expect.poll(async () => (await windowNow(program.app)).real).not.toEqual(before);
      const now = await windowNow(program.app);
      expect({ focusable: now.focusable, focused: now.focused, told: now.told }).toEqual({ focusable: false, focused: false, told: usual.told });
      expect(await pageSize(program.page)).toBe(usual.page);
      return now.real;
    };
    /** At its full size in the upper left corner, and nothing of it to be seen but a piece of the title bar. */
    const isSmall = async (r: Bounds): Promise<void> => {
      expect({ width: r.width, height: r.height }, "not resized, so the page is not scaled").toEqual({ width: usual.real.width, height: usual.real.height });
      expect({ x: r.x, y: r.y }, "in the upper left corner").toEqual({ x: area.x, y: area.y });
      const seen = await hand.visible();
      expect({ x: seen.x, y: seen.y }).toEqual({ x: area.x, y: area.y });
      expect(seen.width).toBeLessThanOrEqual(240);
      expect(seen.height).toBeLessThan(60);
    };
    const isLarge = (r: Bounds): void => {
      expect(r.width).toBeGreaterThan(usual.real.width);
      expect(r.x >= area.x && r.y >= area.y && r.x + r.width <= area.x + area.width && r.y + r.height <= area.y + area.height, "on its monitor").toBe(true);
      expect(Math.max(r.width / area.width, r.height / area.height), "as large as fits").toBeGreaterThan(0.95);
    };
    try {
      await hand.drag("title", 40, 30);
      const own = (await windowNow(program.app)).real;
      expect(own).toEqual({ ...usual.real, x: usual.real.x + 40, y: usual.real.y + 30 });

      await hand.click("minimize");
      const small = await changed(own);
      await isSmall(small);
      // The test goes on in the small picture.
      await program.page.mouse.click(5, 5);
      expect(await next()).toEqual(small);
      await isSmall(small);
      await hand.click("middle");
      expect(await changed(small)).toEqual(own);
      expect(await hand.visible(), "the whole window again").toEqual(own);

      await hand.click("maximize");
      const large = await changed(own);
      isLarge(large);
      // Large is not carried over: a page shown larger does not give a test the same pixels.
      expect(await next()).toEqual(own);
      await hand.click("maximize");
      expect(await changed(own)).toEqual(large);
      await hand.click("minimize");
      await isSmall(await changed(large));
      await hand.click("middle");
      expect(await changed(small), "back to what it was before it became small").toEqual(large);
      await hand.click("maximize");
      expect(await changed(large)).toEqual(own);

      await hand.doubleClick();
      expect(await changed(own)).toEqual(large);
      await hand.doubleClick();
      expect(await changed(large)).toEqual(own);

      // Pulled down by its title bar, a large window gets its own size back.
      await hand.click("maximize");
      await changed(own);
      await hand.drag("title", 30, 200);
      const pulled = (await windowNow(program.app)).real;
      expect({ width: pulled.width, height: pulled.height, y: pulled.y }).toEqual({ width: own.width, height: own.height, y: large.y + 200 });
      expect(await next()).toEqual(pulled);

      // Closing would only make the test fail: the window goes out of the way instead.
      await hand.click("close");
      await isSmall(await changed(pulled));
      expect(program.app.windows()).toHaveLength(1);
    } finally {
      hand.close();
      await program.close();
    }
  });

  test("a second one at the same time lies a little beside the first, also when nobody ever moved one", async () => {
    const first = await start();
    const usual = await appeared(first);
    expect(usual.first).toEqual(usual.told);
    const beside = await start();
    const second = await appeared(beside);
    expect(second.first).toEqual({ ...usual.real, x: usual.real.x + 32, y: usual.real.y + 32 });
    expect(second.told, "the test sees the usual window").toEqual(usual.told);
    expect(second.page).toBe(usual.page);
    await beside.close();
    await first.close();
  });

  test("only moved, it keeps the usual size; a second one at the same time lies a little beside it; a place that is gone does not count", async () => {
    const first = await start();
    const usual = await appeared(first);
    const left = await move(first, ["title", -37, 51]);
    expect(left).toEqual({ ...usual.real, x: usual.real.x - 37, y: usual.real.y + 51 });
    const beside = await start();
    expect((await appeared(beside)).first).toEqual({ ...left, x: left.x + 32, y: left.y + 32 });
    await beside.close();
    await first.close();
    const alone = await start();
    expect((await appeared(alone)).first).toEqual(left);
    await alone.close();

    writeFileSync(join(own, "place.json"), JSON.stringify({ x: 90_000, y: 90_000, width: 700, height: 440, resized: true }));
    const back = await start();
    expect((await appeared(back)).first, "its monitor is gone").toEqual(usual.real);
    await back.close();
  });
});
