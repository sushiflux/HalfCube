// Opens the served demo and reads its document. Every request that leaves the page's own address, every error on the console and every violation of the
// content security policy fails the test.
import { test as base, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { ExampleId } from "../../../app/src/demo/files.ts";

export { expect };

export const test = base.extend<{ demo: Page }>({
  demo: async ({ page }, provide) => {
    const own = process.env.HALFCUBE_DEMO_URL!;
    const problems: string[] = [];
    page.on("request", (r) => {
      if (!r.url().startsWith(own) && !/^(?:blob|data):/.test(r.url())) problems.push(`request to ${r.url()}`);
    });
    page.on("response", (r) => {
      if (r.status() >= 400) problems.push(`${r.status()} for ${r.url()}`);
    });
    page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error") problems.push(`console: ${m.text()}`);
    });
    // The introduction and the hints open over the window at the first start; a test that wants them clears this.
    await page.addInitScript(() => {
      if (sessionStorage.getItem("halfcube.demo.help.seen") === null) sessionStorage.setItem("halfcube.demo.help.seen", "intro,main,sketch,render");
    });
    await provide(page);
    expect(problems).toEqual([]);
    expect(await page.context().cookies()).toEqual([]);
  },
});

/** Opens the demo in a language, past the welcome screen, and waits for the engine. */
export async function open(page: Page, lang: "de" | "en" = "en"): Promise<void> {
  await page.goto(`${process.env.HALFCUBE_DEMO_URL}?screen=main&lang=${lang}`);
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled();
}

export async function openExample(page: Page, id: ExampleId): Promise<void> {
  await page.getByTestId("demo-bar-examples").click();
  await page.getByTestId(`demo-example-${id}`).click();
  await expect(page.getByTestId("demo-examples")).toHaveCount(0);
  await expect.poll(async () => (await facts(page)).documentId).toBe(`example-${id}`);
}

export interface Facts {
  documentId: string;
  parameters: { id: string; name: string }[];
  steps: { id: string; type: string; name: string }[];
  problems: string[];
  volumes: number[];
}

/** What the model holds now: the steps of the document and the bodies of the engine's last answer. */
export const facts = (page: Page): Promise<Facts> =>
  page.evaluate(() => {
    const { model } = (window as unknown as { __halfcube: { model: never } }).__halfcube as {
      model: {
        getModelView(): { bodies: { volume: number; preview: boolean }[]; steps: { featureId: string; state: string }[] };
        document: { getSnapshot(): Pick<Facts, "documentId" | "parameters"> & { timeline: Facts["steps"] } };
      };
    };
    const view = model.getModelView();
    const doc = model.document.getSnapshot();
    return {
      documentId: doc.documentId,
      parameters: doc.parameters.map((p) => ({ id: p.id, name: p.name })),
      steps: doc.timeline.map((f) => ({ id: f.id, type: f.type, name: f.name })),
      problems: view.steps.filter((s) => s.state === "error").map((s) => s.featureId),
      volumes: view.bodies.filter((b) => !b.preview).map((b) => b.volume),
    };
  });

export async function run(page: Page, id: string, params: unknown): Promise<unknown> {
  const outcome = await page.evaluate(
    ([command, data]) =>
      (window as unknown as { __halfcube: { model: { commands: { run(id: string, params: unknown): Promise<{ ok: boolean }> } } } }).__halfcube.model.commands.run(command, data),
    [id, params] as const,
  );
  expect(outcome).toMatchObject({ ok: true });
  return outcome;
}

/** "Save as" from the file menu: the name and the bytes of the download. */
export async function saveAs(page: Page): Promise<{ name: string; bytes: Buffer }> {
  await page.getByTestId("file-menu-button").click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("file-menu-saveAs").click()]);
  return { name: download.suggestedFilename(), bytes: readFileSync(await download.path()) };
}
