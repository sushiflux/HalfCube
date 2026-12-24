// Moves and resizes a window of the run the way its owner does with the mouse, for the test of owner-window-main.cjs: the window that lies over the title bar and
// the edges gets the messages Windows sends for a mouse button there. The mouse of the PC is not used; only the position the main process reads is replaced.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { ElectronApplication } from "@playwright/test";

const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$post = Add-Type -PassThru -Name Post -Namespace Hand -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'
[Console]::Out.WriteLine('ready')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $window, $message, $buttons = $line -split ' '
  $sent = $post::PostMessage([IntPtr][long]$window, [uint32]$message, [IntPtr][int]$buttons, [IntPtr]::Zero)
  [Console]::Out.WriteLine($(if ($sent) { 'done' } else { 'refused' }))
}
`;
const MOVE = 0x0200;
const DOWN = 0x0201;
const UP = 0x0202;

export type Grip = "title" | "left" | "right" | "bottom" | "corner";

export interface OwnerHand {
  /** Presses the grip, goes this far in steps and lets go; waits until the window has come to rest. */
  drag(grip: Grip, dx: number, dy: number, steps?: number): Promise<void>;
  close(): void;
}

export async function ownerHand(app: ElectronApplication): Promise<OwnerHand> {
  const child = spawn("powershell", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(SCRIPT, "utf16le").toString("base64")], { windowsHide: true, stdio: ["pipe", "pipe", "inherit"] });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const answer = async (wanted: string): Promise<void> => {
    const line = await lines.next();
    if (line.done || line.value !== wanted) throw new Error(`The hand of the owner failed: ${line.done ? "ended" : line.value}`);
  };
  await answer("ready");
  const tell = async (command: string): Promise<void> => {
    child.stdin.write(`${command}\n`);
    await answer("done");
  };
  const grips = () =>
    app.evaluate(({ BaseWindow, BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find((w) => w.getParentWindow() === null)!;
      const grip = BaseWindow.getAllWindows().find((w) => w.getParentWindow() === main && !(w instanceof BrowserWindow))!;
      const { getBounds } = Object.getPrototypeOf(main) as { getBounds: () => Electron.Rectangle };
      return { handle: grip.getNativeWindowHandle().readBigUInt64LE(0).toString(), bounds: getBounds.call(main) };
    });
  /** The place of the mouse as the main process reads it; undefined gives it the real one back. */
  const cursor = (point?: { x: number; y: number }) =>
    app.evaluate(({ screen }, at) => {
      const kept = globalThis as { __realCursor?: typeof screen.getCursorScreenPoint };
      const real = (kept.__realCursor ??= screen.getCursorScreenPoint.bind(screen));
      screen.getCursorScreenPoint = at ? () => at : real;
    }, point);
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  return {
    async drag(grip, dx, dy, steps = 6) {
      const { handle, bounds: b } = await grips();
      const middle = b.y + Math.round(b.height / 2);
      const from = { title: { x: b.x + 120, y: b.y + 12 }, left: { x: b.x + 2, y: middle }, right: { x: b.x + b.width - 2, y: middle }, bottom: { x: b.x + Math.round(b.width / 2), y: b.y + b.height - 2 }, corner: { x: b.x + b.width - 2, y: b.y + b.height - 2 } }[grip];
      await cursor(from);
      await tell(`${handle} ${MOVE} 0`);
      await tell(`${handle} ${DOWN} 1`);
      // The speed of a hand; the window follows in its own rhythm.
      for (let i = 1; i <= steps; i++) {
        await pause(30);
        await cursor({ x: from.x + Math.round((dx * i) / steps), y: from.y + Math.round((dy * i) / steps) });
      }
      await pause(120);
      await tell(`${handle} ${UP} 0`);
      await pause(100);
      await cursor();
    },
    close: () => void child.stdin.end(),
  };
}
