// Sending a bug report from the main process (desktop/src/report/relay-client.ts), the address it goes to (config/report-relay.ts) and the facts about the computer.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseLocalEndpoint, parseRelayEndpoint } from "../../../config/report-relay.ts";
import { RelayClient, type FetchPort } from "../../../desktop/src/report/relay-client.ts";
import { cardName, gpuOf, reportSystem } from "../../../desktop/src/report/system-info.ts";
import type { ReportPayload } from "../../../app/src/report/wire.ts";

const endpoint = "https://reports.example.workers.dev/report";
const payload: ReportPayload = { v: 1, kind: "error", subject: "Cannot open", text: "It does not open at all. Secret words." };
const number = "R-20261218-7K3QF";

const client = (fetch: FetchPort, extra: { endpoint?: string | undefined; timeoutMs?: number } = {}) => {
  const logs: string[] = [];
  return { relay: new RelayClient({ endpoint, fetch, log: (line) => logs.push(line), ...extra }), logs };
};
const answers = (status: number, body: string): FetchPort => () => Promise.resolve(new Response(body, { status }));
const codeOf = async (fetch: FetchPort) => {
  const result = await client(fetch).relay.send(payload);
  return result.kind === "error" ? result.error.code : result.number;
};

describe("sending", () => {
  it("posts exactly the report to the one address, without cookies and redirects", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const { relay, logs } = client((url, init) => {
      seen.push({ url, init });
      return answers(200, JSON.stringify({ ok: true, number }))(url, init);
    });
    expect(await relay.send(payload)).toEqual({ kind: "sent", number });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe(endpoint);
    expect(seen[0]?.init).toMatchObject({ method: "POST", redirect: "error", credentials: "omit", headers: { "content-type": "application/json" } });
    expect(JSON.parse(seen[0]?.init.body as string)).toEqual(payload);
    expect(logs.join()).not.toMatch(/Secret|Cannot open|workers\.dev/);
  });

  it.each([
    ["too many reports", 429, '{"ok":false,"error":"too-many"}', "HC-REPORT-003"],
    ["the hosting service's own limit page", 429, "<html>1027</html>", "HC-REPORT-003"],
    ["refused", 400, '{"ok":false,"error":"invalid"}', "HC-REPORT-004"],
    ["a login page of a network", 200, "<html>Login</html>", "HC-REPORT-004"],
    ["too large", 413, '{"ok":false,"error":"too-large"}', "HC-REPORT-005"],
    ["too large at the hosting service", 413, "", "HC-REPORT-005"],
    ["switched off", 503, '{"ok":false,"error":"closed"}', "HC-REPORT-006"],
    ["the forum did not take it", 502, '{"ok":false,"error":"forum-failed"}', "HC-REPORT-006"],
    ["a fault of the hosting service", 522, "error", "HC-REPORT-006"],
    ["an endless answer", 200, `{"ok":true,"number":"${number}","x":"${"a".repeat(10_000)}"}`, "HC-REPORT-004"],
  ])("says what happened: %s", async (_what, status, body, code) => {
    expect(await codeOf(answers(status, body))).toBe(code);
  });

  it("tells no connection from no answer in time", async () => {
    expect(await codeOf(() => Promise.reject(new Error("net::ERR_INTERNET_DISCONNECTED")))).toBe("HC-REPORT-001");
    const slow: FetchPort = (_url, init) =>
      new Promise((_done, fail) => {
        init.signal?.addEventListener("abort", () => fail(new Error("aborted")));
      });
    const result = await client(slow, { timeoutMs: 20 }).relay.send(payload);
    expect(result).toMatchObject({ kind: "error", error: { code: "HC-REPORT-002" } });
  });

  it("sends one report at a time, and none without an address", async () => {
    let calls = 0;
    let finish: (r: Response) => void = () => undefined;
    const { relay } = client(() => {
      calls += 1;
      return new Promise((done) => {
        finish = done;
      });
    });
    const first = relay.send(payload);
    expect(await relay.send(payload)).toMatchObject({ kind: "error", error: { code: "HC-REPORT-008" } });
    finish(new Response(JSON.stringify({ ok: true, number })));
    expect(await first).toEqual({ kind: "sent", number });
    expect(calls).toBe(1);

    const off = client(answers(200, ""), { endpoint: undefined });
    expect(off.relay.canSend).toBe(false);
    expect(await off.relay.send(payload)).toMatchObject({ kind: "error", error: { code: "HC-REPORT-008" } });
  });
});

describe("the address", () => {
  it("is empty or a plain https address", () => {
    expect(parseRelayEndpoint({ endpoint: "" })).toBeUndefined();
    expect(parseRelayEndpoint({ endpoint })).toBe(endpoint);
    for (const bad of ["http://reports.example.org/", "https://user:pw@example.org/", "https://example.org/?key=1", "https://example.org/#a", "https://localhost/", "example.org", "javascript:alert(1)", " "])
      expect(() => parseRelayEndpoint({ endpoint: bad })).toThrow("https");
    expect(() => parseRelayEndpoint({})).toThrow("endpoint");
  });

  it("of the repository is valid, and the webhook of the forum stands nowhere near it", () => {
    const file = readFileSync(join(__dirname, "..", "..", "..", "config", "report-relay.json"), "utf8");
    expect(() => parseRelayEndpoint(JSON.parse(file))).not.toThrow();
    expect(file).not.toMatch(/discord|webhook/i);
  });

  it("allows only this computer for a test relay", () => {
    expect(parseLocalEndpoint("http://127.0.0.1:5399/report")).toBe("http://127.0.0.1:5399/report");
    for (const bad of ["http://localhost:5399/", "http://127.0.0.1.example.org:80/", "http://127.0.0.1:5399@example.org/", "https://example.org/", "http://127.0.0.1:5399/?a"]) expect(parseLocalEndpoint(bad)).toBeUndefined();
  });
});

describe("the facts about the computer", () => {
  it("names the card without the graphics library around it", () => {
    expect(cardName("ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11-32.0.15.6094)")).toBe("NVIDIA GeForce RTX 3060");
    expect(cardName("ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E92) Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe("Intel(R) UHD Graphics 630");
    expect(gpuOf({ auxAttributes: { glRenderer: "Card" }, gpuDevice: [{ driverVersion: "1" }, { active: true, driverVersion: "32.0.15.6094" }] })).toEqual({ name: "Card", driver: "32.0.15.6094" });
    for (const nothing of [undefined, null, {}, { auxAttributes: {} }]) expect(gpuOf(nothing)).toBeUndefined();
  });

  it("gives system, memory and displays, and leaves the card out when it is unknown", () => {
    const facts = { platform: "win32", version: "Windows 11 Pro", type: "Windows_NT", release: "10.0.26100", totalMemory: 17_057_067_008, displays: [{ size: { width: 2048, height: 1152 }, scaleFactor: 1.25 }], gpu: undefined };
    expect(reportSystem(facts)).toEqual({ osName: "Windows 11 Pro", osBuild: "26100", memoryGib: 16, displays: [{ width: 2560, height: 1440, scale: 1.25 }] });
    const size = (width: number, height: number, scaleFactor: number) => reportSystem({ ...facts, displays: [{ size: { width, height }, scaleFactor }] }).displays[0];
    expect(size(2195, 1235, 1.75)).toEqual({ width: 3840, height: 2160, scale: 1.75 });
    expect(size(1366, 768, 1)).toEqual({ width: 1366, height: 768, scale: 1 });
  });
});
