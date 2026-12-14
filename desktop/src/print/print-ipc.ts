// IPC of "3D drucken". Like files-ipc.ts and export-ipc.ts, only the main frame of the program's own page may call, and every argument is
// checked here again (the preload's coercion is not a boundary): no field beyond the expected ones, a slicer only as one of the known ids,
// the 3MF as bytes of a ZIP package within the size limit, the document name as a short text (the file name is made from it here). There is
// no channel that takes a program or a path: the program comes from what the main process found or what the user picked in its own dialog.
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import {
  IPC_PRINT_CHOOSE,
  IPC_PRINT_CLEAR,
  IPC_PRINT_PICK,
  IPC_PRINT_RESCAN,
  IPC_PRINT_REVEAL,
  IPC_PRINT_SEND,
  IPC_PRINT_STATE,
  isSlicerId,
  MAX_PRINT_NAME,
  type PrintRevealRequest,
  type PrintSendRequest,
  type SlicerId,
} from "../../../app/src/print/print-types.ts";
import type { DialogLabels } from "../../../app/src/files/types.ts";
import { parseLabels } from "../files/export-ipc.ts";
import { isPlainObject, parseText, refuseUnknownKeys, type Frame } from "../files/files-ipc.ts";
import type { PrintService } from "./print-service.ts";

const startsWithZip = (bytes: Uint8Array): boolean => bytes.byteLength >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;

export function parseSlicer(what: string, value: unknown): SlicerId {
  if (!isSlicerId(value)) throw new TypeError(`${what}: not a known slicer id.`);
  return value;
}

export function parseChooseRequest(raw: unknown): SlicerId {
  if (!isPlainObject(raw)) throw new TypeError("print.choose: an object is expected.");
  refuseUnknownKeys("print.choose", raw, ["slicer"]);
  return parseSlicer("print.choose.slicer", raw.slicer);
}

export function parsePickRequest(raw: unknown): DialogLabels | undefined {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) throw new TypeError("print.pick: an object is expected.");
  refuseUnknownKeys("print.pick", raw, ["labels"]);
  return parseLabels(raw.labels);
}

export function parseSendRequest(raw: unknown, maxBytes: number): PrintSendRequest {
  if (!isPlainObject(raw)) throw new TypeError("print.send: an object is expected.");
  refuseUnknownKeys("print.send", raw, ["bytes", "documentName", "slicer"]);
  if (!(raw.bytes instanceof Uint8Array)) throw new TypeError("print.send.bytes: a Uint8Array is expected.");
  if (raw.bytes.byteLength === 0) throw new TypeError("print.send.bytes: the file is empty.");
  if (raw.bytes.byteLength > maxBytes) throw new TypeError(`print.send.bytes: more than ${maxBytes} bytes.`);
  if (!startsWithZip(raw.bytes)) throw new TypeError("print.send.bytes: a 3MF file is a ZIP package.");
  const request: PrintSendRequest = { bytes: raw.bytes, documentName: parseText("print.send.documentName", raw.documentName, MAX_PRINT_NAME) };
  if (raw.slicer !== undefined) request.slicer = parseSlicer("print.send.slicer", raw.slicer);
  return request;
}

export function parseRevealRequest(raw: unknown): PrintRevealRequest {
  if (!isPlainObject(raw)) throw new TypeError("print.reveal: an object is expected.");
  if (raw.target === "folder") {
    refuseUnknownKeys("print.reveal", raw, ["target"]);
    return { target: "folder" };
  }
  if (raw.target === "file") {
    refuseUnknownKeys("print.reveal", raw, ["target", "fileName"]);
    return { target: "file", fileName: parseText("print.reveal.fileName", raw.fileName, MAX_PRINT_NAME + 8) };
  }
  throw new TypeError('print.reveal.target: "folder" or "file" is expected.');
}

function refuseArguments(what: string, args: unknown[]): void {
  if (args.length > 0 && args[0] !== undefined) throw new TypeError(`${what}: takes no arguments.`);
}

export interface PrintIpcOptions {
  service: PrintService;
  /** True when the frame that sent a request is the main frame of our own page. Everything else is refused. */
  isTrustedFrame: (frame: Frame) => boolean;
  /** Largest byte count the page may hand over. */
  maxBytes: number;
  log: (line: string) => void;
}

export function installPrintIpc(opts: PrintIpcOptions): void {
  const handle = <T>(channel: string, run: (event: IpcMainInvokeEvent, args: unknown[]) => Promise<T>) => {
    ipcMain.handle(channel, async (event: IpcMainInvokeEvent, ...args: unknown[]): Promise<T> => {
      if (!opts.isTrustedFrame(event.senderFrame)) {
        opts.log(`${channel} abgelehnt: Anfrage aus einem fremden Frame (${event.senderFrame?.url ?? "unbekannt"})`);
        throw new Error("Only the program's own page may use 3D printing.");
      }
      try {
        return await run(event, args);
      } catch (error) {
        if (error instanceof TypeError) opts.log(`${channel} abgelehnt: ${error.message}`);
        throw error;
      }
    });
  };

  handle(IPC_PRINT_STATE, async (_event, args) => {
    refuseArguments("print.state", args);
    return opts.service.state();
  });
  handle(IPC_PRINT_CHOOSE, async (_event, args) => opts.service.choose(parseChooseRequest(args[0])));
  handle(IPC_PRINT_PICK, async (event, args) => opts.service.pickProgram(event.sender.id, parsePickRequest(args[0])));
  handle(IPC_PRINT_RESCAN, async (_event, args) => {
    refuseArguments("print.rescan", args);
    return opts.service.rescan();
  });
  handle(IPC_PRINT_SEND, async (event, args) => opts.service.send(event.sender.id, parseSendRequest(args[0], opts.maxBytes)));
  handle(IPC_PRINT_REVEAL, async (_event, args) => opts.service.reveal(parseRevealRequest(args[0])));
  handle(IPC_PRINT_CLEAR, async (_event, args) => {
    refuseArguments("print.clear", args);
    return opts.service.clear();
  });
}
