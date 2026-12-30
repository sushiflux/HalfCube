// The IPC of the surfaces from the net. Only the main frame of the program's own page may call, and every argument is validated here. There is no way to name an address.
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import {
  IPC_NET_SURFACES_CANCEL,
  IPC_NET_SURFACES_LOAD,
  IPC_NET_SURFACES_SEARCH,
  MAX_NET_QUERY,
  NET_SURFACE_GROUPS,
  NET_SURFACE_ID,
  type NetProgress,
  type NetSearchRequest,
} from "../../../app/src/net-surfaces/types.ts";
import { isPlainObject, refuseUnknownKeys, type Frame } from "../files/files-ipc.ts";
import type { NetSurfacesService } from "./net-surfaces.ts";
import { MAX_LIST_ENTRIES } from "./service-answers.ts";

export function parseSearch(raw: unknown): NetSearchRequest {
  if (!isPlainObject(raw)) throw new TypeError("netSurfacesSearch: an object is expected.");
  refuseUnknownKeys("netSurfacesSearch", raw, ["query", "group", "from"]);
  const { query, from } = raw, group = raw.group === null ? null : NET_SURFACE_GROUPS.find((g) => g === raw.group);
  if (typeof query !== "string" || query.length > MAX_NET_QUERY) throw new TypeError(`netSurfacesSearch.query: a text of at most ${MAX_NET_QUERY} characters is expected.`);
  if (group === undefined) throw new TypeError("netSurfacesSearch.group: one of the groups or null is expected.");
  if (typeof from !== "number" || !Number.isSafeInteger(from) || from < 0 || from > MAX_LIST_ENTRIES) throw new TypeError("netSurfacesSearch.from: a whole number is expected.");
  return { query, group, from };
}

export function parseId(raw: unknown): string {
  if (typeof raw !== "string" || !NET_SURFACE_ID.test(raw)) throw new TypeError("netSurfacesLoad: the id of a find is expected.");
  return raw;
}

export function parseWhat(raw: unknown): NetProgress["of"] {
  if (raw !== "search" && raw !== "load") throw new TypeError('netSurfacesCancel: "search" or "load" is expected.');
  return raw;
}

export function installNetSurfacesIpc(opts: { service: NetSurfacesService; isTrustedFrame: (frame: Frame) => boolean; log: (line: string) => void }): void {
  const { service, log } = opts;
  const handle = <T>(channel: string, work: (raw: unknown) => T | Promise<T>): void => {
    ipcMain.handle(channel, async (event: IpcMainInvokeEvent, raw: unknown): Promise<T> => {
      if (!opts.isTrustedFrame(event.senderFrame)) {
        log(`${channel} refused: request from an untrusted frame (${event.senderFrame?.url ?? "unknown"})`);
        throw new Error("Only the program's own page may search for surfaces.");
      }
      try {
        return await work(raw);
      } catch (error) {
        log(`${channel} refused: ${error instanceof Error ? error.message : String(error)}`);
        throw error;
      }
    });
  };
  handle(IPC_NET_SURFACES_SEARCH, (raw) => service.search(parseSearch(raw)));
  handle(IPC_NET_SURFACES_LOAD, (raw) => service.load(parseId(raw)));
  handle(IPC_NET_SURFACES_CANCEL, (raw) => service.cancel(parseWhat(raw)));
}
