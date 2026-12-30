// One request to the service, with everything that can go wrong told apart. Only a limited number of bytes is ever read, and one that stands still is given up.
import { NET_SURFACE_CODES, type NetSurfaceCode, type NetSurfaceError } from "../../../app/src/net-surfaces/types.ts";
import type { FetchPort } from "../report/relay-client.ts";
import { AnswerChanged } from "./service-answers.ts";

/** Nothing comes for this long: the request is given up. */
export const STALL_MS = 20_000;
/** The longest a single request may take. */
export const TOTAL_MS = 5 * 60_000;

export class NetFailure extends Error {
  readonly code: NetSurfaceCode;
  /** The HTTP status when the service answered with an error. */
  readonly status: number | undefined;
  constructor(code: NetSurfaceCode, systemText: string, status?: number) {
    super(systemText);
    this.code = code;
    this.status = status;
  }
}

export function errorOf(error: unknown): NetSurfaceError {
  const systemText = (error instanceof Error ? error.message : String(error)).slice(0, 300);
  if (error instanceof NetFailure) return { code: error.code, systemText };
  return { code: error instanceof AnswerChanged ? NET_SURFACE_CODES.changed : NET_SURFACE_CODES.internal, systemText };
}

export interface DownloadOptions {
  fetch: FetchPort;
  signal: AbortSignal;
  /** More bytes than this are not read. */
  max: number;
  /** Every piece as it comes. */
  onBytes?: (bytes: number) => void;
  stallMs?: number;
  totalMs?: number;
}

/** What a request failed with that got no answer. */
function unreachable(error: unknown): NetFailure {
  const text = error instanceof Error ? error.message : String(error);
  // The connection exists, but it is not the service at its other end, or it led to an address that is not the service's.
  if (/ERR_(CERT|SSL|BLOCKED|TOO_MANY_REDIRECTS|UNSAFE_REDIRECT|INVALID_REDIRECT)/.test(text)) return new NetFailure(NET_SURFACE_CODES.service, text);
  return new NetFailure(NET_SURFACE_CODES.offline, text);
}

export async function download(url: string, options: DownloadOptions): Promise<Uint8Array<ArrayBuffer>> {
  const { signal, max, stallMs = STALL_MS, totalMs = TOTAL_MS } = options;
  const late = new AbortController();
  const total = setTimeout(() => late.abort(), totalMs);
  let stall = setTimeout(() => late.abort(), stallMs);
  try {
    signal.throwIfAborted();
    const response = await options.fetch(url, { redirect: "follow", credentials: "omit", cache: "no-store", signal: AbortSignal.any([signal, late.signal]) });
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => undefined);
      throw new NetFailure(NET_SURFACE_CODES.service, `HTTP ${response.status}`, response.status);
    }
    const tooLarge = (): NetFailure => new NetFailure(NET_SURFACE_CODES.tooLarge, `The answer has more than ${max} bytes.`);
    const pieces: Uint8Array[] = [];
    let length = 0;
    const reader = response.body?.getReader();
    while (reader) {
      // oxlint-disable-next-line no-await-in-loop -- one stream, read in order
      const { done, value } = await reader.read();
      if (done) break;
      clearTimeout(stall);
      stall = setTimeout(() => late.abort(), stallMs);
      length += value.byteLength;
      if (length > max) {
        reader.cancel().catch(() => undefined);
        throw tooLarge();
      }
      pieces.push(value);
      options.onBytes?.(value.byteLength);
    }
    const bytes = new Uint8Array(length);
    let at = 0;
    for (const piece of pieces) {
      bytes.set(piece, at);
      at += piece.byteLength;
    }
    return bytes;
  } catch (error) {
    if (error instanceof NetFailure || signal.aborted) throw error;
    if (late.signal.aborted) throw new NetFailure(NET_SURFACE_CODES.service, "No answer within the time limit.");
    throw unreachable(error);
  } finally {
    clearTimeout(total);
    clearTimeout(stall);
  }
}

export async function downloadJson(url: string, options: DownloadOptions): Promise<unknown> {
  const bytes = await download(url, options);
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
  } catch {
    throw new AnswerChanged("The answer is not JSON.");
  }
}

/** Runs `work` for every item, at most `atOnce` at a time. The first failure ends it. */
export async function pooled<T>(items: readonly T[], atOnce: number, work: (item: T, index: number) => Promise<void>): Promise<void> {
  let next = 0, failed = false;
  const worker = async (): Promise<void> => {
    while (next < items.length && !failed) {
      const index = next++;
      try {
        // oxlint-disable-next-line no-await-in-loop -- this is what limits how many run
        await work(items[index]!, index);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker));
}
