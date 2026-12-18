// Puts the bug report together for the Electron main process: the address of the build, the network, the facts about the computer, the native dialog and the IPC.
// main.ts only calls installReports().
import { app, BrowserWindow, dialog, screen, session, webContents } from "electron";
import { homedir, hostname, release, totalmem, type, userInfo, version } from "node:os";
import { basename } from "node:path";
import { branding } from "../../../app/src/branding.ts";
import relayFile from "../../../config/report-relay.json" with { type: "json" };
import { parseLocalEndpoint, parseRelayEndpoint } from "../../../config/report-relay.ts";
import type { Frame } from "../files/files-ipc.ts";
import { nodeFs, nodeSystem } from "../files/node-ports.ts";
import { RelayClient, type FetchPort } from "./relay-client.ts";
import { installReportIpc, ReportService, type ReportServiceOptions } from "./report-ipc.ts";
import { reportSystem } from "./system-info.ts";

const GPU_TIMEOUT_MS = 3_000;

/** The address reports go to: that of the build, or in an unpackaged run the local test relay of HALFCUBE_REPORT_URL. */
export function reportEndpoint(opts: { packaged: boolean; env: NodeJS.ProcessEnv; log: (line: string) => void }): string | undefined {
  const local = opts.env.HALFCUBE_REPORT_URL;
  if (local !== undefined && local !== "" && !opts.packaged) {
    const endpoint = parseLocalEndpoint(local);
    if (endpoint === undefined) opts.log("HALFCUBE_REPORT_URL ignored: only http://127.0.0.1:<port>/... is allowed");
    return endpoint;
  }
  try {
    return parseRelayEndpoint(relayFile);
  } catch (error) {
    // A build with a broken address still runs; its report window offers copying and saving.
    opts.log(error instanceof Error ? error.message : String(error));
    return undefined;
  }
}

/**
 * A session of its own, only in memory: no cookies, no cache on disk, the system's proxy settings, and not a single request but to the one address.
 * The page's own session stays without any network access. The user agent says nothing about the computer.
 */
function relayFetch(endpoint: string): FetchPort {
  let own: Electron.Session | undefined;
  return (url, init) => {
    if (own === undefined) {
      own = session.fromPartition("report-relay", { cache: false });
      own.setUserAgent(branding.name);
      own.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
      own.webRequest.onBeforeRequest((details, callback) => callback({ cancel: details.url !== endpoint }));
    }
    return own.fetch(url, init);
  };
}

const GPU_UNKNOWN = Symbol("no answer");

async function gpuInfo(log: (line: string) => void): Promise<unknown> {
  const answer = app.getGPUInfo("complete").catch((error: unknown) => {
    log(`graphics card unknown: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  });
  const late = new Promise<typeof GPU_UNKNOWN>((done) => {
    setTimeout(() => done(GPU_UNKNOWN), GPU_TIMEOUT_MS).unref();
  });
  const first = await Promise.race([answer, late]);
  return first === GPU_UNKNOWN ? undefined : first;
}

function ownNames(): readonly string[] {
  const names = [hostname(), hostname().split(".")[0] ?? "", basename(homedir()), process.env.USERNAME ?? "", process.env.USERDOMAIN ?? "", process.env.COMPUTERNAME ?? ""];
  try {
    names.push(userInfo().username);
  } catch {
    // The system does not say; the home folder and the environment name the account too.
  }
  return names;
}

const pickTarget: ReportServiceOptions["pickTarget"] = async (ownerId, { labels, defaultPath }) => {
  const contents = webContents.fromId(ownerId);
  const parent = contents ? BrowserWindow.fromWebContents(contents) : null;
  const options: Electron.SaveDialogOptions = { title: labels?.title, defaultPath, filters: [{ name: labels?.filterName ?? "Text", extensions: ["txt"] }] };
  const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
  return result.canceled ? null : (result.filePath ?? null);
};

export function installReports(opts: { packaged: boolean; isTrustedFrame: (frame: Frame) => boolean; log: (line: string) => void }): void {
  const { log } = opts;
  const endpoint = reportEndpoint({ packaged: opts.packaged, env: process.env, log });
  const relay = new RelayClient({ endpoint, fetch: relayFetch(endpoint ?? ""), log });
  const service = new ReportService({
    relay,
    system: async () =>
      reportSystem({ platform: process.platform, version: version(), type: type(), release: release(), totalMemory: totalmem(), displays: screen.getAllDisplays(), gpu: await gpuInfo(log) }),
    ownNames,
    pickTarget,
    fs: nodeFs,
    files: nodeSystem,
    log,
  });
  installReportIpc({ service, isTrustedFrame: opts.isTrustedFrame, log });
}
