// Starts the slicer for "3D drucken": the program file itself (never through a shell, so nothing in a path or name is read as a command),
// the arguments as an array, detached from this process with its standard streams closed, and not waited for: the promise settles as soon as
// the system created the process or refused to. The program's working folder is its own folder; the environment is this process's without
// the variables that change how an Electron or Node program behaves. Nothing here moves the program's window to the front.
import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { appendFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Launcher } from "./print-service.ts";

/** The options every start uses; exported so the tests can check them. */
export function spawnOptions(program: string, env: NodeJS.ProcessEnv): SpawnOptions {
  return { cwd: dirname(program), env: cleanEnv(env), detached: true, stdio: "ignore", shell: false, windowsHide: false };
}

/** The environment without ELECTRON_* and NODE_OPTIONS (ELECTRON_RUN_AS_NODE would make another Electron program run as Node). */
export function cleanEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env)) if (value !== undefined && !/^ELECTRON_/i.test(key) && key.toUpperCase() !== "NODE_OPTIONS") out[key] = value;
  return out;
}

export function nodeLauncher(env: NodeJS.ProcessEnv = process.env, spawnImpl: typeof spawn = spawn): Launcher {
  return (program, args) =>
    new Promise((resolve) => {
      let child: ChildProcess;
      try {
        child = spawnImpl(program, [...args], spawnOptions(program, env));
      } catch (error) {
        // spawn throws for arguments it refuses outright (a .bat without a shell is EINVAL on Windows).
        const e = error as { code?: unknown; message?: unknown };
        resolve({ ok: false, systemCode: typeof e.code === "string" ? e.code : "", systemText: typeof e.message === "string" ? e.message : String(error) });
        return;
      }
      child.once("spawn", () => {
        // From here on the program lives on its own: the program's end is never waited for.
        child.unref();
        resolve({ ok: true });
      });
      child.once("error", (error: NodeJS.ErrnoException) => resolve({ ok: false, systemCode: error.code ?? "", systemText: error.message }));
    });
}

/**
 * The stand-in of the end-to-end tests (HALFCUBE_PRINT_SPAWN_LOG, unpackaged builds only): nothing is started, the program and its arguments are
 * appended to the file as one JSON line, with the options a real start would use.
 */
export function loggingLauncher(file: string, env: NodeJS.ProcessEnv = process.env): Launcher {
  return (program, args) => {
    const { detached, shell, stdio } = spawnOptions(program, env);
    appendFileSync(file, `${JSON.stringify({ program, args, detached, shell, stdio })}\n`);
    return Promise.resolve({ ok: true });
  };
}
