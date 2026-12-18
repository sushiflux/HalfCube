// The Cloudflare Worker around relay.ts: the bindings of wrangler.toml behind its ports, and the counter of the day.
import { handleReport, type RelayPorts, type RelaySettings } from "./relay.ts";

// The few parts of the Workers runtime that are used, so no package is needed for their types.
interface CounterStorage {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
}
interface CounterNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(url: string): Promise<Response> };
}
export interface WorkerEnv extends RelaySettings {
  SENDER_LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> };
  DAILY_COUNTER: CounterNamespace;
}

/** One object for the whole service. It keeps the day and how many reports were passed on, nothing else. */
export class DailyCounter {
  private readonly storage: CounterStorage;
  /** The count before this one: each waits for it, so two reports at the same moment never take the same last place. */
  private turn: Promise<unknown> = Promise.resolve();

  constructor(state: { storage: CounterStorage }) {
    this.storage = state.storage;
  }

  fetch(request: Request | string): Promise<Response> {
    const mine = this.turn.then(() => this.take(request));
    this.turn = mine.catch(() => undefined);
    return mine;
  }

  private async take(request: Request | string): Promise<Response> {
    const limit = Number(new URL(typeof request === "string" ? request : request.url).searchParams.get("limit"));
    const day = new Date().toISOString().slice(0, 10);
    const stored = (await this.storage.get("today")) as { day: string; count: number } | undefined;
    const count = stored?.day === day ? stored.count : 0;
    if (!(count < limit)) return new Response("full", { status: 429 });
    await this.storage.put("today", { day, count: count + 1 });
    return new Response("ok");
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const ports: RelayPorts = {
      senderMay: async (key) => (await env.SENDER_LIMIT.limit({ key })).success,
      countToday: async (limit) => (await env.DAILY_COUNTER.get(env.DAILY_COUNTER.idFromName("all")).fetch(`https://counter/?limit=${limit}`)).ok,
      fetch: (url, init) => fetch(url, init),
      now: () => new Date(),
      random: (bytes) => crypto.getRandomValues(bytes),
      log: (line) => console.log(line),
    };
    try {
      return await handleReport(request, env, ports);
    } catch (error) {
      // No limit that can be checked, or no answer from the forum: nothing is let through unchecked. Only the kind of the fault is logged, its text could hold an address.
      console.log(`failed: ${error instanceof Error ? error.name : "unknown"}`);
      return Response.json({ ok: false, error: "forum-failed" }, { status: 502, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    }
  },
};
