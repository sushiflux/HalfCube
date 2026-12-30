// Lets the owner of the PC move and resize the windows of a test run by hand while the test notices nothing. Loaded into Electron's main
// process before the program itself (electron -r, tests/e2e/support/electron-app.ts); the other half runs in the test process (owner-window.ts).
// The program has no part in it and is the same as without it.
//
// - Windows' own way of moving a window ends in an activation, also for one that is never to have the focus (WS_EX_NOACTIVATE), and shows nothing
//   of the way. So a nearly invisible window without a page (a BaseWindow, which neither the program nor Playwright counts) lies over the title bar and
//   the edges. It takes the mouse like the inside of the window does, without activating anything, and the window is moved from here.
// - From the moment the mouse touches the frame, the page is held at its size by the test process (device emulation); a window of another size
//   then only shows it scaled. The window keeps answering with the place and size the test knows ("logical"), and what the test sets
//   changes only these, once the owner has moved or resized the window.
// - Before a mouse button goes down in a window that is not active, Windows asks it with WM_MOUSEACTIVATE. A window that is never to have the focus answers
//   "no, and drop the press" (Chromium does, MA_NOACTIVATEANDEAT), so neither WM_LBUTTONDOWN nor a click on the buttons of the title bar ever comes. The question
//   itself says where and which button: everything starts from there.
// - The buttons are carried out here. A window that is really minimized draws nothing and Windows activates another one, so "minimize" moves it to the upper left
//   corner of its monitor and cuts everything away but a piece of its title bar (the window's region); a click there brings it back. "Close" does the same: a
//   closed window would only make the test fail.
// - A minimized window keeps its size and its page is not scaled, so pictures and pixels of a test are those of any window, and the next window opens minimized
//   too. A scaled page does not give the same pixels to the last dash (the graphics card): that is accepted where the owner resizes or enlarges a window by hand,
//   and "maximize" is not carried over to the next window.
"use strict";

const WM = { MOUSEACTIVATE: 0x0021, NCMOUSEMOVE: 0x00a0, NCLBUTTONDOWN: 0x00a1, NCLBUTTONDBLCLK: 0x00a3, SYSCOMMAND: 0x0112, MOUSEMOVE: 0x0200, LBUTTONDOWN: 0x0201, LBUTTONUP: 0x0202, LBUTTONDBLCLK: 0x0203 };
/** What WM_NCHITTEST calls the buttons of the title bar, and the parts of the frame that move and size the window. */
const HIT = { MINIMIZE: 8, MAXIMIZE: 9, CLOSE: 20 };
const FRAME = [2, 10, 11, 12, 13, 14, 15, 16, 17];
const SC = { MAXIMIZE: 0xf030, RESTORE: 0xf120 };
const MK_LBUTTON = 1;
const STEPS = 256;
const SMALLEST = 0.2;
/** The width of the piece of the title bar that stays of a minimized window. */
const CHIP = 240;
/** How far the mouse goes before a press is a drag, and how long after the first one a second press is a double click. */
const DRAG_FROM = 4;
const DOUBLE_MS = 500;
const BUTTON_SIZE = 24;

/**
 * The largest scale up to `wanted` at which mouse positions survive the way into the page: the position is multiplied by the scale here and by its
 * reciprocal in the browser, in single precision, and at some scales 300 comes back as 300.00003.
 */
function exactScale(wanted) {
  const f = Math.fround;
  const exact = (scale) => {
    const inverse = f(1 / f(scale));
    for (let i = 1; i <= 1024; i++) if (f(f(i * 2.25 * scale) * inverse) !== i * 2.25 || f(f(i * scale) * inverse) !== i) return false;
    return true;
  };
  let step = Math.floor(Math.max(wanted, SMALLEST) * STEPS + 1e-6);
  while (step > 1 && !exact(step / STEPS)) step--;
  return step / STEPS;
}

module.exports = { exactScale };

if (process.versions.electron) install();

function install() {
  const { app, BaseWindow, screen, webContents } = require("electron");
  const { createHash } = require("node:crypto");
  const { mkdirSync, readFileSync, renameSync, writeFileSync } = require("node:fs");
  const { createServer } = require("node:net");
  const { join } = require("node:path");
  const folder = process.env.HALFCUBE_E2E_WINDOW_FOLDER;
  const windows = new Map();
  let connected = false;

  /** What the test process shows from now on: the page at its size, scaled to the window where the owner gave that another size. */
  const tell = (state) => {
    if (!connected || !state.held || state.win.isDestroyed()) return;
    const [width, height] = state.native.getContentSize();
    globalThis.__ownerWindowEvent(JSON.stringify({ id: state.id, width: state.content.width, height: state.content.height, shown: state.resized ? { width, height } : null }));
  };

  /** Keeps the place and size the test knows, before the owner changes the real ones. */
  const remember = (state) => {
    if (state.logical) return;
    state.logical = state.native.getBounds();
    const inner = state.native.getContentBounds();
    state.content = { width: inner.width, height: inner.height };
    state.inset = { x: inner.x - state.logical.x, y: inner.y - state.logical.y, width: state.logical.width - inner.width, height: state.logical.height - inner.height };
    state.minimum = state.native.getMinimumSize();
  };

  /** Has the test process hold the page at its size; resolves when it does. */
  const hold = (state) => {
    remember(state);
    if (!state.held) {
      state.held = new Promise((resolve) => {
        state.isHeld = () => {
          state.ready = true;
          resolve();
        };
      });
      tell(state);
    }
    return state.held;
  };

  const outerAt = (state, scale) => ({ width: Math.round(state.content.width * scale) + state.inset.width, height: Math.round(state.content.height * scale) + state.inset.height });

  const same = (a, b) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

  /**
   * Gives the real window a place and size. At the scale of a monitor (150 %) a window comes out a pixel or two larger than asked, and Windows may convert
   * the first try with the scale of another monitor: what is off is taken into the next try.
   * A call of the test can arrive in the middle of this: Node's inspector runs it while the window is still being set. The newer size then wins, and
   * it is set once more, so the older one cannot undo it.
   */
  const settle = (state, rect) => {
    const turn = (state.turn = (state.turn ?? 0) + 1);
    state.asked = state.settling = rect;
    let ask = rect;
    for (let attempt = 0; attempt < 4; attempt++) {
      state.native.setBounds(ask);
      if (state.turn !== turn) return settle(state, state.asked);
      const got = state.native.getBounds();
      if (same(got, rect)) break;
      ask = { x: ask.x + rect.x - got.x, y: ask.y + rect.y - got.y, width: ask.width + rect.width - got.width, height: ask.height + rect.height - got.height };
    }
    state.settling = null;
  };

  const place = (state, rect) => {
    const now = state.native.getBounds();
    if (same(now, rect)) return;
    const sized = now.width !== rect.width || now.height !== rect.height;
    if (sized) {
      if (!state.resized) state.native.setMinimumSize(1, 1);
      state.resized = true;
    }
    state.moved = true;
    settle(state, rect);
    // Back at the size the test knows it is only a moved window again.
    if (state.resized && rect.width === state.logical.width && rect.height === state.logical.height) {
      state.resized = false;
      state.native.setMinimumSize(...state.minimum);
    }
    if (sized || state.resized) tell(state);
  };

  /** What stays visible of a minimized window, counted from its own upper left corner. */
  const chipOf = (state) => ({ x: 0, y: 0, width: Math.min(CHIP, state.native.getBounds().width), height: state.inset.y });

  /** Cuts a minimized window down to that piece, and gives any other its whole area back. The page behind is drawn and read as before. */
  const cut = (state) => {
    if (state.cut === state.small) return;
    state.cut = state.small;
    state.win.setShape(state.small ? [chipOf(state)] : []);
  };

  /** Where a window lies that the owner made large (as large as fits on its monitor) or small (the upper left corner); several lie beside or below each other. */
  const placeOf = (state) => {
    const { usual } = state;
    const { workArea: a } = screen.getDisplayMatching(usual);
    if (state.small) return { x: a.x, y: a.y + (shift / 32) * (state.inset.y + 8), width: state.logical.width, height: state.logical.height };
    if (state.large) {
      const room = { width: a.width - shift, height: a.height - shift };
      const size = outerAt(state, exactScale(Math.min((room.width - state.inset.width) / state.content.width, (room.height - state.inset.height) / state.content.height)));
      return { ...size, x: a.x + shift + Math.floor((room.width - size.width) / 2), y: a.y + shift };
    }
    return usual.resized ? { x: usual.x, y: usual.y, width: usual.width, height: usual.height } : { x: usual.x, y: usual.y, width: state.logical.width, height: state.logical.height };
  };

  /** Keeps the place and size a window has while it is neither large nor small. */
  const keepUsual = (state) => {
    if (!state.large && !state.small) state.usual = { ...state.native.getBounds(), resized: state.resized };
  };

  const show = async (state, wanted) => {
    await hold(state);
    if (state.win.isDestroyed() || state.win.isMaximized()) return;
    keepUsual(state);
    Object.assign(state, wanted);
    place(state, placeOf(state));
    cut(state);
    cover(state);
    save(state);
  };

  /** A button of the title bar was clicked. */
  const click = (state, hit) => void show(state, hit === HIT.MAXIMIZE ? { large: !state.large } : { small: true });

  /** The edges under a point of the window: how its width and its height follow the mouse there; [0, 0] is the title bar. */
  const edgesAt = (at, { width, height }) => {
    const corner = 24;
    const top = at.y < 6;
    const bottom = at.y >= height - corner;
    const left = at.x < (top || bottom ? corner : 8);
    const right = at.x >= width - (top || bottom ? corner : 8);
    return [left ? -1 : right ? 1 : 0, top ? -1 : bottom ? 1 : 0];
  };

  /** Lays the grip over the title bar (without its buttons) and the edges; under a pressed button it is a field around the mouse that nothing slips out of. */
  const cover = (state) => {
    const { grip, drag } = state;
    if (!grip || grip.isDestroyed() || state.win.isDestroyed()) return;
    if (drag) {
      const { x, y } = screen.getCursorScreenPoint();
      grip.setShape([{ x: 0, y: 0, width: 800, height: 800 }]);
      grip.setBounds({ x: x - 400, y: y - 400, width: 800, height: 800 });
      return;
    }
    const outside = state.native.getBounds();
    const inside = state.native.getContentBounds();
    const { width, height } = outside;
    const title = inside.y - outside.y;
    const side = Math.max(inside.x - outside.x, 4);
    const bottom = Math.max(outside.y + height - inside.y - inside.height, 4);
    grip.setBounds(outside);
    if (state.small) return grip.setShape([chipOf(state)]);
    grip.setShape([
      { x: 0, y: 0, width: Math.max(width - Math.round(title * 4.6), side), height: title },
      { x: 0, y: title, width: side, height: height - title },
      { x: width - side, y: title, width: side, height: height - title },
      { x: 0, y: height - bottom, width, height: bottom },
    ]);
  };

  const follow = (state) => {
    const { drag } = state;
    const cursor = screen.getCursorScreenPoint();
    const dx = cursor.x - drag.cursor.x;
    const dy = cursor.y - drag.cursor.y;
    const [h, v] = drag.edges;
    if (state.small || drag.button || !drag.held || (!drag.rect && Math.max(Math.abs(dx), Math.abs(dy)) < DRAG_FROM)) return cover(state);
    if (state.large) {
      state.large = false;
      // A large window that is pulled away gets its own size back, with the mouse at the same part of its title bar.
      if (h === 0 && v === 0) {
        const { width, height } = placeOf(state);
        drag.start = { x: Math.round(drag.cursor.x - ((drag.cursor.x - drag.start.x) * width) / drag.start.width), y: drag.start.y, width, height };
      }
    }
    if (h === 0 && v === 0) drag.rect = { ...drag.start, x: drag.start.x + dx, y: drag.start.y + dy };
    else if (state.ready) {
      const wide = (drag.start.width - state.inset.width + h * dx) / state.content.width;
      const high = (drag.start.height - state.inset.height + v * dy) / state.content.height;
      const size = outerAt(state, exactScale(h === 0 ? high : v === 0 ? wide : Math.max(wide, high)));
      drag.rect = { ...size, x: h < 0 ? drag.start.x + drag.start.width - size.width : drag.start.x, y: v < 0 ? drag.start.y + drag.start.height - size.height : drag.start.y };
    }
    if (drag.rect) place(state, drag.rect);
    cover(state);
  };

  /** A mouse button went down, on the frame or on one of the buttons of the title bar. */
  const press = (state, button = null) => {
    if (state.drag || state.win.isMaximized()) return;
    void hold(state);
    const start = state.native.getBounds();
    const cursor = screen.getCursorScreenPoint();
    const edges = edgesAt({ x: cursor.x - start.x, y: cursor.y - start.y }, start);
    const { last } = state;
    const now = performance.now();
    state.last = { cursor, now };
    if (!state.small && !button && edges[0] === 0 && edges[1] === 0 && last && now - last.now < DOUBLE_MS && Math.max(Math.abs(cursor.x - last.cursor.x), Math.abs(cursor.y - last.cursor.y)) < DRAG_FROM) {
      state.last = null;
      return click(state, HIT.MAXIMIZE);
    }
    state.drag = { start, cursor, edges, button, rect: null, held: false, timer: setInterval(() => follow(state), 16) };
    // At once, so the window hears when the button is let go, however fast the mouse is.
    cover(state);
  };

  /** `here`: the button was let go where the mouse is now. Otherwise the window stays where it was last seen held. */
  const release = (state, here) => {
    const { drag } = state;
    if (!drag) return;
    clearInterval(drag.timer);
    if (here) {
      drag.held = true;
      follow(state);
    }
    state.drag = null;
    cover(state);
    if (drag.button) {
      // Like the system's buttons: letting go somewhere else calls it off.
      const { x, y } = screen.getCursorScreenPoint();
      if (Math.max(Math.abs(x - drag.cursor.x), Math.abs(y - drag.cursor.y)) < BUTTON_SIZE) click(state, drag.button);
    } else if (state.small) {
      state.last = null;
      void show(state, { small: false });
    } else if (drag.rect) save(state);
  };

  /** WM_MOUSEACTIVATE: the part of the window is in the low word, the message of the button in the high one. */
  const isPress = (lParam) => [WM.LBUTTONDOWN, WM.LBUTTONDBLCLK, WM.NCLBUTTONDOWN, WM.NCLBUTTONDBLCLK].includes(lParam.readUInt16LE(2));

  const addGrip = (state) => {
    const { win } = state;
    const grip = new BaseWindow({ parent: win, type: "toolbar", ...state.native.getBounds(), show: false, frame: false, thickFrame: false, focusable: false, skipTaskbar: true, resizable: false, hasShadow: false, roundedCorners: false, backgroundColor: "#808080", opacity: 0.01 });
    state.grip = grip;
    win.once("closed", () => !grip.isDestroyed() && grip.destroy());
    grip.hookWindowMessage(WM.MOUSEACTIVATE, (_wParam, lParam) => isPress(lParam) && press(state));
    // Comes only if the press was not dropped; the drag has begun then.
    grip.hookWindowMessage(WM.LBUTTONDOWN, () => press(state));
    grip.hookWindowMessage(WM.LBUTTONUP, () => release(state, true));
    grip.hookWindowMessage(WM.MOUSEMOVE, (wParam) => {
      if (!state.drag) void hold(state);
      // Only a movement with the button down moves the window; one without says it was let go where the grip did not hear it.
      else if (wParam.readUInt32LE(0) & MK_LBUTTON) state.drag.held = true;
      else release(state, false);
    });
    for (const event of ["move", "resize", "maximize", "unmaximize"]) win.on(event, () => state.drag ?? cover(state));
    cover(state);
    grip.showInactive();
  };

  // Windows that are open at the same time lie a little beside each other. Each program holds the first free number as the name of a pipe, which
  // Windows takes back however the program ends; the only one that is open always has the first.
  let shift = 0;
  const claim = (slot) => {
    const server = createServer((socket) => socket.destroy());
    server.on("error", () => slot < 15 && claim(slot + 1));
    server.listen(`\\\\.\\pipe\\halfcube-e2e-window-${createHash("sha1").update(folder).digest("hex").slice(0, 12)}-${slot}`, () => {
      shift = 32 * slot;
      server.unref();
    });
  };
  if (folder && process.platform === "win32") claim(0);
  const placeFile = folder ? join(folder, "place.json") : null;

  const factorAt = (rect) => screen.getDisplayMatching(rect).scaleFactor;

  /** Kept as soon as the owner lets go: a test may end the program at any time. In real pixels, and as the program counts, for a run in the same scale. */
  const save = (state) => {
    if (!placeFile || state.win.getParentWindow() !== null) return;
    keepUsual(state);
    const { resized, ...own } = state.usual;
    const real = screen.dipToScreenRect(state.win, own);
    const beside = (r) => ({ x: r.x - shift, y: r.y - shift, width: r.width, height: r.height });
    try {
      mkdirSync(folder, { recursive: true });
      writeFileSync(`${placeFile}.${process.pid}`, JSON.stringify({ ...beside(real), resized, small: state.small, own: beside(own), factor: factorAt(own) }));
      renameSync(`${placeFile}.${process.pid}`, placeFile);
    } catch {
      // Only the place of the next window is lost.
    }
  };

  const isRect = (r) => [r?.x, r?.y, r?.width, r?.height].every(Number.isInteger) && r.width >= 100 && r.height >= 80;

  /** Where the owner left the last window (and whether minimized), or null: he never moved one, or its title bar is not on a monitor any more. */
  const kept = (state) => {
    if (!placeFile || state.win.getParentWindow() !== null) return null;
    let last;
    try {
      last = JSON.parse(readFileSync(placeFile, "utf8"));
    } catch {
      return null;
    }
    if (!isRect(last)) return null;
    const rect = isRect(last.own) && factorAt(last.own) === last.factor ? { ...last.own } : screen.screenToDipRect(null, { x: last.x, y: last.y, width: last.width, height: last.height });
    rect.x += shift;
    rect.y += shift;
    if (!last.resized) {
      const { width, height } = state.native.getBounds();
      Object.assign(rect, { width, height });
    }
    const grab = { x: rect.x + rect.width / 2, y: rect.y + 10 };
    const reachable = screen.getAllDisplays().some(({ workArea: a }) => grab.x >= a.x && grab.x < a.x + a.width && grab.y >= a.y && grab.y < a.y + a.height);
    return reachable ? { rect, resized: last.resized === true, small: last.small === true } : null;
  };

  app.on("browser-window-created", (_event, win) => {
    if (process.platform !== "win32") return;
    const native = {};
    for (const name of ["getBounds", "getContentBounds", "getNormalBounds", "getSize", "getContentSize", "getPosition", "getMinimumSize", "setMinimumSize", "setBounds", "setSize", "setContentSize", "setContentBounds", "setPosition", "center", "showInactive"]) native[name] = win[name].bind(win);
    const state = { win, id: win.webContents.id, native, held: null, ready: false, moved: false, resized: false, large: false, small: false, cut: false, usual: null, drag: null, last: null, grip: null };
    windows.set(state.id, state);
    win.once("closed", () => {
      clearInterval(state.drag?.timer);
      windows.delete(state.id);
    });

    // What the program and the test ask: the place and size they know.
    const logicalBounds = () => (state.moved || state.resized ? { ...state.logical } : native.getBounds());
    const logicalContent = () => (state.moved || state.resized ? { x: state.logical.x + state.inset.x, y: state.logical.y + state.inset.y, ...state.content } : native.getContentBounds());
    win.getBounds = logicalBounds;
    win.getNormalBounds = () => (state.moved || state.resized ? logicalBounds() : native.getNormalBounds());
    win.getSize = () => [logicalBounds().width, logicalBounds().height];
    win.getPosition = () => [logicalBounds().x, logicalBounds().y];
    win.getContentBounds = logicalContent;
    win.getContentSize = () => [logicalContent().width, logicalContent().height];

    // What they set: only the logical place and size where the owner has changed the real ones.
    const change = (name, wanted) => {
      win[name] = (...args) => {
        if (!state.logical) return native[name](...args);
        const before = logicalBounds();
        if (!state.moved && !state.resized) {
          native[name](...args);
          state.logical = native.getBounds();
        } else {
          const rect = { ...before, ...wanted(...args) };
          state.logical = { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.max(Math.round(rect.width), state.minimum[0]), height: Math.max(Math.round(rect.height), state.minimum[1]) };
        }
        const now = state.logical;
        state.content = { width: now.width - state.inset.width, height: now.height - state.inset.height };
        const sized = now.width !== before.width || now.height !== before.height;
        if (state.moved && !state.resized && sized) settle(state, { ...(state.settling ?? native.getBounds()), width: now.width, height: now.height });
        if (sized) tell(state);
        if (state.moved || state.resized) {
          if (now.x !== before.x || now.y !== before.y) win.emit("move");
          if (sized) win.emit("resize");
        }
      };
    };
    const outer = (width, height) => ({ width: width + state.inset.width, height: height + state.inset.height });
    change("setBounds", (rect) => rect);
    change("setSize", (width, height) => ({ width, height }));
    change("setPosition", (x, y) => ({ x, y }));
    change("setContentSize", outer);
    change("setContentBounds", (r) => ({ x: r.x - state.inset.x, y: r.y - state.inset.y, ...outer(r.width, r.height) }));
    change("center", () => {
      const { workArea: a } = screen.getDisplayMatching(state.logical);
      return { x: a.x + (a.width - state.logical.width) / 2, y: a.y + (a.height - state.logical.height) / 2 };
    });

    win.once("show", () => {
      state.shownAt = native.getBounds();
      addGrip(state);
    });
    win.hookWindowMessage(WM.MOUSEACTIVATE, (_wParam, lParam) => {
      const hit = lParam.readUInt16LE(0);
      if (!isPress(lParam)) return;
      if (Object.values(HIT).includes(hit)) press(state, hit);
      // The grip leaves more than the buttons free; in a narrow window that is a good part of the title bar.
      else if (FRAME.includes(hit)) press(state);
    });
    // Maximized by the system (its menu, the program itself), a window shows its page as large as fits.
    const fit = () => {
      if (win.isDestroyed() || win.isMinimized()) return;
      const [width, height] = native.getContentSize();
      if (!state.resized && width === state.content.width && height === state.content.height) return;
      state.resized = true;
      tell(state);
    };
    win.hookWindowMessage(WM.NCMOUSEMOVE, () => void hold(state));
    win.hookWindowMessage(WM.SYSCOMMAND, (wParam) => {
      const kind = wParam.readUInt32LE(0) & 0xfff0;
      if (kind === SC.MAXIMIZE || kind === SC.RESTORE) void hold(state).then(() => setTimeout(fit, 50));
    });

    // The next window opens where the owner left the last one. A window of another size waits for the test process, so the page never sees it.
    win.showInactive = () => {
      win.showInactive = native.showInactive;
      const usual = native.getBounds();
      const last = kept(state);
      const rect = last?.rect ?? { ...usual, x: usual.x + shift, y: usual.y + shift };
      if (state.win.getParentWindow() !== null || (!last && shift === 0)) return native.showInactive();
      remember(state);
      state.usual = { ...rect, resized: last?.resized ?? false };
      state.small = last?.small ?? false;
      const at = placeOf(state);
      if (at.width === usual.width && at.height === usual.height) {
        place(state, at);
        cut(state);
        return native.showInactive();
      }
      state.show = async () => {
        state.show = null;
        await hold(state);
        if (win.isDestroyed()) return;
        place(state, at);
        cut(state);
        native.showInactive();
      };
      if (connected) void state.show();
    };
  });

  // The test process calls these through the inspector.
  globalThis.__ownerWindow = {
    connect() {
      connected = true;
      for (const state of windows.values()) {
        tell(state);
        if (state.show) void state.show();
      }
    },
    held: (id) => windows.get(id)?.isHeld?.(),
    /** Where a window was when it appeared (for the test of this file). */
    shownAt: (id) => windows.get(id)?.shownAt ?? null,
    idOf: (target) => webContents.fromDevToolsTargetId(target)?.id ?? null,
  };
}
