// The contract of the bug report between the main process (desktop/src/report/) and the page (the report window, the crash page). The page never names an
// address or a path: it hands over a report of a fixed shape, and the main process sends it to the one address the program was built with.
import { branding } from "../branding.ts";
import type { DialogLabels } from "../files/types.ts";
import type { ReportPayload } from "./wire.ts";

export const IPC_REPORT_INFO = `${branding.slug}:report-info`;
export const IPC_REPORT_REDACT = `${branding.slug}:report-redact`;
export const IPC_REPORT_SEND = `${branding.slug}:report-send`;
export const IPC_REPORT_SAVE = `${branding.slug}:report-save`;

/** What only the main process can say about the computer. No names: neither of the computer nor of the user. */
export interface ReportSystem {
  /** "Windows 11 Pro" and "26100"; other systems: type and release. */
  osName: string;
  osBuild: string;
  /** Undefined when Chromium did not say in time. */
  gpu?: { name: string; driver: string };
  memoryGib: number;
  displays: { width: number; height: number; scale: number }[];
}

export interface ReportInfo {
  /** False while the program was built without the address of a relay. */
  canSend: boolean;
  system: ReportSystem;
}

/**
 * HC-REPORT-001 no connection, -002 no answer in time (the report may have arrived), -003 too many reports, -004 not accepted or an unexpected answer,
 * -005 too large, -006 the service takes no reports at the moment, -007 the file could not be saved, -008 the program's own part failed.
 */
export type ReportErrorCode =
  | "HC-REPORT-001"
  | "HC-REPORT-002"
  | "HC-REPORT-003"
  | "HC-REPORT-004"
  | "HC-REPORT-005"
  | "HC-REPORT-006"
  | "HC-REPORT-007"
  | "HC-REPORT-008";

export interface ReportFailure {
  code: ReportErrorCode;
  /** The technical reason in English, e.g. "net::ERR_INTERNET_DISCONNECTED" or "HTTP 503". */
  systemText: string;
}

export type ReportSendResult = { kind: "sent"; number: string } | { kind: "error"; error: ReportFailure };

export interface ReportSaveRequest {
  text: string;
  /** A file name without a folder; ".txt" is added when it is missing. */
  suggestedName: string;
  labels?: DialogLabels;
}

export type ReportSaveResult = { kind: "saved"; displayName: string } | { kind: "cancelled" } | { kind: "error"; error: ReportFailure };

export interface ReportRedactRequest {
  text: string;
  /** What stands in the place of a name. */
  by: string;
}

export interface ReportBridge {
  info(): Promise<ReportInfo>;
  /** Replaces the names of the user's account and of the computer in a text. */
  redact(request: ReportRedactRequest): Promise<string>;
  send(payload: ReportPayload): Promise<ReportSendResult>;
  saveText(request: ReportSaveRequest): Promise<ReportSaveResult>;
}

/** The most text redact() takes; the scrubbed error text is shorter. */
export const MAX_REDACT_LENGTH = 40_000;
/** The most text a saved report can have. More than is ever sent: a report that is too long to send can still be saved. */
export const MAX_SAVE_LENGTH = 200_000;
