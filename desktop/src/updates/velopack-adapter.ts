// The only file that loads the `velopack` npm package. In the installed program the package sits in the packaged app's
// node_modules (installer/app/package.json; entry.cjs runs VelopackApp first and then loads main.cjs), so it is loaded
// lazily, only after the build is known to be packaged and not a dev build, and vite.desktop.config.ts keeps it external.
// Read for this file: velopack 1.2.161, lib/index.d.ts and lib/types.d.ts of the npm package, and in the Rust sources of the
// same tag src/lib-rust/src/manager.rs (UpdateManager), sources/http.rs and src/lib-nodejs/velopack_nodeffi/src/lib.rs.
import { createRequire } from "node:module";
import type * as VelopackModule from "velopack";
import type { UpdateInfo, VelopackAsset, VelopackLocatorConfig } from "velopack";
import type { UpdateChannel } from "../../../app/src/updates/types.ts";
import type { FeedSource } from "./feed.ts";
import type { AdapterLoad, FoundUpdate, VelopackAdapter } from "./service.ts";

export interface VelopackAdapterOptions {
  feed: FeedSource;
  /**
   * The channel to follow. Always passed to Velopack: without it Velopack asks for the channel of the installed package, which a full
   * release that reached a Nightly or Beta user changes to "release".
   */
  channel: UpdateChannel;
  /** Another place of the installation than the one of the running program (tests with a made-up installation). */
  locator?: VelopackLocatorConfig;
  /** Loads the module; the default requires it next to this bundle (replaced in tests of other callers). */
  requireVelopack?: () => typeof VelopackModule;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Why an entry of the feed is not taken, or null. Velopack puts the file name behind its packages folder as it comes, so one with ".." in it would be written
 * somewhere else while the update downloads; and without a SHA256 it is content with the weaker checksum.
 */
function refusalOf(asset: VelopackAsset, appId: string): string | null {
  if (asset.PackageId !== appId) return `it is for "${asset.PackageId}"`;
  if (!/^[A-Za-z0-9][\w.+-]*\.nupkg$/.test(asset.FileName)) return `its file name "${asset.FileName}" is not a plain package name`;
  if (!/^[0-9a-f]{64}$/i.test(asset.SHA256)) return "it has no SHA256 checksum";
  return null;
}

function foundFromInfo(info: UpdateInfo): FoundUpdate {
  const target = info.TargetFullRelease;
  // Every update is the full package. An older feed can still list deltas; without a base and deltas Velopack loads the full package
  // (manager.rs, download_updates), whatever MaximumDeltasBeforeFallback says (that version of the library does not read it).
  const full: UpdateInfo = { TargetFullRelease: target, DeltasToTarget: [], IsDowngrade: info.IsDowngrade };
  return { handle: full, version: target.Version, notesMarkdown: target.NotesMarkdown ?? "", downloadBytes: target.Size };
}

function foundFromAsset(asset: VelopackAsset): FoundUpdate {
  return { handle: asset, version: asset.Version, notesMarkdown: asset.NotesMarkdown ?? "", downloadBytes: asset.Size };
}

/**
 * Builds the adapter on the real Velopack. "Not installed" shows as an exception of the UpdateManager constructor
 * (Error::NotInstalled, "This application is not properly installed: ..."), a portable copy as isPortable() true.
 */
export function loadVelopackAdapter(options: VelopackAdapterOptions): AdapterLoad {
  let velopack: typeof VelopackModule;
  try {
    // createRequire resolves from this bundle's folder upwards, so the packaged app's node_modules is found; a bundler
    // cannot follow the call, which keeps the package out of main.cjs.
    velopack = (options.requireVelopack ?? (() => createRequire(__filename)("velopack") as typeof VelopackModule))();
  } catch (error) {
    return { ok: false, reason: "not-installed", detail: `The velopack package could not be loaded: ${errorText(error)}` };
  }

  let manager: InstanceType<typeof VelopackModule.UpdateManager>;
  try {
    const source = options.feed;
    // HttpSource for the GitHub address on purpose: a plain string with a github.com address would pick the GitHub source, which reads
    // only the ten newest releases of the whole repository.
    manager = new velopack.UpdateManager(
      source.kind === "file" ? new velopack.FileSource(source.path) : new velopack.HttpSource(source.url),
      { AllowVersionDowngrade: false, ExplicitChannel: options.channel, MaximumDeltasBeforeFallback: 0 },
      options.locator,
    );
  } catch (error) {
    return { ok: false, reason: "not-installed", detail: errorText(error) };
  }
  if (manager.isPortable()) return { ok: false, reason: "portable", detail: "Velopack reports a portable copy." };

  const adapter: VelopackAdapter = {
    currentVersion: () => manager.getCurrentVersion(),
    check: async () => {
      const info = await manager.checkForUpdatesAsync();
      if (!info) return null;
      const refusal = refusalOf(info.TargetFullRelease, manager.getAppId());
      if (refusal !== null) throw new Error(`The entry of the update feed for ${info.TargetFullRelease.Version} is refused: ${refusal}.`);
      return foundFromInfo(info);
    },
    download: (update, onPercent) => manager.downloadUpdateAsync(update.handle as UpdateInfo, onPercent),
    pending: () => {
      const asset = manager.getUpdatePendingRestart();
      return asset ? foundFromAsset(asset) : null;
    },
    // silent = no progress window of the updater; restart = start HalfCube again afterwards. The updater waits for this
    // process to end (up to 60 s), so this only starts it.
    applyAfterExit: (update, restart) => {
      manager.waitExitThenApplyUpdate(update.handle as UpdateInfo | VelopackAsset, true, restart);
    },
  };
  return { ok: true, adapter };
}
