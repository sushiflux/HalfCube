// Sends a bug report to the relay. The address comes from the build and never from the page; one report at a time; no redirects, no cookies, a time limit, and only
// the first bytes of an answer are read. Every way this can fail gets its own code, so the window can say what to do.
import type { ReportErrorCode, ReportSendResult } from "../../../app/src/report/report-types.ts";
import { parseAnswer, REPORT_LIMITS, type RelayRefusal, type ReportPayload } from "../../../app/src/report/wire.ts";

export const SEND_TIMEOUT_MS = 20_000;
const MAX_ANSWER_BYTES = 4 * 1024;

export type FetchPort = (url: string, init: RequestInit) => Promise<Response>;

export interface RelayClientOptions {
  /** Undefined: the program was built without an address. */
  endpoint: string | undefined;
  fetch: FetchPort;
  log: (line: string) => void;
  timeoutMs?: number;
}

const REFUSED: Record<RelayRefusal, ReportErrorCode> = {
  invalid: "HC-REPORT-004",
  "too-large": "HC-REPORT-005",
  "too-many": "HC-REPORT-003",
  closed: "HC-REPORT-006",
  "forum-failed": "HC-REPORT-006",
};

/** An answer that is not the relay's own: the hosting service's page, the login page of a network. */
function codeOfStatus(status: number): ReportErrorCode {
  if (status === 429) return "HC-REPORT-003";
  if (status === 413) return "HC-REPORT-005";
  return status >= 500 ? "HC-REPORT-006" : "HC-REPORT-004";
}

async function readStart(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- one stream, read in order
    const { done, value } = await reader.read();
    if (done) return text;
    bytes += value.byteLength;
    if (bytes > MAX_ANSWER_BYTES) {
      await reader.cancel();
      return "";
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

export class RelayClient {
  private readonly options: RelayClientOptions;
  private sending = false;

  constructor(options: RelayClientOptions) {
    this.options = options;
  }

  get canSend(): boolean {
    return this.options.endpoint !== undefined;
  }

  async send(payload: ReportPayload): Promise<ReportSendResult> {
    const { endpoint } = this.options;
    if (endpoint === undefined) return this.failed("HC-REPORT-008", "This build has no address to send reports to.");
    if (this.sending) return this.failed("HC-REPORT-008", "A report is being sent already.");
    const body = JSON.stringify(payload);
    if (Buffer.byteLength(body) > REPORT_LIMITS.bodyMaxBytes) return this.failed("HC-REPORT-005", `The report has more than ${REPORT_LIMITS.bodyMaxBytes} bytes.`);
    this.sending = true;
    const timeout = AbortSignal.timeout(this.options.timeoutMs ?? SEND_TIMEOUT_MS);
    try {
      const response = await this.options.fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        signal: timeout,
      });
      const answer = parseAnswer(parseJson(await readStart(response)));
      if (answer === undefined) return this.failed(codeOfStatus(response.status), `HTTP ${response.status}, not an answer of the report service`);
      if (!answer.ok) return this.failed(REFUSED[answer.error], `HTTP ${response.status}, "${answer.error}"`);
      this.options.log(`bug report sent (${answer.number})`);
      return { kind: "sent", number: answer.number };
    } catch (error) {
      if (timeout.aborted) return this.failed("HC-REPORT-002", "No answer within the time limit.");
      return this.failed("HC-REPORT-001", error instanceof Error ? error.message : String(error));
    } finally {
      this.sending = false;
    }
  }

  private failed(code: ReportErrorCode, systemText: string): ReportSendResult {
    this.options.log(`bug report not sent (${code}): ${systemText}`);
    return { kind: "error", error: { code, systemText: systemText.slice(0, 300) } };
  }
}
