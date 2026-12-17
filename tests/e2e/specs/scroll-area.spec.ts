// The scroll area of the product (ui/ScrollArea.tsx) in the real program, in the browser tree of a window so low that the tree scrolls:
//   - many changes of the document without a pause between them (as while a large file is opened) never end in React's "Maximum update depth exceeded":
//     the area draws what it measured within the commit that changed its content and leaves nothing pending;
//   - the thumb follows the content: shorter when rows come, gone when everything fits.
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { openScene } from "../support/inspect.ts";
import { fiveBodies } from "../support/materials.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";

interface Hooks {
  __halfcube: { model: { document: { commit(next: (doc: HalfCubeDocument) => HalfCubeDocument): void } } };
}

async function openLow(app: AppUnderTest): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), fiveBodies(), 5, { lang: "en", scale: 1, size: { width: 1280, height: 620 } });
  return page;
}

/** Height and place of the thumb beside the tree, with what they follow from; thumb null: nothing to scroll. */
const thumbOf = (page: Page) =>
  page.evaluate(() => {
    const view = document.querySelector('[role="tree"]')!.parentElement!;
    const thumb = view.parentElement!.querySelector<HTMLElement>(":scope > [data-scroll-thumb]");
    return { scroll: view.scrollHeight, client: view.clientHeight, top: view.scrollTop, thumb: thumb ? { height: parseFloat(thumb.style.height), top: parseFloat(thumb.style.top) } : null };
  });

test("a hundred changes of the document without a pause leave no update behind in the tree's scroll area", async ({ app }) => {
  const page = await openLow(app);
  const before = await thumbOf(page);
  expect(before.scroll, "the tree scrolls, so its thumb is shown").toBeGreaterThan(before.client);
  expect(before.thumb).not.toBeNull();
  const thrown = await page.evaluate(async () => {
    const { document: store } = (window as unknown as Hooks).__halfcube.model;
    try {
      for (let n = 0; n < 100; n++) {
        // Another name of the first body, and every other time a row more or less: the content of the tree changes and so does its height.
        store.commit((doc) => ({
          ...doc,
          components: doc.components.map((c) => ({ ...c, bodies: c.bodies.map((b, i) => (i === 0 ? { ...b, name: `Body ${n}` } : b)) })),
          views: n % 2 === 0 ? [] : (doc.views ?? []),
        }));
        // React draws the change in a microtask; the task never ends in between, so nothing that waits for a later task is done.
        for (let i = 0; i < 4; i++) await Promise.resolve();
      }
      return null;
    } catch (error) {
      return String(error);
    }
  });
  expect(thrown).toBeNull();
  await expect(page.getByRole("tree")).toContainText("Body 99");
  expect(app.errors).toEqual([]);
});

test("the thumb follows the content and the window: its height is the visible share, and it goes when everything fits", async ({ app }) => {
  const page = await openLow(app);
  const check = async () => {
    const m = await thumbOf(page);
    expect(m.thumb).not.toBeNull();
    const height = Math.max(28, (m.client * m.client) / m.scroll);
    expect(m.thumb!.height).toBeCloseTo(height, 0);
    expect(m.thumb!.top).toBeCloseTo((m.top / (m.scroll - m.client)) * (m.client - height), 0);
    return m;
  };
  const start = await check();
  // The chevron of the origin shows or hides the rows of its planes and axes: the content gets another height, twice.
  const chevron = page.getByTestId("tree-row-origin").getByRole("button").first();
  await chevron.click();
  await expect.poll(async () => (await thumbOf(page)).scroll).not.toBe(start.scroll);
  const other = await check();
  expect(Math.sign(other.thumb!.height - start.thumb!.height)).toBe(Math.sign(start.scroll - other.scroll));
  await chevron.click();
  await expect.poll(async () => (await thumbOf(page)).scroll).toBe(start.scroll);
  await check();
  // A higher window: everything fits, no thumb.
  await page.setViewportSize({ width: 1280, height: 1000 });
  await expect.poll(async () => { const m = await thumbOf(page); return m.scroll <= m.client && m.thumb === null; }).toBe(true);
  expect(app.errors).toEqual([]);
});

test("a height of the caller in viewportClassName wins over the default h-full of the viewport", async ({ app }) => {
  const page = await openLow(app);
  const heights = () =>
    page.evaluate(() => {
      const view = document.querySelector('[role="tree"]')!.parentElement!;
      return { own: view.getBoundingClientRect().height, area: view.parentElement!.getBoundingClientRect().height };
    });
  const before = await heights();
  expect(before.own, "by default the viewport fills the area").toBeCloseTo(before.area, 0);
  // h-[68px] is a class the program uses elsewhere, so it is in the style sheet; added to the viewport it has to win over the default.
  await page.evaluate(() => document.querySelector('[role="tree"]')!.parentElement!.classList.add("h-[68px]"));
  await expect.poll(async () => (await heights()).own).toBeCloseTo(68, 0);
  const after = await heights();
  expect(after.area, "the area itself keeps its height").toBeCloseTo(before.area, 0);
  expect(app.errors).toEqual([]);
});
