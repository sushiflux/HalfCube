// Moves, resizes and clicks a window of the run the way its owner does with the mouse, for the test of owner-window-main.cjs. The mouse of the PC is not used:
// the windows get the messages Windows makes of a mouse, and the position the main process reads is replaced. Before a button goes down in a window that is not
// active, Windows asks it with WM_MOUSEACTIVATE, and drops the press if the answer says so (MA_ACTIVATEANDEAT, MA_NOACTIVATEANDEAT). So does this hand.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { ElectronApplication } from "@playwright/test";

/** Reads "<window> <window over it, or 0> <move | down | up> <x> <y> <button held: 0 | 1>" in pixels of the screen; answers with the part of the window under it (WM_NCHITTEST). */
const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class Hand {
  struct RECT { public int left, top, right, bottom; }
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint flags, uint ms, out IntPtr answer);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern int GetWindowRgn(IntPtr h, IntPtr region);
  [DllImport("user32.dll")] static extern int GetWindowRgnBox(IntPtr h, out RECT r);
  [DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int l, int t, int r, int b);
  [DllImport("gdi32.dll")] static extern bool PtInRegion(IntPtr region, int x, int y);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
  static IntPtr Pack(int low, int high) { return (IntPtr)unchecked((int)(((uint)(ushort)high << 16) | (ushort)low)); }
  static int Ask(IntPtr h, uint m, IntPtr w, IntPtr l) {
    IntPtr answer;
    if (SendMessageTimeout(h, m, w, l, 0, 10000, out answer) == IntPtr.Zero) throw new Win32Exception();
    return (int)answer.ToInt64();
  }
  static bool Covers(IntPtr h, int x, int y) {
    RECT r;
    if (h == IntPtr.Zero || !GetWindowRect(h, out r)) return false;
    IntPtr region = CreateRectRgn(0, 0, 0, 0);
    bool inside = GetWindowRgn(h, region) == 0 ? x >= r.left && x < r.right && y >= r.top && y < r.bottom : PtInRegion(region, x - r.left, y - r.top);
    DeleteObject(region);
    return inside;
  }
  /** What can be seen of the window, in pixels of the screen: all of it, or the box around its region. */
  public static string Visible(long window) {
    SetThreadDpiAwarenessContext((IntPtr)(-4));
    RECT r, box;
    GetWindowRect((IntPtr)window, out r);
    if (GetWindowRgnBox((IntPtr)window, out box) != 0) { r.right = r.left + box.right; r.bottom = r.top + box.bottom; r.left += box.left; r.top += box.top; }
    return r.left + " " + r.top + " " + (r.right - r.left) + " " + (r.bottom - r.top);
  }
  public static int Do(long window, long over, string what, int x, int y, int held) {
    SetThreadDpiAwarenessContext((IntPtr)(-4));
    IntPtr h = Covers((IntPtr)over, x, y) ? (IntPtr)over : (IntPtr)window;
    int hit = Ask(h, 0x84, IntPtr.Zero, Pack(x, y));
    bool inside = hit == 1;
    uint message = what == "move" ? 0x200u : what == "down" ? 0x201u : 0x202u;
    if (what == "down") {
      // A mouse cannot press where nothing of a window is.
      if (!Covers(h, x, y)) return -1000;
      int answer = Ask(h, 0x21, h, Pack(hit, 0x201));
      if (answer == 2 || answer == 4) return hit;
    }
    RECT r;
    GetWindowRect(h, out r);
    // Sent, not posted: a posted movement could arrive after the question of the press that follows it.
    Ask(h, inside ? message : message - 0x160u, (IntPtr)(inside ? held : hit), inside ? Pack(x - r.left, y - r.top) : Pack(x, y));
    return hit;
  }
}
'@
[Console]::Out.WriteLine('ready')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $window, $over, $what, $x, $y, $held = $line -split ' '
  if ($what -eq 'visible') { [Console]::Out.WriteLine([Hand]::Visible([long]$window)); continue }
  [Console]::Out.WriteLine([Hand]::Do([long]$window, [long]$over, $what, [int]$x, [int]$y, [int]$held))
}
`;

export type Grip = "title" | "left" | "right" | "bottom" | "corner" | "top-left";
/** The buttons of the title bar, by what WM_NCHITTEST calls them. */
const BUTTONS = { minimize: { hit: 8, fromRight: 122 }, maximize: { hit: 9, fromRight: 76 }, close: { hit: 20, fromRight: 30 } };
interface Point {
  x: number;
  y: number;
}

/** A place of the title bar beside its buttons, also in a very narrow window. */
const titleOf = (b: Point & { width: number }): Point => ({ x: b.x + Math.min(120, Math.round(b.width / 4)), y: b.y + 12 });

export interface OwnerHand {
  /** Presses the grip, goes this far in steps and lets go; waits until the window has come to rest. */
  drag(grip: Grip, dx: number, dy: number, steps?: number): Promise<void>;
  /** Clicks a button of the title bar or the middle of what can be seen of the window. */
  click(at: keyof typeof BUTTONS | "middle"): Promise<void>;
  /** Presses "maximize", slides down into the page and lets go there. */
  slideOff(): Promise<void>;
  doubleClick(): Promise<void>;
  /** Presses the title bar, lets go without a movement, optionally so that the window does not hear of it, and goes on with the mouse. */
  pressAndWander(dx: number, dy: number, heard: boolean): Promise<void>;
  /** What can be seen of the window on the screen (a minimized one is cut down to a piece of its title bar). */
  visible(): Promise<Electron.Rectangle>;
  close(): void;
}

export async function ownerHand(app: ElectronApplication): Promise<OwnerHand> {
  const child = spawn("powershell", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(SCRIPT, "utf16le").toString("base64")], { windowsHide: true, stdio: ["pipe", "pipe", "inherit"] });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const answer = async (): Promise<string> => {
    const line = await lines.next();
    if (line.done) throw new Error("The hand of the owner failed (see its output above).");
    return line.value;
  };
  if ((await answer()) !== "ready") throw new Error("The hand of the owner did not start.");
  /** The real place of the window, asked past what the test is told. */
  const bounds = () =>
    app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find((w) => w.getParentWindow() === null)!;
      return (Object.getPrototypeOf(main) as { getBounds: () => Electron.Rectangle }).getBounds.call(main);
    });
  /** Puts the mouse there, as the main process reads it, and does something with it; answers the part of the window under it. */
  const act = async (what: "move" | "down" | "up", at: Point, held: 0 | 1): Promise<number> => {
    const target = await app.evaluate(({ BaseWindow, BrowserWindow, screen }, { point, what: done }) => {
      const kept = globalThis as { __realCursor?: typeof screen.getCursorScreenPoint };
      kept.__realCursor ??= screen.getCursorScreenPoint.bind(screen);
      screen.getCursorScreenPoint = () => point;
      const main = BrowserWindow.getAllWindows().find((w) => w.getParentWindow() === null)!;
      const over = BaseWindow.getAllWindows().find((w) => w.getParentWindow() === main && !(w instanceof BrowserWindow));
      // The mouse of the PC may rest over the window: its messages say "no button held" in the middle of a drag of this hand.
      for (const w of [main, over]) w?.setIgnoreMouseEvents(true);
      const handle = (w?: Electron.BaseWindow) => (w ? w.getNativeWindowHandle().readBigUInt64LE(0).toString() : "0");
      const pixel = screen.dipToScreenPoint(point);
      return `${handle(main)} ${handle(over)} ${done} ${Math.round(pixel.x)} ${Math.round(pixel.y)}`;
    }, { point: at, what });
    child.stdin.write(`${target} ${held}\n`);
    const part = Number(await answer());
    if (part === -1000) throw new Error(`The hand of the owner pressed at ${at.x},${at.y}, where nothing of the window is.`);
    return part;
  };
  const visible = async (): Promise<Electron.Rectangle> => {
    const handle = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.getParentWindow() === null)!.getNativeWindowHandle().readBigUInt64LE(0).toString());
    child.stdin.write(`${handle} 0 visible 0 0 0\n`);
    const [x, y, width, height] = (await answer()).split(" ").map(Number) as [number, number, number, number];
    return app.evaluate(({ screen }, rect) => screen.screenToDipRect(null, rect), { x, y, width, height });
  };
  const letMouseGo = () =>
    app.evaluate(({ screen }) => {
      const { __realCursor } = globalThis as { __realCursor?: typeof screen.getCursorScreenPoint };
      if (__realCursor) screen.getCursorScreenPoint = __realCursor;
    });
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const click = async (at: Point): Promise<void> => {
    await act("move", at, 0);
    await act("down", at, 1);
    await pause(60);
    await act("up", at, 0);
  };
  const title = async (): Promise<Point> => titleOf(await bounds());
  return {
    async drag(grip, dx, dy, steps = 6) {
      const b = await bounds();
      const middle = b.y + Math.round(b.height / 2);
      const from = {
        title: titleOf(b),
        left: { x: b.x + 2, y: middle },
        right: { x: b.x + b.width - 2, y: middle },
        bottom: { x: b.x + Math.round(b.width / 2), y: b.y + b.height - 2 },
        corner: { x: b.x + b.width - 2, y: b.y + b.height - 2 },
        "top-left": { x: b.x + 2, y: b.y + 2 },
      }[grip];
      await act("move", from, 0);
      await act("down", from, 1);
      // The speed of a hand; the window follows in its own rhythm.
      let to = from;
      for (let i = 1; i <= steps; i++) {
        await pause(30);
        to = { x: from.x + Math.round((dx * i) / steps), y: from.y + Math.round((dy * i) / steps) };
        await act("move", to, 1);
      }
      await pause(120);
      await act("up", to, 0);
      await pause(100);
      await letMouseGo();
    },
    async click(at) {
      const b = await bounds();
      if (at === "middle") {
        const seen = await visible();
        await click({ x: seen.x + Math.round(seen.width / 2), y: seen.y + Math.round(seen.height / 2) });
      } else {
        const { hit, fromRight } = BUTTONS[at];
        const point = { x: b.x + b.width - fromRight, y: b.y + 14 };
        const found = await act("move", point, 0);
        if (found !== hit) throw new Error(`The hand of the owner missed "${at}": the window calls that place ${found} instead of ${hit}.`);
        await click(point);
      }
      await letMouseGo();
    },
    async slideOff() {
      const b = await bounds();
      const { x, y } = { x: b.x + b.width - BUTTONS.maximize.fromRight, y: b.y + 14 };
      await act("move", { x, y }, 0);
      await act("down", { x, y }, 1);
      for (let i = 1; i <= 4; i++) await act("move", { x, y: y + 20 * i }, 1);
      await act("up", { x, y: y + 80 }, 0);
      await letMouseGo();
    },
    async doubleClick() {
      const at = await title();
      await click(at);
      await pause(80);
      await click(at);
      await letMouseGo();
    },
    async pressAndWander(dx, dy, heard) {
      const { x, y } = await title();
      // Not where the last click was: two in a row at one place are a double click.
      const at = heard ? { x, y } : { x: x + 60, y };
      await act("move", at, 0);
      await act("down", at, 1);
      if (heard) await act("up", at, 0);
      for (let i = 1; i <= 4; i++) {
        await act("move", { x: at.x + Math.round((dx * i) / 4), y: at.y + Math.round((dy * i) / 4) }, 0);
        await pause(40);
      }
      await letMouseGo();
    },
    visible,
    close: () => void child.stdin.end(),
  };
}
