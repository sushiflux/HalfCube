// Puts the films together for the Electron main process: the folder, the picture program, the IPC and the way back to the window. main.ts only calls installFilms().
import { join } from "node:path";
import { IPC_FILM_STATE, type FilmListing } from "../../../app/src/film/bridge.ts";
import { MAX_RENDER_SAMPLES } from "../../../app/src/render/generated/protocol.ts";
import { RenderHost, type RenderHostOptions } from "../render-host.ts";
import type { Frame } from "../files/files-ipc.ts";
import type { StayAwake } from "../stay-awake.ts";
import { FilmDisk } from "./film-disk.ts";
import { systemFilmLocks } from "./film-lock.ts";
import { FilmProgram } from "./film-program.ts";
import { FilmService } from "./film-service.ts";
import { installFilmsIpc } from "./films-ipc.ts";

/** Below the local folder of the program: the pictures of a film are large and do not belong into a profile that travels with the user. */
export const FILMS_FOLDER = "films";

export function installFilms(opts: Pick<RenderHostOptions, "locate" | "packaged"> & {
  dataFolder: string;
  rendering: () => boolean;
  awake: StayAwake;
  /** Sends to the page of the main window; does nothing when there is none. */
  send: (channel: string, payload: FilmListing) => void;
  isTrustedFrame: (frame: Frame) => boolean;
  log: (line: string) => void;
  env: Readonly<Record<string, string | undefined>>;
}): FilmService {
  const { locate, packaged, log } = opts;
  // The end-to-end tests film whole turns: their pictures need not be good.
  const samples = packaged ? 0 : Number(opts.env.HALFCUBE_TEST_FILM_SAMPLES);
  const service = new FilmService({
    ...(Number.isInteger(samples) && samples >= 1 && samples <= MAX_RENDER_SAMPLES ? { samples } : {}),
    disk: new FilmDisk(join(opts.dataFolder, FILMS_FOLDER)),
    locks: systemFilmLocks,
    program: () => new FilmProgram((createChannel) => new RenderHost({ locate, packaged, createChannel, log })),
    rendering: opts.rendering,
    awake: opts.awake,
    onState: (listing) => opts.send(IPC_FILM_STATE, listing),
    log,
  });
  installFilmsIpc({ service, isTrustedFrame: opts.isTrustedFrame, log });
  return service;
}
