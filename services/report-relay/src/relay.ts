// The relay between the program and the Discord forum. The address is public and so is the program's source, so a request proves nothing about who sent it: there
// is no key to check, only limits. Each request is checked in full here, whatever the program checked before. The address of the webhook is a secret of this service
// and is never part of an answer or a log line; neither is anything of a report or the address of the sender.
import { parsePayload, REPORT_LIMITS, type RelayAnswer, type RelayRefusal, type ReportKind } from "../../../app/src/report/wire.ts";
import { forumMessage, reportNumber } from "./message.ts";

export interface RelaySettings {
  /** Secret. Missing or empty: the relay is switched off. */
  DISCORD_WEBHOOK_URL?: string;
  /** How many reports a day are passed on at most, over all senders. */
  DAILY_LIMIT?: string;
  /** Ids of the forum's tags; each can be missing. */
  TAG_GENERAL?: string;
  TAG_ERROR?: string;
  TAG_CRASH?: string;
}

export interface RelayPorts {
  /** False when this sender has sent too much in the last minute. */
  senderMay: (key: string) => Promise<boolean>;
  /** Counts one report of today; false when the limit of the day is reached. */
  countToday: (limit: number) => Promise<boolean>;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  now: () => Date;
  random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array;
  /** Takes fixed words and status codes only. */
  log: (line: string) => void;
}

const DEFAULT_DAILY_LIMIT = 100;
const DISCORD_TIMEOUT_MS = 8_000;
const WEBHOOK = /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d{15,22}\/[\w-]{20,200}$/;

const STATUS: Record<RelayRefusal, number> = { invalid: 400, "too-large": 413, "too-many": 429, closed: 503, "forum-failed": 502 };

const answer = (body: RelayAnswer, status: number): Response =>
  Response.json(body, { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });

const refuse = (error: RelayRefusal, status = STATUS[error]): Response => answer({ ok: false, error }, status);

/** What a sender is recognised by for the limit: the address, of an IPv6 one only the network part a connection gets. */
export function senderKey(address: string | null): string {
  if (address === null || address === "") return "unknown";
  if (!address.includes(":")) return address;
  const [head = "", tail] = address.split("::");
  const groups = head === "" ? [] : head.split(":");
  const rest = tail === undefined || tail === "" ? [] : tail.split(":");
  const full = tail === undefined ? groups : [...groups, ...Array<string>(Math.max(0, 8 - groups.length - rest.length)).fill("0"), ...rest];
  return full.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "").toLowerCase()).join(":");
}

/** The body as text, or undefined as soon as it is longer than allowed; what the length header claims is not trusted. */
async function readBody(request: Request, max: number): Promise<string | undefined> {
  if (Number(request.headers.get("content-length") ?? 0) > max) return undefined;
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- one stream, read in order
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > max) {
      await reader.cancel();
      return undefined;
    }
    text += decoder.decode(value, { stream: true });
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function tagOf(kind: ReportKind, settings: RelaySettings): string | undefined {
  const tag = { general: settings.TAG_GENERAL, error: settings.TAG_ERROR, crash: settings.TAG_CRASH }[kind];
  return tag !== undefined && /^\d{15,22}$/.test(tag) ? tag : undefined;
}

export async function handleReport(request: Request, settings: RelaySettings, ports: RelayPorts): Promise<Response> {
  if (new URL(request.url).pathname !== "/report") return refuse("invalid", 404);
  if (request.method !== "POST") return refuse("invalid", 405);
  // The program is no web page. Without these two a page could post from its visitors' computers; answers never carry headers that let one read them.
  if (request.headers.has("origin")) return refuse("invalid", 403);
  if (!/^application\/json(?:;|$)/i.test(request.headers.get("content-type") ?? "")) return refuse("invalid", 415);

  const webhook = settings.DISCORD_WEBHOOK_URL ?? "";
  if (webhook === "") return refuse("closed");
  if (!WEBHOOK.test(webhook)) {
    ports.log("switched off: DISCORD_WEBHOOK_URL is not the address of a webhook");
    return refuse("closed");
  }
  if (!(await ports.senderMay(senderKey(request.headers.get("cf-connecting-ip"))))) return refuse("too-many");

  const body = await readBody(request, REPORT_LIMITS.bodyMaxBytes);
  if (body === undefined) return refuse("too-large");
  const report = parsePayload(parseJson(body));
  if (report === undefined) return refuse("invalid");

  const limit = Number(settings.DAILY_LIMIT ?? DEFAULT_DAILY_LIMIT);
  if (!(await ports.countToday(Number.isInteger(limit) && limit >= 0 ? limit : DEFAULT_DAILY_LIMIT))) {
    ports.log("limit of the day reached");
    return refuse("too-many");
  }

  const number = reportNumber(ports.now(), ports.random);
  const { message, file } = forumMessage(report, number, tagOf(report.kind, settings));
  const init: RequestInit = { method: "POST", redirect: "error", signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS) };
  if (file === undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(message);
  } else {
    const form = new FormData();
    form.set("payload_json", JSON.stringify(message));
    form.set("files[0]", new Blob([file.text], { type: "text/plain;charset=utf-8" }), file.name);
    init.body = form;
  }
  // wait=true: Discord answers only after the post exists, so the number is never given out for a report that was lost.
  const posted = await ports.fetch(`${webhook}?wait=true`, init);
  await posted.body?.cancel();
  if (posted.ok) return answer({ ok: true, number }, 200);
  ports.log(`the forum answered ${posted.status}`);
  // The webhook was deleted: that is the owner's off switch.
  return refuse(posted.status === 401 || posted.status === 404 ? "closed" : "forum-failed");
}
