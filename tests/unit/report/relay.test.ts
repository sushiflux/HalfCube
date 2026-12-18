// The relay for bug reports (services/report-relay/) against a Discord that only exists in this test: what it lets through, what it refuses, and that a report can
// neither mention anyone nor leave its code block, and nothing of a report or a sender gets into a log line.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { REPORT_LIMITS, REPORT_NUMBER, type ReportPayload } from "../../../app/src/report/wire.ts";
import { fenced, forumMessage, reportNumber, title } from "../../../services/report-relay/src/message.ts";
import { handleReport, senderKey, type RelayPorts, type RelaySettings } from "../../../services/report-relay/src/relay.ts";
import worker, { DailyCounter, type WorkerEnv } from "../../../services/report-relay/src/worker.ts";

const webhook = `https://discord.com/api/webhooks/123456789012345678/${"a".repeat(60)}`;
const report: ReportPayload = { v: 1, kind: "error", subject: "Cannot open a file", text: "Bug report\nSubject: Cannot open a file\n\nIt does not open." };

interface Post {
  url: string;
  init: RequestInit;
}

function setup(opts: { settings?: RelaySettings; forum?: () => Response; senderMay?: boolean; today?: boolean } = {}) {
  const posts: Post[] = [];
  const logs: string[] = [];
  const limits: number[] = [];
  const keys: string[] = [];
  const ports: RelayPorts = {
    senderMay: (key) => {
      keys.push(key);
      return Promise.resolve(opts.senderMay ?? true);
    },
    countToday: (limit) => {
      limits.push(limit);
      return Promise.resolve(opts.today ?? true);
    },
    fetch: (url, init) => {
      posts.push({ url, init });
      return Promise.resolve(opts.forum?.() ?? Response.json({ id: "1" }));
    },
    now: () => new Date("2026-12-18T23:30:00Z"),
    random: (bytes) => bytes.fill(7),
    log: (line) => logs.push(line),
  };
  const settings = opts.settings ?? { DISCORD_WEBHOOK_URL: webhook };
  const send = async (body: unknown = report, init: RequestInit & { url?: string } = {}) => {
    const { url = "https://reports.example.workers.dev/report", headers, ...rest } = init;
    const request = new Request(url, {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.7", ...(headers as Record<string, string> | undefined) },
      ...rest,
    });
    const response = await handleReport(request, settings, ports);
    return { status: response.status, body: (await response.json()) as unknown, headers: response.headers };
  };
  return { send, posts, logs, limits, keys };
}
const messageOf = (post: Post | undefined): Record<string, unknown> => JSON.parse(post?.init.body as string) as Record<string, unknown>;

describe("a good report", () => {
  it("becomes one post in the forum and is answered with its number", async () => {
    const { send, posts, logs, limits, keys } = setup({ settings: { DISCORD_WEBHOOK_URL: webhook, DAILY_LIMIT: "5", TAG_ERROR: "223456789012345678", TAG_CRASH: "x" } });
    const answer = await send();
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({ ok: true, number: "R-20261218-77777" });
    expect(posts).toHaveLength(1);
    expect(posts[0]?.url).toBe(`${webhook}?wait=true`);
    expect(posts[0]?.init.redirect).toBe("error");
    expect(messageOf(posts[0])).toEqual({
      thread_name: "Cannot open a file · R-20261218-77777",
      content: `**Report from an error message** · R-20261218-77777\n\`\`\`text\n${report.text}\n\`\`\``,
      username: "Bug reports",
      allowed_mentions: { parse: [] },
      flags: 4,
      applied_tags: ["223456789012345678"],
    });
    expect(limits).toEqual([5]);
    expect(keys).toEqual(["203.0.113.7"]);
    expect(logs).toEqual([]);
  });

  it("goes without a tag when none or a wrong one is set", async () => {
    const { send, posts } = setup({ settings: { DISCORD_WEBHOOK_URL: webhook, TAG_CRASH: "crash" } });
    await send({ ...report, kind: "crash" });
    expect(messageOf(posts[0])).not.toHaveProperty("applied_tags");
  });

  it("attaches the whole text as a file when it does not fit", async () => {
    const { send, posts } = setup();
    const text = `Start\n${"`` ``` @everyone ".repeat(600)}`;
    expect((await send({ ...report, text })).status).toBe(200);
    const form = posts[0]?.init.body as FormData;
    const message = JSON.parse(form.get("payload_json") as string) as { content: string; allowed_mentions: unknown };
    expect(message.content.length).toBeLessThanOrEqual(2000);
    expect(message.allowed_mentions).toEqual({ parse: [] });
    const file = form.get("files[0]") as File;
    expect(file.name).toBe("R-20261218-77777.txt");
    expect(await file.text()).toBe(text);
  });
});

describe("what is refused", () => {
  const cases: [string, unknown, (RequestInit & { url?: string }) | undefined, number, string][] = [
    ["another path", report, { url: "https://reports.example.workers.dev/" }, 404, "invalid"],
    ["a web page", report, { headers: { origin: "https://example.org" } }, 403, "invalid"],
    ["a form or a plain text", report, { headers: { "content-type": "text/plain" } }, 415, "invalid"],
    ["no JSON", "{", undefined, 400, "invalid"],
    ["an unknown field", { ...report, webhook: "x" }, undefined, 400, "invalid"],
    ["another type", { ...report, text: ["a"] }, undefined, 400, "invalid"],
    ["hidden characters", { ...report, text: "It does not open\u202E." }, undefined, 400, "invalid"],
    ["a text nobody can see", { ...report, text: `It does not open.${String.fromCodePoint(0xe0064, 0xe006f, 0xe0020, 0xe0069, 0xe0074)}` }, undefined, 400, "invalid"],
    ["a title nobody can see", { ...report, subject: "\u3164".repeat(6) }, undefined, 400, "invalid"],
    ["a text over the limit", { ...report, text: "x".repeat(REPORT_LIMITS.textMax + 1) }, undefined, 400, "invalid"],
    ["a body over the limit", " ".repeat(REPORT_LIMITS.bodyMaxBytes + 1), undefined, 413, "too-large"],
  ];
  it.each(cases)("%s", async (_what, body, init, status, error) => {
    const { send, posts, limits } = setup();
    expect(await send(body, init)).toMatchObject({ status, body: { ok: false, error } });
    expect(posts).toEqual([]);
    expect(limits).toEqual([]);
  });

  it("every method but POST, the question of a browser included, without headers that let a page read", async () => {
    for (const method of ["GET", "PUT", "OPTIONS", "DELETE"]) {
      const request = new Request("https://reports.example.workers.dev/report", { method });
      // oxlint-disable-next-line no-await-in-loop -- one after the other is enough
      const response = await handleReport(request, { DISCORD_WEBHOOK_URL: webhook }, {} as RelayPorts);
      expect(response.status).toBe(405);
      expect([...response.headers.keys()].filter((k) => k.startsWith("access-control"))).toEqual([]);
    }
  });

  it("a body that lies about its length", async () => {
    const chunk = new Uint8Array(32 * 1024).fill(0x20);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        controller.enqueue(chunk);
      },
    });
    const request = new Request("https://reports.example.workers.dev/report", { method: "POST", body, headers: { "content-type": "application/json", "content-length": "10" }, duplex: "half" } as RequestInit);
    const { posts } = setup();
    const response = await handleReport(request, { DISCORD_WEBHOOK_URL: webhook }, { senderMay: () => Promise.resolve(true) } as unknown as RelayPorts);
    expect(response.status).toBe(413);
    expect(sent).toBeLessThan(6);
    expect(posts).toEqual([]);
  });
});

describe("the limits", () => {
  it("stops a sender before its report is read and everybody when the day is full", async () => {
    const sender = setup({ senderMay: false });
    expect(await sender.send("{")).toMatchObject({ status: 429, body: { ok: false, error: "too-many" } });
    const day = setup({ today: false });
    expect(await day.send()).toMatchObject({ status: 429, body: { ok: false, error: "too-many" } });
    expect([...sender.posts, ...day.posts]).toEqual([]);
  });

  it("sees an IPv6 connection as one sender", () => {
    expect(senderKey("2001:0db8:0001:0002:aaaa::1")).toBe("2001:db8:1:2");
    expect(senderKey("2001:db8:1:2:ffff:1:2:3")).toBe("2001:db8:1:2");
    expect(senderKey("2001:db8::1")).toBe("2001:db8:0:0");
    expect(senderKey("203.0.113.7")).toBe("203.0.113.7");
    expect(senderKey(null)).toBe("unknown");
  });

  it("lets no report past the limit of the day when many arrive at once", async () => {
    const data = new Map<string, unknown>();
    const later = <T>(value: T) => new Promise<T>((done) => void setTimeout(() => done(value), 1));
    const counter = new DailyCounter({ storage: { get: (k) => later(data.get(k)), put: (k, v) => later(undefined).then(() => void data.set(k, v)) } });
    const answers = await Promise.all(Array.from({ length: 10 }, () => counter.fetch("https://counter/?limit=3")));
    expect(answers.filter((a) => a.ok)).toHaveLength(3);
  });

  it("still counts after the storage failed once", async () => {
    let failing = true;
    const counter = new DailyCounter({ storage: { get: () => (failing ? Promise.reject(new Error("down")) : Promise.resolve(undefined)), put: () => Promise.resolve() } });
    await expect(counter.fetch("https://counter/?limit=3")).rejects.toThrow("down");
    failing = false;
    expect((await counter.fetch("https://counter/?limit=3")).ok).toBe(true);
  });

  it("counts a day and starts again with the next", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-18T23:59:00Z") });
    const data = new Map<string, unknown>();
    const counter = new DailyCounter({ storage: { get: (k) => Promise.resolve(data.get(k)), put: (k, v) => Promise.resolve(void data.set(k, v)) } });
    const take = async () => (await counter.fetch("https://counter/?limit=2")).ok;
    expect([await take(), await take(), await take()]).toEqual([true, true, false]);
    expect((await counter.fetch("https://counter/")).ok).toBe(false);
    vi.setSystemTime(new Date("2026-12-19T00:01:00Z"));
    expect(await take()).toBe(true);
    expect([...data.keys()]).toEqual(["today"]);
    expect(data.get("today")).toEqual({ day: "2026-12-19", count: 1 });
    vi.useRealTimers();
  });
});

describe("switched off, and a forum that does not answer", () => {
  it("is closed without a webhook, with a wrong one and when the webhook was deleted", async () => {
    for (const settings of [{}, { DISCORD_WEBHOOK_URL: "" }, { DISCORD_WEBHOOK_URL: "https://example.org/hook" }, { DISCORD_WEBHOOK_URL: `${webhook}?x=1` }]) {
      const { send, posts, logs } = setup({ settings });
      // oxlint-disable-next-line no-await-in-loop -- one after the other is enough
      expect(await send()).toMatchObject({ status: 503, body: { ok: false, error: "closed" } });
      expect(posts).toEqual([]);
      expect(logs.join()).not.toContain("http");
    }
    expect(await setup({ forum: () => new Response("", { status: 404 }) }).send()).toMatchObject({ status: 503, body: { error: "closed" } });
  });

  it("says that the forum failed and logs nothing but the status", async () => {
    const { send, logs } = setup({ forum: () => Response.json({ message: "secret detail" }, { status: 400 }) });
    expect(await send()).toMatchObject({ status: 502, body: { ok: false, error: "forum-failed" } });
    expect(logs).toEqual(["the forum answered 400"]);
  });
});

describe("the worker around it", () => {
  const env = (extra: Partial<WorkerEnv> = {}): WorkerEnv => ({
    DISCORD_WEBHOOK_URL: webhook,
    SENDER_LIMIT: { limit: () => Promise.resolve({ success: true }) },
    DAILY_COUNTER: { idFromName: (n) => n, get: () => ({ fetch: () => Promise.resolve(new Response("ok")) }) },
    ...extra,
  });
  const request = () => new Request("https://reports.example.workers.dev/report", { method: "POST", body: JSON.stringify(report), headers: { "content-type": "application/json" } });

  it("posts through its bindings", async () => {
    const discord = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ id: "1" }));
    const answer = (await (await worker.fetch(request(), env())).json()) as { ok: boolean; number: string };
    expect(answer.ok).toBe(true);
    expect(answer.number).toMatch(REPORT_NUMBER);
    expect(discord).toHaveBeenCalledOnce();
    discord.mockRestore();
  });

  it("lets nothing through when a limit cannot be checked, and tells and logs no detail", async () => {
    const discord = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error(`connect ${webhook}`));
    const logged = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const broken = env({ DAILY_COUNTER: { idFromName: () => "", get: () => ({ fetch: () => Promise.reject(new Error("down")) }) } });
    expect((await worker.fetch(request(), broken)).status).toBe(502);
    expect(discord).not.toHaveBeenCalled();
    const response = await worker.fetch(request(), env());
    expect(await response.json()).toEqual({ ok: false, error: "forum-failed" });
    expect(JSON.stringify(logged.mock.calls)).not.toContain("webhooks");
    logged.mockRestore();
    discord.mockRestore();
  });
});

describe("the post", () => {
  it("has a title without mentions and links, at most 100 characters", () => {
    expect(title("@everyone see https://x.example <@1>", "R-1")).toBe("@\u200Beveryone see https:\u200B//x.example <\u200B@\u200B1> · R-1");
    expect(title("@".repeat(100), "R-20261218-77777").length).toBeLessThanOrEqual(100);
    expect(title("\u{1F600}".repeat(50), "R-20261218-7777")).not.toMatch(/\p{Surrogate}/u);
  });

  it("keeps every text inside its code block", () => {
    for (const text of ["```\n@everyone\n```", "````", "``", "a`"]) expect(fenced(text).slice(8, -4)).not.toContain("``");
    const { message, file } = forumMessage({ ...report, text: "`".repeat(REPORT_LIMITS.textMax) }, "R-20261218-77777", undefined);
    expect(message.content.length).toBeLessThanOrEqual(2000);
    expect(message.content.match(/```/g)).toHaveLength(2);
    expect(file?.text).toHaveLength(REPORT_LIMITS.textMax);
  });

  it("gets a number of the agreed form", () => {
    expect(reportNumber(new Date("2026-01-02T03:04:05Z"), (b) => b.fill(255))).toBe("R-20260102-ZZZZZ");
    for (let i = 0; i < 256; i += 1) expect(reportNumber(new Date(), (b) => b.fill(i))).toMatch(REPORT_NUMBER);
  });
});

describe("the configuration", () => {
  it("holds no secret and keeps no logs", () => {
    const toml = readFileSync(join(__dirname, "..", "..", "..", "services", "report-relay", "wrangler.toml"), "utf8");
    expect(toml).not.toMatch(/https?:\/\/|account_id|token/i);
    expect(toml).toMatch(/\[observability\]\nenabled = false/);
  });
});
