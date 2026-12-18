// "Report a bug" in the real program, sent from the main process to the relay's own code behind a small server on this computer; the Discord behind it exists only
// here. Nothing leaves the computer. Checked: what arrives is the text of the preview without names and paths, the number comes back, a page that does not answer
// costs nothing that was typed, and the crash page has its own window.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { hostname, userInfo } from "node:os";
import { test as base, expect, type Page } from "@playwright/test";
import { handleReport } from "../../../services/report-relay/src/relay.ts";
import { launchElectron, type LaunchedElectron } from "../support/electron-app.ts";

interface Post {
  thread_name: string;
  content: string;
  allowed_mentions: { parse: string[] };
}
interface Relay {
  url: string;
  posts: Post[];
  /** What the program sent, as it arrived. */
  requests: { headers: Record<string, string | string[] | undefined>; body: string }[];
  /** False: the forum is gone (the owner deleted the webhook). */
  open: boolean;
  server: Server;
}

async function startRelay(): Promise<Relay> {
  const relay: Relay = { url: "", posts: [], requests: [], open: true, server: createServer() };
  relay.server.on("request", (request, response) => {
    const parts: Buffer[] = [];
    request.on("data", (part: Buffer) => parts.push(part));
    request.on("end", () => {
      const body = Buffer.concat(parts).toString("utf8");
      relay.requests.push({ headers: request.headers, body });
      const headers = new Headers();
      for (const [name, value] of Object.entries(request.headers)) if (typeof value === "string") headers.set(name, value);
      void handleReport(
        new Request(new URL(request.url ?? "/", relay.url), { method: request.method ?? "GET", headers, ...(body === "" ? {} : { body }) }),
        { DISCORD_WEBHOOK_URL: `https://discord.com/api/webhooks/123456789012345678/${"a".repeat(60)}` },
        {
          senderMay: () => Promise.resolve(true),
          countToday: () => Promise.resolve(true),
          fetch: (_url, init) => {
            if (!relay.open) return Promise.resolve(new Response("", { status: 404 }));
            const message = init.body instanceof FormData ? init.body.get("payload_json") : init.body;
            relay.posts.push(JSON.parse(typeof message === "string" ? message : "{}") as Post);
            return Promise.resolve(Response.json({ id: "1" }));
          },
          now: () => new Date(),
          random: (bytes) => crypto.getRandomValues(bytes),
          log: () => undefined,
        },
      ).then(async (answer) => {
        response.writeHead(answer.status, { "content-type": "application/json" });
        response.end(await answer.text());
      });
    });
  });
  await new Promise<void>((done) => {
    relay.server.listen(0, "127.0.0.1", done);
  });
  relay.url = `http://127.0.0.1:${(relay.server.address() as AddressInfo).port}/report`;
  return relay;
}

const test = base.extend<{ relay: Relay; program: LaunchedElectron }>({
  // Playwright reads the fixture dependencies from the destructuring pattern; this fixture has none.
  // oxlint-disable-next-line no-empty-pattern
  relay: async ({}, provide) => {
    const relay = await startRelay();
    await provide(relay);
    await new Promise((done) => relay.server.close(done));
  },
  program: async ({ relay }, provide) => {
    const program = await launchElectron({ language: "en", colorMode: "light", env: { HALFCUBE_REPORT_URL: relay.url } });
    await provide(program);
    await program.close();
  },
});

async function open(page: Page, search: string): Promise<void> {
  await expect(page.getByRole("dialog", { name: "Sketch first, then build." })).toBeVisible({ timeout: 60_000 });
  await page.goto(new URL(search, page.url()).href);
}

async function fill(page: Page): Promise<void> {
  await page.getByTestId("report-subject").fill("The fillet fails");
  await page.getByTestId("report-what").fill("I rounded an edge and @everyone saw ``` nothing.");
}

test("a report from About arrives as previewed, without names, and its number is shown", async ({ program, relay }) => {
  const { page } = program;
  await open(page, "?screen=main&lang=en&about=info");
  await page.getByTestId("about-report").click();
  const dialog = page.getByRole("dialog", { name: "Report a bug" });
  await expect(dialog).toBeVisible();

  // Nothing goes out while a field is missing.
  await page.getByTestId("report-send").click();
  await expect(dialog).toContainText("Please fill in the marked fields first.");
  expect(relay.requests).toEqual([]);

  await fill(page);
  await page.getByTestId("report-with-memory").uncheck();
  await page.getByTestId("report-send").click();
  await expect(page.getByTestId("report-number")).toContainText(/R-\d{8}-[0-9A-Z]{5}/, { timeout: 30_000 });

  expect(relay.posts).toHaveLength(1);
  const { text } = JSON.parse(relay.requests[0]?.body ?? "{}") as { text: string };
  expect(text).toContain("The fillet fails");
  expect(text).toMatch(/Version and channel: .*dev/i);
  expect(text).not.toContain("Memory:");
  for (const name of [hostname(), userInfo().username].filter((n) => n.length > 2)) expect(text.toLowerCase()).not.toContain(name.toLowerCase());
  expect(relay.posts[0]?.allowed_mentions).toEqual({ parse: [] });
  // The request itself tells nothing more than the report: no cookie, no web origin, no description of the computer.
  const headers = relay.requests[0]?.headers ?? {};
  expect(headers.cookie).toBeUndefined();
  expect(headers.origin).toBeUndefined();
  expect(headers["user-agent"]).not.toMatch(/Windows|Chrome|Electron/);
  expect(program.errors).toEqual([]);
});

test("a closed service costs nothing that was typed", async ({ program, relay }) => {
  relay.open = false;
  const { page } = program;
  await open(page, "?screen=main&lang=en&about=info");
  await page.getByTestId("about-report").click();
  await fill(page);
  await page.getByTestId("report-send").click();
  await expect(page.getByTestId("report-failure")).toContainText("HC-REPORT-006", { timeout: 30_000 });
  await expect(page.getByTestId("report-subject")).toHaveValue("The fillet fails");

  relay.open = true;
  await page.getByTestId("report-send").click();
  await expect(page.getByTestId("report-number")).toBeVisible({ timeout: 30_000 });
  expect(relay.posts).toHaveLength(1);
});

test("the crash page sends its error in English, without the interface", async ({ program, relay }) => {
  const { page } = program;
  await open(page, "?demo=crash&calm=1&lang=de");
  await page.getByTestId("crash-report").click();
  await fill(page);
  await page.getByTestId("report-send").click();
  await expect(page.getByTestId("report-status")).toContainText(/R-\d{8}-[0-9A-Z]{5}/, { timeout: 30_000 });
  const sent = JSON.parse(relay.requests[0]?.body ?? "{}") as { kind: string; text: string };
  expect(sent.kind).toBe("crash");
  expect(sent.text).toContain("Error message");
  expect(sent.text).not.toMatch(/[A-Z]:\\|app:\/\//);
});
