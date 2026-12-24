// The programs of Windows this program starts, by their full path. A bare name is looked for in the current folder first, before the folders of Windows: when the
// program was started from a folder somebody sent (its window then works in that folder), a file called attrib.exe in it would be run.
import { join } from "node:path";

export const systemProgram = (...names: string[]): string => join(process.env.SystemRoot ?? "C:\\Windows", "System32", ...names);

export const powershellProgram = (): string => systemProgram("WindowsPowerShell", "v1.0", "powershell.exe");
