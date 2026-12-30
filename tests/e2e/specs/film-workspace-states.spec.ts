// What can happen to a film, as the render workspace shows it in the real program with the stand-in picture program: every failure with its code, folded and unfolded,
// in the narrowest window in both modes; a film that cannot go on, one that cannot be read, a lost picture, too little room; preparing and saving called off; the
// program closed in the middle; and the whole way by keyboard. States the stand-in cannot bring about are put into the film store of the running program.
import type { Page } from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FilmState } from "../../../app/src/film/types.ts";
import { launchElectron } from "../support/electron-app.ts";
import { expect, extrudeWithDialog, makeSketchWithRectangle, startMain, test } from "../support/files.ts";
import { boxOn, cylinderOn, documentWith, look, openScene, type V3 } from "../support/inspect.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";

const SHOTS = process.env.HALFCUBE_FILM_SHOTS;

type Loose = Record<string, (...args: unknown[]) => unknown>;
interface Hooks {
  __halfcube: { model: { films: { getState(): FilmState; set(patch: object): void; deps: { bridge: Loose } }; commands: { run(id: string, p?: object): Promise<{ ok: boolean }> } } };
}

type App = Parameters<typeof openScene>[0];
interface Options { mode?: "light" | "dark"; width?: number; height?: number; lang?: "de" | "en" | "es" | "fr" | "it" | "ru" }

const product = () =>
  documentWith(
    [cylinderOn("f1", "Dose", [-30, 20], 104, 74, { body: "b1" }), boxOn("f2", "Platte", [12, -66], [44, 30, 14], { body: "b2" })],
    [
      { id: "b1", name: "Dose", createdBy: "f1" },
      { id: "b2", name: "Platte", createdBy: "f2" },
    ],
  );

const films = (page: Page): Promise<FilmState> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.films.getState());
const film = async (page: Page) => (await films(page)).films[0]!;
const put = (page: Page, patch: object) => page.evaluate((p) => (window as unknown as Hooks).__halfcube.model.films.set(p), patch);
const active = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? document.activeElement?.tagName);
/** The focused element shows it: itself or, for a tile, its picture. */
const ringed = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    return [el, ...el.querySelectorAll("*")].some((x) => getComputedStyle(x).outlineStyle !== "none" && parseFloat(getComputedStyle(x).outlineWidth) > 0);
  });

async function workspace(page: Page, id: "design" | "render"): Promise<void> {
  await page.getByTestId("workspace-button").click();
  await page.getByTestId(`workspace-${id}`).click();
  await expect(page.getByTestId("workspace-button")).toHaveAttribute("data-workspace", id);
}

async function open(page: Page, app: App, o: Options = {}): Promise<void> {
  await openScene(app, await page.context().newCDPSession(page), product(), 2, { lang: o.lang ?? "de", scale: 1, mode: o.mode ?? "light", size: { width: o.width ?? NARROWEST_WIDTH, height: o.height ?? 640 } });
  await look(page, [0, 0, 30], [0.45, -1, 0.35] as V3, 620);
  await workspace(page, "render");
  await page.evaluate(async () => {
    const { model } = (window as unknown as { __halfcube: { model: { films: { getState(): { films: { id: string }[] }; delete(id: string): Promise<unknown> } } } }).__halfcube;
    for (const f of model.films.getState().films) await model.films.delete(f.id);
  });
}

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

/** A short, small turn that is paused after its first pictures. */
async function pausedFilm(page: Page): Promise<string> {
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.commands.run("film.start", { kind: "turntable", quality: "draft", size: "hd", seconds: 3 }));
  await expect.poll(async () => (await film(page))?.done ?? 0, { timeout: 90_000 }).toBeGreaterThanOrEqual(2);
  const { id } = await film(page);
  await page.evaluate((i) => (window as unknown as Hooks).__halfcube.model.commands.run("film.pause", { film: i }), id);
  await expect(page.getByTestId("film-resume")).toBeVisible();
  return id;
}

/** The notice lies inside the window and nothing in it is cut, folded and unfolded; it can be copied. Returns what is wrong. */
async function notice(page: Page, testId: string, label: string, shotName: string | null): Promise<string[]> {
  const box = page.getByTestId(testId);
  await expect(box).toBeVisible();
  const found: string[] = [];
  const check = async (how: string) => {
    const wrong = await box.evaluate((root) => {
      const r = root.getBoundingClientRect(), out: string[] = [];
      if (r.left < 0 || r.right > innerWidth + 0.5 || r.top < 0) out.push("outside");
      // Held by the box around it: what does not fit there must be reachable by scrolling.
      const holder = root.parentElement!;
      if (r.bottom > holder.getBoundingClientRect().bottom + 0.5 && holder.scrollHeight <= holder.clientHeight) out.push("unreachable");
      for (const x of root.querySelectorAll("div,p,button,span"))
        if (!x.closest("[aria-hidden=true], .invisible") && getComputedStyle(x).display !== "inline" && x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflowX !== "auto" && x.clientWidth > 1) out.push(`cut: ${x.textContent}`);
      return out;
    });
    found.push(...wrong.map((w) => `${label} ${how} ${w}`));
  };
  await check("folded");
  await expect(box.getByRole("button", { name: /Kopieren|Копировать/ })).toBeVisible();
  if (shotName) await shot(page, `${shotName}-folded`);
  const unfold = box.locator("button[aria-expanded]").first();
  if ((await unfold.getAttribute("aria-expanded")) === "false") await unfold.click();
  await check("unfolded");
  // Unfolded it still ends inside the view.
  const inside = await box.boundingBox(), view = (await page.getByTestId("viewport-host").boundingBox())!;
  if (testId === "film-failure" && inside!.y + inside!.height > view.y + view.height) found.push(`${label} unfolded below the view`);
  if (shotName) await shot(page, `${shotName}-open`);
  return found;
}

const own = (reason: string, more: object = {}) => ({ kind: "film", reason, detail: "EPERM: operation not permitted, open", ...more });
const FAILURES: readonly [name: string, failure: object][] = [
  ["001", own("disk_full", { bytes: { needed: 1_900_000_000, free: 420_000_000 } })],
  ["002", own("disk_failed")],
  ["003", own("too_large")],
  ["004", own("other_program")],
  ["005", own("damaged")],
  ["006", own("elsewhere")],
  ["007", own("gone")],
  ["008", own("picture_failed", { picture: 93, render: { reason: "memory", detail: "" } })],
  ["009", own("picture_lost", { picture: 12 })],
  ["010", own("motion_failed")],
  ["011", own("nothing_moves")],
  ["012", own("internal")],
  ["013", own("not_here")],
];

test.describe("what can happen to a film", () => {
  test.beforeEach(() => test.setTimeout(420_000));
  // The program is shared with the specs that follow: no film of these may stay behind.
  test.afterEach(({ app }) =>
    app.page.evaluate(async () => {
      const films = (window as unknown as { __halfcube?: { model?: { films?: { getState(): { films: { id: string }[] }; delete(id: string): Promise<unknown> } } } }).__halfcube?.model?.films;
      for (const film of films?.getState().films ?? []) await films!.delete(film.id);
    }),
  );
  test.afterEach(({ app }) =>
    app.electron.evaluate(() => {
      delete process.env.HALFCUBE_TEST_RENDER;
    }),
  );

  for (const lang of ["de", "ru"] as const)
    for (const mode of ["light", "dark"] as const) {
      test(`every failure with its code, folded and unfolded (${lang}, ${mode})`, async ({ app }) => {
        const { page } = app;
        await open(page, app, { lang, mode });
        await pausedFilm(page);
        const found: string[] = [];
        const look_ = (name: string) => (lang === "de" && mode === "light") || ["001", "008"].includes(name) ? `state-${lang}-${mode}-${name}` : null;
        for (const [name, failure] of FAILURES) {
          await put(page, { failure });
          await expect(page.getByTestId("film-failure")).toHaveAttribute("data-error-code", `HC-FILM-${name}`);
          found.push(...(await notice(page, "film-failure", name, look_(name))));
          await page.getByTestId("film-failure-close").click();
          await expect(page.getByTestId("film-failure")).toHaveCount(0);
        }
        // The same at the film itself: it paused for a reason, or the rest cannot be calculated.
        const [one] = (await films(page)).films;
        for (const [name, patch] of [
          ["paused-full", { failure: FAILURES[0]![1], rest: "possible" }],
          ["other-program", { failure: null, rest: "other_program" }],
          ["damaged", { failure: null, rest: "damaged" }],
        ] as const) {
          await put(page, { films: [{ ...one, ...patch }] });
          found.push(...(await notice(page, "film-failure", name, `state-${lang}-${mode}-${name}`)));
          await expect(page.getByTestId("film-resume")).toHaveCount(name === "paused-full" ? 1 : 0);
          await expect(page.getByTestId("film-save")).toBeEnabled();
        }
        await put(page, { films: [{ ...one, phase: "elsewhere", failure: null }] });
        await expect(page.getByTestId("film-delete")).toBeDisabled();
        await expect(page.getByTestId("film-save")).toHaveCount(0);
        await shot(page, `state-${lang}-${mode}-elsewhere`);
        // A film whose description cannot be read: the message of a damaged one, and its size.
        await put(page, { films: [], broken: [{ id: one!.id, bytes: 48_000_000 }] });
        await page.locator("[data-testid^=render-tile-film-]").first().click();
        await expect(page.getByTestId("film-broken")).toHaveAttribute("data-error-code", "HC-FILM-005");
        found.push(...(await notice(page, "film-broken", "broken", `state-${lang}-${mode}-broken`)));
        // Too little room, said before the start.
        await put(page, { broken: [] });
        await page.getByTestId("render-choose").click();
        await page.getByTestId("render-make-turntable").click();
        await page.keyboard.press("Escape");
        await put(page, { freeBytes: 1_000_000 });
        await expect(page.getByTestId("film-panel").or(page.getByTestId("film-estimate")).getByTestId("film-nospace")).toBeVisible();
        await shot(page, `state-${lang}-${mode}-nospace`);
        expect(found).toEqual([]);
      });
    }

  test("a picture that is lost on the disk is said so over the film", async ({ app }) => {
    const { page } = app;
    await open(page, app, { width: 1280, height: 800 });
    const id = await pausedFilm(page);
    await workspace(page, "design");
    const folder = await app.electron.evaluate(({ app: program }) => program.getPath("userData"));
    const pictures = readdirSync(folder, { recursive: true }).map(String).filter((name) => name.includes(id) && name.endsWith(".png"));
    expect(pictures.length).toBeGreaterThanOrEqual(2);
    for (const name of pictures) writeFileSync(join(folder, name), "not a picture");
    await workspace(page, "render");
    await page.locator("[data-testid^=render-tile-film-]").first().click();
    await expect(page.getByTestId("film-failure")).toHaveAttribute("data-error-code", "HC-FILM-009", { timeout: 30_000 });
    await shot(page, "state-lost-picture");
  });

  test("preparing and saving can be called off, and nothing of them stays", async ({ app, files }) => {
    const { page } = app;
    await open(page, app, { width: 1280, height: 800 });
    // The main process takes its time to make room for the film, so that there is something to call off.
    const slow = (call: "begin" | "picture", ms: number) =>
      page.evaluate(
        ([name, wait]) => {
          const store = (window as unknown as Hooks).__halfcube.model.films;
          const bridge = store.deps.bridge;
          const original = bridge[name]!.bind(bridge);
          store.deps = { ...store.deps, bridge: { ...bridge, [name]: async (...a: unknown[]) => (await new Promise((r) => setTimeout(r, wait)), original(...a)) } };
        },
        [call, ms] as const,
      );
    await slow("begin", 3000);
    await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.commands.run("film.start", { kind: "turntable", quality: "draft", size: "hd", seconds: 3 }));
    await expect(page.getByTestId("film-preparing")).toBeVisible();
    await shot(page, "state-preparing");
    await page.getByTestId("film-prepare-cancel").click();
    await expect.poll(async () => (await films(page)).preparing, { timeout: 30_000 }).toBeNull();
    expect((await films(page)).films).toEqual([]);
    expect((await films(page)).failure).toBeNull();
    await expect(page.getByTestId("render-stage")).toHaveAttribute("data-shown", "model");

    await open(page, app, { width: 1280, height: 800 });
    await pausedFilm(page);
    await slow("picture", 2000);
    const path = files.path("off.mp4");
    await files.answerSave(path);
    await page.getByTestId("film-save").click();
    await expect(page.getByTestId("film-saving")).toBeVisible();
    await shot(page, "state-saving");
    await page.getByTestId("film-save-cancel").click();
    await expect(page.getByTestId("film-saving")).toBeHidden({ timeout: 30_000 });
    await expect(page.getByTestId("film-save")).toBeEnabled();
    expect(existsSync(path)).toBe(false);
    expect((await films(page)).failure).toBeNull();
  });

  test("going on while a picture is being made says why nothing happens", async ({ app }) => {
    const { page } = app;
    await app.electron.evaluate(() => {
      process.env.HALFCUBE_TEST_RENDER = "slow";
    });
    await open(page, app, { width: 1280, height: 800 });
    await pausedFilm(page);
    await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.commands.run("render.start", { quality: "fine", size: "4k" }));
    await page.locator("[data-testid^=render-tile-film-]").first().click();
    await page.getByTestId("film-resume").click();
    await expect(page.getByTestId("status-message")).toContainText("Es rechnet schon");
    expect((await film(page)).phase).toBe("paused");
    await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.commands.run("render.cancel"));
  });

  test("by keyboard from the button to the deleted film", async ({ app }) => {
    const { page } = app;
    await open(page, app, { width: 1280, height: 800 });
    await page.getByTestId("render-choose").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("render-menu")).toBeVisible();
    // Up from the quality lands on the first row; Left and Right move along it.
    for (let i = 0; i < 8 && !(await active(page))!.startsWith("render-make-"); i++) await page.keyboard.press("ArrowUp");
    expect(await active(page)).toMatch(/^render-make-/);
    for (let i = 0; i < 3 && (await active(page)) !== "render-make-turntable"; i++) await page.keyboard.press("ArrowRight");
    expect(await ringed(page)).toBe(true);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("render-make-turntable")).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("render-choose")).toBeFocused();
    await expect(page.getByRole("radio", { name: "Links" })).toBeVisible();

    const slider = page.getByRole("slider", { name: "Dauer" });
    await slider.focus();
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("film-seconds")).toHaveValue("4");
    expect(await ringed(page)).toBe(true);
    await page.keyboard.press("ArrowLeft");
    await page.getByTestId("film-direction-left").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("radio", { name: "Rechts" })).toHaveAttribute("aria-checked", "true");

    await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.commands.run("film.start", { quality: "draft", size: "hd" }));
    await expect.poll(async () => (await film(page))?.done ?? 0, { timeout: 90_000 }).toBeGreaterThanOrEqual(2);
    await page.getByTestId("film-pause").focus();
    await page.keyboard.press("Enter");
    // The button is exchanged; the focus goes to the one that took its place.
    await expect.poll(() => active(page)).toBe("film-resume");
    expect(await ringed(page)).toBe(true);
    await page.keyboard.press("Enter");
    await expect.poll(() => active(page)).toBe("film-pause");
    await page.keyboard.press("Enter");
    await expect.poll(() => active(page)).toBe("film-resume");

    await expect(page.getByRole("button", { name: "Fertigen Teil abspielen" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Film löschen" })).toBeVisible();
    await page.getByRole("slider", { name: "Stelle im Film" }).focus();
    await page.keyboard.press("End");
    await expect(page.getByTestId("film-picture")).not.toHaveAttribute("data-at", "0");
    expect(await ringed(page)).toBe(true);

    const tile = page.locator("[data-testid^=render-tile-film-]").first();
    await expect(tile).toHaveAccessibleName(/^Drehteller\s\d+\s%, angehalten$/);
    await tile.focus();
    // Left goes to the model, Right comes back.
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowRight");
    await expect(tile).toBeFocused();
    expect(await ringed(page)).toBe(true);
    await page.keyboard.press("Delete");
    await expect(page.getByRole("button", { name: "Behalten" })).toBeFocused();
    await page.keyboard.press("Enter");
    expect((await films(page)).films).toHaveLength(1);
    await expect(tile).toBeFocused();
    await page.keyboard.press("Delete");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await films(page)).films.length).toBe(0);
    await expect.poll(() => active(page)).toMatch(/^render-tile-/);
  });

  test("closed in the middle: the film says so, waits, and duration and direction are still chosen", async () => {
    const dir = mkdtempSync(join(tmpdir(), "halfcube-e2e-film-ui-"));
    const first = await launchElectron({ language: "de", userDataFolder: join(dir, "user") });
    let second: Awaited<ReturnType<typeof launchElectron>> | null = null;
    try {
      let page = await startMain(first, "de");
      await makeSketchWithRectangle(page, 40, 25);
      await extrudeWithDialog(page, "12.5");
      await workspace(page, "render");
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.commands.run("film.start", { kind: "turntable", quality: "draft", size: "hd", seconds: 6, direction: "right" }));
      await expect.poll(async () => (await film(page))?.done ?? 0, { timeout: 90_000 }).toBeGreaterThanOrEqual(2);
      await first.close();

      second = await launchElectron({ language: "de", userDataFolder: join(dir, "user") });
      page = await startMain(second, "de");
      await workspace(page, "render");
      await page.locator("[data-testid^=render-tile-film-]").first().click();
      await expect(page.getByTestId("film-reopened")).toBeVisible();
      await expect(page.getByTestId("film-resume")).toBeVisible();
      expect((await film(page)).phase).toBe("paused");
      await shot(page, "state-reopened");
      await page.getByTestId("render-choose").click();
      await page.getByTestId("render-make-turntable").click();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("film-seconds")).toHaveValue("6");
      await expect(page.getByTestId("film-direction-right")).toHaveAttribute("aria-checked", "true");
    } finally {
      await first.close().catch(() => undefined);
      await second?.close().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });
});
