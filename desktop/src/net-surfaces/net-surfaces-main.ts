// Puts the surfaces from the net together for the Electron main process: the network, the IPC and the way back to the window. main.ts only calls installNetSurfaces().
import { session } from "electron";
import { branding } from "../../../app/src/branding.ts";
import { IPC_NET_SURFACES_PROGRESS, type NetProgress } from "../../../app/src/net-surfaces/types.ts";
import { parseLocalEndpoint } from "../../../config/report-relay.ts";
import type { Frame } from "../files/files-ipc.ts";
import type { FetchPort } from "../report/relay-client.ts";
import { installNetSurfacesIpc } from "./net-surfaces-ipc.ts";
import { NetSurfacesService } from "./net-surfaces.ts";
import { SERVICE_HOSTS } from "./service-answers.ts";

/** Whether a request may go out: over https to one of the three hosts of the service. Every redirect is asked about too. */
export function isServiceAddress(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const url = new URL(address);
  return url.protocol === "https:" && SERVICE_HOSTS.includes(url.host) && url.username === "" && url.password === "";
}

/** In an unpackaged run HALFCUBE_NET_SURFACES_URL names a local stand-in, http://127.0.0.1:<port>/; it gets every request at /<host>/<path>. */
export function standInAddress(opts: { packaged: boolean; env: NodeJS.ProcessEnv; log: (line: string) => void }): string | undefined {
  const local = opts.env.HALFCUBE_NET_SURFACES_URL;
  if (local === undefined || local === "" || opts.packaged) return undefined;
  const address = parseLocalEndpoint(local);
  if (address === undefined) opts.log("HALFCUBE_NET_SURFACES_URL ignored: only http://127.0.0.1:<port>/... is allowed");
  return address === undefined ? undefined : new URL(address).origin;
}

/**
 * A session of its own, only in memory: no cookies, no cache on disk, the system's proxy settings, and no request but to the service.
 * The page's own session stays without any network access. The user agent is the program's name and version, as the service asks for, and nothing about the computer.
 */
function serviceFetch(version: string, standIn: string | undefined): FetchPort {
  let own: Electron.Session | undefined;
  return (url, init) => {
    if (own === undefined) {
      own = session.fromPartition("net-surfaces", { cache: false });
      own.setUserAgent(`${branding.name}/${version}`, "en");
      own.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
      own.webRequest.onBeforeRequest((details, callback) => callback({ cancel: standIn === undefined ? !isServiceAddress(details.url) : new URL(details.url).origin !== standIn }));
    }
    const { host, pathname, search } = new URL(url);
    return own.fetch(standIn === undefined ? url : `${standIn}/${host}${pathname}${search}`, init);
  };
}

export function installNetSurfaces(opts: {
  packaged: boolean;
  version: string;
  /** Sends to the page of the main window; does nothing when there is none. */
  send: (channel: string, payload: NetProgress) => void;
  isTrustedFrame: (frame: Frame) => boolean;
  log: (line: string) => void;
}): NetSurfacesService {
  const { log } = opts;
  const service = new NetSurfacesService({
    fetch: serviceFetch(opts.version, standInAddress({ packaged: opts.packaged, env: process.env, log })),
    onProgress: (progress) => opts.send(IPC_NET_SURFACES_PROGRESS, progress),
    log,
  });
  installNetSurfacesIpc({ service, isTrustedFrame: opts.isTrustedFrame, log });
  return service;
}
