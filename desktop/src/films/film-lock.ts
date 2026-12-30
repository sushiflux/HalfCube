// A film belongs to one program at a time. While one works on it, it listens on a name made of the film's folder; a second one cannot listen there and sees that the
// film is taken. The system gives the name free the moment the program is gone, however it ended, so nothing stale is ever left behind.
import { createHash } from "node:crypto";
import { unlink } from "node:fs/promises";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface FilmLocks {
  /** Null: another program has it. */
  take(folder: string): Promise<{ release(): Promise<void> } | null>;
  /** Whether some program has it, this one included. */
  taken(folder: string): Promise<boolean>;
}

function nameOf(folder: string): string {
  const sum = createHash("sha256").update(process.platform === "win32" ? folder.toLowerCase() : folder).digest("hex").slice(0, 40);
  return process.platform === "win32" ? `\\\\.\\pipe\\hc-film-${sum}` : join(tmpdir(), `hc-film-${sum}.sock`);
}

const answers = (name: string): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect(name);
    const end = (there: boolean): void => {
      socket.destroy();
      resolve(there);
    };
    socket.once("connect", () => end(true));
    // A pipe that is busy with somebody else who asks is there.
    socket.once("error", (error: NodeJS.ErrnoException) => end(error.code === "EBUSY" || error.code === "EPIPE"));
  });

const listen = (name: string): Promise<{ release(): Promise<void> } | null> =>
  new Promise((resolve, reject) => {
    // Whoever asks is let go at once: that the name is there is all there is to say.
    const server = createServer((socket) => socket.destroy());
    server.once("error", (error: NodeJS.ErrnoException) => (error.code === "EADDRINUSE" || error.code === "EACCES" ? resolve(null) : reject(error)));
    server.listen(name, () => {
      // It does not keep a program alive that wants to end.
      server.unref();
      server.on("error", () => undefined);
      resolve({ release: () => new Promise((done) => server.close(() => done())) });
    });
  });

export const systemFilmLocks: FilmLocks = {
  async take(folder) {
    const name = nameOf(folder);
    const lock = await listen(name);
    if (lock || process.platform === "win32" || (await answers(name))) return lock;
    // Elsewhere than on Windows the name is a file, which stays behind when a program is killed.
    await unlink(name).catch(() => undefined);
    return listen(name);
  },
  taken: (folder) => answers(nameOf(folder)),
};
