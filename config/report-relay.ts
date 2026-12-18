// The one address bug reports are sent to: config/report-relay.json, baked into the program when it is built (desktop/src/report/) and read by the website,
// whose privacy page describes the sending only while there is an address. Empty: reports are not sent, the window offers copying and saving instead.
// The address is no secret; the relay behind it (services/report-relay/) trusts nothing that reaches it.

/** The endpoint as an absolute https address without login, query or fragment; undefined when none is set. Throws when it is anything else. */
export function parseRelayEndpoint(raw: unknown): string | undefined {
  const endpoint = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>).endpoint : undefined;
  if (typeof endpoint !== "string") throw new Error('config/report-relay.json: "endpoint" must be a text, empty while no relay is set up.');
  if (endpoint === "") return undefined;
  const url = URL.canParse(endpoint) ? new URL(endpoint) : undefined;
  if (url === undefined || url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "" || !url.hostname.includes(".")) {
    throw new Error('config/report-relay.json: "endpoint" must be a plain https address, e.g. "https://reports.example.workers.dev/report".');
  }
  return url.href;
}

/** A relay on this computer for tests: http://127.0.0.1:<port>/... and nothing else. */
export function parseLocalEndpoint(raw: string): string | undefined {
  return /^http:\/\/127\.0\.0\.1:\d{2,5}\/[\w/-]*$/.test(raw) && URL.canParse(raw) ? raw : undefined;
}
