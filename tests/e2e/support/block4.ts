// Shared building blocks of the specs (the body functions "Create": pattern, mirror, coil, thread, hole and the others): the main window
// in a language, made-up documents built through the program's own commands, the 3D view's camera and picks, and what the view holds of a
// pattern preview (read from the viewport object the dev channel hands to the tests). Everything runs in the suite's Electron program.
import type { Locator, Page } from "@playwright/test";
import { expect, type AppUnderTest } from "./fixtures.ts";
import { cameraSettled, clickAt, clientNow } from "./faces.ts";
import type { Lang } from "./paths.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";

export type V3 = [number, number, number];
export type Q = { value: number; unit: "mm" | "deg" };
export const mm = (value: number): Q => ({ value, unit: "mm" });

/** Opens the main window past the welcome screen in `lang` and waits until the engine and the 3D view are ready. */
export async function openMain(app: AppUnderTest, lang: Lang, search = ""): Promise<Page> {
  const { page } = app;
  // These specs aim at the free (perspective) view with the camera framing of lookAt, so they ask for that start projection (the program starts orthographic).
  await app.open(`?screen=main&lang=${lang}${search}`, { "settings.startProjection": "perspective" });
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
  return page;
}

interface CommandResult {
  ok: boolean;
  result?: Record<string, unknown>;
  error?: { code?: string; message?: string; [key: string]: unknown };
}

/** Runs a command of the program's command interface (the same functions the dialogs call). */
export function run(page: Page, id: string, params: unknown): Promise<CommandResult> {
  return page.evaluate(([i, p]) => (window as unknown as { __halfcube: { model: { commands: { run(id: string, p: unknown): Promise<CommandResult> } } } }).__halfcube.model.commands.run(i, p), [id, params] as const);
}

/** Runs a command that has to succeed; returns its result. */
export async function must(page: Page, id: string, params: unknown): Promise<Record<string, unknown>> {
  const r = await run(page, id, params);
  expect(r.ok, `${id} ${JSON.stringify(params)} -> ${JSON.stringify(r)}`).toBe(true);
  return r.result ?? {};
}

/** A box standing on the XY plane, its centre at (x, y); the id of its body and step. */
export async function box(page: Page, size: { w?: number; d?: number; h?: number; x?: number; y?: number } = {}, extra: Record<string, unknown> = {}): Promise<{ body: string; feature: string }> {
  const r = await must(page, "box.create", { plane: "xy", width: mm(size.w ?? 10), depth: mm(size.d ?? 10), height: mm(size.h ?? 10), centerX: size.x ?? 0, centerY: size.y ?? 0, ...extra });
  return { body: r.body as string, feature: r.feature as string };
}

export const snapshot = (page: Page) =>
  page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): unknown } } } }).__halfcube.model.document.getSnapshot()) as Promise<{
    timeline: Record<string, unknown>[];
    components: { id: string; name: string; bodies: { id: string; name: string; visible: boolean; transparency?: number; createdBy: string }[] }[];
    settings: Record<string, unknown>;
  }>;

/** The step with this id of the document. */
export async function step(page: Page, id: string): Promise<Record<string, unknown> | undefined> {
  return (await snapshot(page)).timeline.find((f) => f.id === id);
}

/** Every body of the document (committed). */
export async function documentBodies(page: Page) {
  return (await snapshot(page)).components.flatMap((c) => c.bodies);
}

/** The bodies of the shown model (committed and preview) with their persistent face names. */
export const shown = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { id: string; preview: boolean; volume: number; bbox: { min: Record<string, number>; max: Record<string, number> }; faces: { name: string }[] }[] } } } }).__halfcube.model
      .getModelView()
      .bodies.map((b) => ({ id: b.id, preview: b.preview, volume: b.volume, bbox: b.bbox, faces: b.faces.map((f) => f.name) })),
  );

/**
 * Puts the camera on `target` from the direction of the start view, `distance` mm away; waits until it stood still. The visible height of the orthographic
 * view goes with the distance, in the program's own proportion (the distance alone changes nothing on the screen there).
 */
export async function lookAt(page: Page, target: V3, distance = 110): Promise<void> {
  await page.evaluate(
    ([t, d]) => {
      const vp = (window as unknown as { __halfcube: { viewport: { getCameraPose(): { target: V3; eye: V3; orthoHeight: number }; setCameraPose(p: unknown, animate: boolean): void } } }).__halfcube.viewport;
      const pose = vp.getCameraPose();
      const dir = [0.36, -0.72, 0.6] as const;
      const eye = [t[0] + dir[0] * d, t[1] + dir[1] * d, t[2] + dir[2] * d];
      const orthoHeight = (pose.orthoHeight * Math.hypot(...dir) * d) / Math.hypot(...pose.eye.map((v, i) => v - pose.target[i]!));
      vp.setCameraPose({ ...pose, target: t, eye, orthoHeight }, false);
    },
    [target, distance] as const,
  );
  await cameraSettled(page);
}

/** The shown view's pick at a page point (what a click would hit). */
export const pickAt = (page: Page, p: { x: number; y: number }) =>
  page.evaluate(({ x, y }) => (window as unknown as { __halfcube: { viewport: { pick(x: number, y: number): { ref: Record<string, unknown> } | null } } }).__halfcube.viewport.pick(x, y)?.ref ?? null, p);

/** A click with the real mouse on a world point; the pick under it must be `kind` (a wrong precondition fails here, not in the product). */
export async function clickWorld(page: Page, p: V3, kind?: string): Promise<{ x: number; y: number }> {
  const at = await clientNow(page, p);
  if (kind) await expect.poll(async () => (await pickAt(page, at))?.kind, { message: `the pick at ${JSON.stringify(p)}` }).toBe(kind);
  await clickAt(page, at);
  return at;
}

/** Moves the pointer onto a world point (no click). */
export async function hoverWorld(page: Page, p: V3): Promise<{ x: number; y: number }> {
  const at = await clientNow(page, p);
  await page.mouse.move(at.x, at.y, { steps: 4 });
  return at;
}

/** What the 3D view holds that the tests of the pattern preview ask for (read from the viewport object of the dev channel). */
export interface PreviewState {
  /** The preview bodies and whether their faces are drawn (false: only the dotted outline). */
  bodies: { id: string; faces: boolean }[];
  /** Ids of the bodies drawn as outline. */
  outline: string[];
  pickable: boolean;
  /** Number of surfaces drawn for the hover and the selection. */
  highlights: number;
}
export const previewState = (page: Page): Promise<PreviewState> =>
  page.evaluate(() => {
    const group = (window as unknown as { __halfcube: { viewport: { paneViewport(slot: number): unknown } } }).__halfcube.viewport;
    const vp = group.paneViewport(0) as {
      previewBodies: { data: { id: string }; mesh: { visible: boolean } }[];
      outlineIds: Set<string>;
      previewPickable: boolean;
      highlightGroup: { children: unknown[] };
    };
    return {
      bodies: vp.previewBodies.map((b) => ({ id: b.data.id, faces: b.mesh.visible })),
      outline: [...vp.outlineIds],
      pickable: vp.previewPickable,
      highlights: vp.highlightGroup.children.length,
    };
  });

/** The viewport finished drawing what changed (frames done). */
export const idle = (page: Page): Promise<void> => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { whenIdle(): Promise<void> } } }).__halfcube.viewport.whenIdle());

/** Opens an entry of the toolbar's group menu (the group's name button, then the entry). */
export async function openFromMenu(page: Page, group: string, tool: string): Promise<void> {
  await page.getByTestId(`toolgroup-${group}-menu`).click();
  await page.getByTestId(`toolmenu-${tool}`).click();
}

/** The document settled: no preview is pending (the dialog's OK and the shown model agree). */
export async function settled(page: Page): Promise<void> {
  await idle(page);
}

/** The box of an element, rounded to 0.01 px: the "nothing moves" snapshots compare these. */
export async function boxes(targets: Record<string, Locator>): Promise<Record<string, { x: number; y: number; width: number; height: number } | null>> {
  const out: Record<string, { x: number; y: number; width: number; height: number } | null> = {};
  for (const [name, locator] of Object.entries(targets)) {
    const b = (await locator.count()) > 0 ? await locator.first().boundingBox() : null;
    out[name] = b ? { x: Math.round(b.x * 100) / 100, y: Math.round(b.y * 100) / 100, width: Math.round(b.width * 100) / 100, height: Math.round(b.height * 100) / 100 } : null;
  }
  return out;
}

/**
 * Frames the world points `from` and `to` (the ends of what the test clicks) in the part of the 3D view that no dialog covers: right of the
 * dialog (its right edge is at 666 CSS px), left of the navigator and above the bottom bar. The camera looks from the direction of the start view.
 */
export async function frameRow(page: Page, from: V3, to: V3): Promise<void> {
  const mid: V3 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2];
  let distance = 120;
  let target = mid;
  const windowWidth = await page.evaluate(() => document.documentElement.clientWidth);
  for (let i = 0; i < 6; i++) {
    await lookAt(page, target, distance);
    const a = await clientNow(page, from);
    const b = await clientNow(page, to);
    const left = Math.min(a.x, b.x);
    const right = Math.max(a.x, b.x);
    const free = { left: 720, right: Math.min(1380, windowWidth - 60) };
    if (right - left > free.right - free.left - 30) {
      distance *= (right - left) / (free.right - free.left - 60);
      continue;
    }
    const pxPerMm = (b.x - a.x) / (to[0] - from[0] || 1);
    const want = (free.left + free.right) / 2 - (left + right) / 2;
    if (Math.abs(want) < 12 || !Number.isFinite(pxPerMm) || Math.abs(pxPerMm) < 0.01) return;
    target = [target[0] - want / pxPerMm, target[1], target[2]];
  }
}

const SESSION_KEY = "halfcube.session.document.2";

/**
 * Reloads the main window with the document as it is now after `change` rewrote it: how a step comes to point at something that no longer exists
 * (a stored face, edge or sketch curve name changed on purpose), the way the program's own session restore brings a document back.
 */
export async function reloadChanged(app: AppUnderTest, lang: Lang, change: (doc: { timeline: Record<string, unknown>[] }) => void): Promise<Page> {
  const { page } = app;
  const doc = JSON.parse(JSON.stringify(await snapshot(page))) as { timeline: Record<string, unknown>[] };
  change(doc);
  await page.evaluate(([key, text]) => sessionStorage.setItem(key!, text!), [SESSION_KEY, serializeDocument(doc as never)]);
  await page.goto(app.url(`/index.html?screen=main&lang=${lang}`));
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
  return page;
}

/** Waits until the shown model holds the (committed) body: the faces and edges of its steps are known to the command interface. */
export async function bodyShown(page: Page, body: string): Promise<void> {
  await expect.poll(async () => (await shown(page)).some((b) => b.id === body && !b.preview), { message: `body ${body} is in the shown model` }).toBe(true);
}

/**
 * The box of every element with a test id inside `panel`, by test id, rounded to 0.01 px, without the ones whose id matches `leave` (a field whose own
 * words change when its state does, the failure notice that stands beside the window) and without the button "Report a bug", which is a part of that
 * failure notice and comes and goes with it: what the "nothing moves" checks compare.
 */
export async function dialogLayout(page: Page, panel: string, leave: RegExp): Promise<Record<string, { x: number; y: number; width: number; height: number }>> {
  const all = await page.getByTestId(panel).evaluate((root) => {
    const out: Record<string, { x: number; y: number; width: number; height: number }> = {};
    for (const el of root.querySelectorAll("[data-testid]")) {
      const id = el.getAttribute("data-testid")!;
      const r = el.getBoundingClientRect();
      out[id] = { x: Math.round(r.x * 100) / 100, y: Math.round(r.y * 100) / 100, width: Math.round(r.width * 100) / 100, height: Math.round(r.height * 100) / 100 };
    }
    return out;
  });
  return Object.fromEntries(Object.entries(all).filter(([id]) => !id.endsWith("-failure") && id !== "report-button" && !leave.test(id)));
}

/** How often `needle` stands in `text`. */
export function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

export interface TipRect {
  /** The box of the tooltip as drawn and of the element it belongs to. */
  tip: { x: number; y: number; width: number; height: number };
  host: { x: number; y: number; width: number; height: number };
  text: string;
  window: { width: number; height: number };
}

/**
 * Moves the pointer onto `target` and reads where its tooltip is drawn once it is fully shown: the tooltip is a pseudo-element of the nearest `hc-tip`
 * around the target, so its box comes from the computed style (fixed position plus its translation) instead of from the DOM.
 */
export async function tipOf(target: Locator): Promise<TipRect> {
  const host = target.locator("xpath=ancestor-or-self::*[contains(concat(' ', normalize-space(@class), ' '), ' hc-tip ')][1]");
  await target.hover();
  await expect.poll(() => host.evaluate((el) => getComputedStyle(el, "::after").opacity), { message: "the tooltip is shown" }).toBe("1");
  return host.evaluate((el) => {
    const cs = getComputedStyle(el, "::after");
    const move = cs.transform === "none" ? new DOMMatrixReadOnly() : new DOMMatrixReadOnly(cs.transform);
    const px = (v: string) => Number.parseFloat(v) || 0;
    const width = px(cs.width) + px(cs.paddingLeft) + px(cs.paddingRight) + px(cs.borderLeftWidth) + px(cs.borderRightWidth);
    const height = px(cs.height) + px(cs.paddingTop) + px(cs.paddingBottom) + px(cs.borderTopWidth) + px(cs.borderBottomWidth);
    const h = el.getBoundingClientRect();
    return {
      tip: { x: px(cs.left) + move.e, y: px(cs.top) + move.f, width, height },
      host: { x: h.x, y: h.y, width: h.width, height: h.height },
      text: el.getAttribute("data-tip") ?? "",
      window: { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight },
    };
  });
}
