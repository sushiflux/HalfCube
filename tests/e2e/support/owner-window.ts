// The test process's half of owner-window-main.cjs: while the owner moves and resizes a window of the run by hand, its page keeps its size, and what
// the test sends and reads stays the same. The page is held with the device emulation of the browser (its size, plus a scale that only the
// display has). The browser keeps that state per DevTools session, so there must be one holder: Playwright's own session of the page,
// whose screenshots already allow for a scale. This needs Playwright's inner session objects; an unknown shape ends the start of the program with an error.
// Until the owner touches a window every command passes through unchanged.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import type { ElectronApplication } from "@playwright/test";

type Params = Record<string, unknown>;
type Send = (this: Session, method: string, params?: Params) => Promise<unknown>;
interface Session {
  _connection: object;
  _sessionId: string;
  send: (method: string, params?: Params) => Promise<unknown>;
  on(event: string, listener: (params: { name: string; payload: string }) => void): void;
}
interface PageImpl {
  delegate: { _targetId: string; _mainFrameSession: { _client: Session } };
}
interface AppImpl {
  _nodeSession: Session;
}

export const mainProcessHalf = fileURLToPath(new URL("./owner-window-main.cjs", import.meta.url));
const { exactScale } = createRequire(import.meta.url)(mainProcessHalf) as { exactScale: (wanted: number) => number };

/** What the main process says about a window: the size of its page as the test knows it, and the real size when the owner has changed it. */
interface WindowState {
  id: number;
  width: number;
  height: number;
  shown: { width: number; height: number } | null;
}

/** One page: what the test set for it, and how it is held once the owner has touched its window. */
interface Held {
  main: Session;
  /** The size a test set (page.setViewportSize, Emulation.setDeviceMetricsOverride) and the session it used. */
  override: { by: Session; params: Params; sizeOnly?: boolean } | null;
  window: WindowState | null;
  scale: number;
  /** The device scale factor it is held with. */
  factor: unknown;
  /** Where the test left the mouse, as the test counts. */
  mouse: Params | null;
  /** Input, screenshots and changes of the scale take turns: an event must arrive at the scale it was computed for. */
  turn: Promise<unknown>;
  applying: boolean;
}

const SET = "Emulation.setDeviceMetricsOverride";
const CLEAR = "Emulation.clearDeviceMetricsOverride";
const watched = new WeakMap<object, OwnerWindows>();
let original: Send | undefined;

/** Every DevTools command of Playwright and of the tests goes through here. */
function interceptSessions(session: Session): void {
  if (original) return;
  const prototype = Object.getPrototypeOf(session) as { send: Send };
  const send = prototype.send;
  original = send;
  prototype.send = function (this: Session, method, params) {
    const owner = watched.get(this._connection);
    return owner ? owner.send(this, method, params) : send.call(this, method, params);
  };
}

const raw = <T = unknown>(session: Session, method: string, params?: Params): Promise<T> => original!.call(session, method, params) as Promise<T>;

class OwnerWindows {
  private readonly node: Session;
  /** By the id of the browser's target. */
  private readonly pages = new Map<string, Held>();
  /** Sessions a test opened itself: session id to target id. */
  private readonly opened = new Map<string, string>();

  constructor(node: Session) {
    this.node = node;
  }

  add(page: PageImpl): void {
    const { _targetId: target, _mainFrameSession: frame } = page.delegate;
    if (!this.pages.has(target)) this.pages.set(target, { main: frame._client, override: null, window: null, scale: 1, factor: 0, mouse: null, turn: Promise.resolve(), applying: false });
  }

  async connect(): Promise<void> {
    this.node.on("Runtime.bindingCalled", ({ name, payload }) => {
      // A window that closes meanwhile ends its session: nothing is left to show.
      if (name === "__ownerWindowEvent") void this.changed(JSON.parse(payload) as WindowState).catch(() => undefined);
    });
    await raw(this.node, "Runtime.addBinding", { name: "__ownerWindowEvent" });
    await this.inMain("connect()");
  }

  private async inMain<T>(call: string): Promise<T> {
    const answer = await raw<{ result: { value: T }; exceptionDetails?: { exception?: { description?: string } } }>(this.node, "Runtime.evaluate", { expression: `__ownerWindow.${call}`, returnByValue: true });
    if (answer.exceptionDetails) throw new Error(`owner-window-main.cjs: ${answer.exceptionDetails.exception?.description ?? "failed"}`);
    return answer.result.value;
  }

  private async changed(state: WindowState): Promise<void> {
    let held = [...this.pages.values()].find((page) => page.window?.id === state.id);
    if (!held)
      for (const [target, page] of this.pages) if (page.window === null && (await this.inMain<number | null>(`idOf(${JSON.stringify(target)})`)) === state.id) held = page;
    if (!held) return;
    held.window = state;
    // Many changes while the window is dragged: the newest one is shown when its turn comes.
    if (held.applying) return;
    held.applying = true;
    await this.inTurn(held, () => {
      held.applying = false;
      return this.show(held);
    });
    await this.inMain(`held(${state.id})`);
  }

  private inTurn<T>(page: Held, work: () => Promise<T>): Promise<T> {
    const result = page.turn.then(work);
    page.turn = result.catch(() => undefined);
    return result;
  }

  private metrics(page: Held): Params {
    const { width, height } = page.window!;
    const { params, sizeOnly } = page.override ?? {};
    const set = sizeOnly ? { width: params?.width, height: params?.height } : params;
    return { deviceScaleFactor: 0, mobile: false, ...set, width: Number(set?.width) || width, height: Number(set?.height) || height };
  }

  /** Holds the page at its size, shown as large as fits into the window. */
  private async show(page: Held, unscaled = false): Promise<void> {
    const metrics = this.metrics(page);
    const shown = unscaled ? null : page.window!.shown;
    const before = page.scale;
    page.scale = shown ? exactScale(Math.min(shown.width / Number(metrics.width), shown.height / Number(metrics.height))) : 1;
    const held = { ...metrics, scale: page.scale, dontSetVisibleSize: true };
    // A new device scale factor alone tells a page that is already held nothing (no "resize", no change of a media query). With a size that is one pixel off for
    // a moment, between two frames, it learns of it once, as it does in an untouched window.
    const sizes = page.factor === metrics.deviceScaleFactor ? [0] : [1, 0];
    page.factor = metrics.deviceScaleFactor;
    await Promise.all([...sizes.map((off) => raw(page.main, SET, { ...held, width: Number(metrics.width) + off })), this.putMouseBack(page, before)]);
    // The browser's own area fills the window; for a picture it has the size of the page, so it is drawn in the same tiles as in an untouched window.
    const area = unscaled ? metrics : (page.window!.shown ?? page.window!);
    await raw(page.main, "Emulation.setVisibleSize", { width: Number(area.width), height: Number(area.height) });
    // Two frames later the page works with it, input included. A page that draws no frames now is not waited for.
    const frames = raw(page.main, "Runtime.evaluate", { expression: "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(0))))", awaitPromise: true }).catch(() => undefined);
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([frames, new Promise((resolve) => (timer = setTimeout(resolve, 300)))]);
    clearTimeout(timer);
    await this.putMouseBack(page, before);
  }

  /** The browser keeps the mouse where it was on the display: at another scale that is another place of the page, and something else would light up under it. */
  private async putMouseBack(page: Held, before: number): Promise<void> {
    if (page.mouse && page.scale !== before) await raw(page.main, "Input.dispatchMouseEvent", scaled(page.mouse, page.scale));
  }

  async send(session: Session, method: string, params: Params = {}): Promise<unknown> {
    if (method === "Target.attachToTarget") {
      const answer = await raw<{ sessionId: string }>(session, method, params);
      this.opened.set(answer.sessionId, String(params.targetId));
      return answer;
    }
    if (method === "Target.detachFromTarget") return this.detach(session, params);
    const page = this.pageOf(session);
    if (!page) return raw(session, method, params);
    // What is put back after a change of the scale is an input the page can tell (a pointermove): only where the test left the mouse in this very document,
    // with the keys held now. Put back into the next one it would light up what nothing pointed at, and with old keys it would let go of a held Alt.
    if (method === "Page.navigate" || method === "Page.reload") page.mouse = null;
    if (method === "Input.dispatchKeyEvent" && page.mouse) page.mouse.modifiers = params.modifiers ?? 0;
    if (method === SET || method === CLEAR) {
      page.override = method === SET ? { by: session, params: { ...params } } : null;
      if (!page.window) return raw(session, method, params);
      await this.inTurn(page, () => this.show(page));
      return {};
    }
    if (method === "Input.dispatchMouseEvent") {
      const { x, y, modifiers, button, buttons } = params;
      page.mouse = { type: "mouseMoved", x, y, modifiers, buttons: buttons ?? 0, button: buttons ? button : "none" };
    }
    if (!page.window) return raw(session, method, params);
    if (method === "Page.captureScreenshot") return this.inTurn(page, () => this.capture(page, session, params));
    if (/^Input\.dispatch(Mouse|Drag|Touch)Event$/.test(method)) return this.inTurn(page, () => raw(session, method, scaled(params, page.scale)));
    return raw(session, method, params);
  }

  private pageOf(session: Session): Held | undefined {
    const target = this.opened.get(session._sessionId);
    if (target !== undefined) return this.pages.get(target);
    return [...this.pages.values()].find((page) => page.main === session);
  }

  /** The browser drops what a session set when it goes. Held pages keep the session open instead, so their real size never shows through. */
  private async detach(session: Session, params: Params): Promise<unknown> {
    const page = this.pages.get(this.opened.get(String(params.sessionId)) ?? "");
    if (!page || page.override?.by._sessionId !== params.sessionId) return raw(session, "Target.detachFromTarget", params);
    page.override = null;
    if (!page.window) return raw(session, "Target.detachFromTarget", params);
    await this.inTurn(page, () => this.show(page));
    return {};
  }

  /** Takes every picture through the session that holds the page: it knows the scale and leaves it out. */
  private async capture(page: Held, session: Session, params: Params): Promise<unknown> {
    // What a test set in a session of its own Playwright's session does not know: the browser takes its picture without it, and afterwards only the size is
    // left of it, until the test's session takes a picture itself.
    const { override } = page;
    const sizeOnly = override !== null && session === page.main && override.by !== session;
    const other = override !== null && sizeOnly !== (override.sizeOnly ?? false);
    if (other) override.sizeOnly = sizeOnly;
    // Text and symbols drawn for a scaled display would come out blurred: the page is drawn at its own size first.
    const scaledNow = page.scale !== 1;
    if (other || scaledNow) await this.show(page, true);
    try {
      return await raw(page.main, "Page.captureScreenshot", params);
    } finally {
      if (page.window!.shown) await this.show(page);
    }
  }
}

/** Positions and wheel steps of an input event at the scale the page is shown at. */
function scaled(params: Params, scale: number): Params {
  const result = { ...params };
  for (const key of ["x", "y", "deltaX", "deltaY"]) if (typeof result[key] === "number") result[key] *= scale;
  if (Array.isArray(params.touchPoints)) result.touchPoints = (params.touchPoints as Params[]).map((point) => scaled(point, scale));
  return result;
}

/** Connects the two halves for a program that was started with `-r mainProcessHalf`. */
export async function letOwnerMoveWindows(app: ElectronApplication): Promise<void> {
  const { toImpl } = (app as unknown as { _connection: { toImpl?: (object: unknown) => unknown } })._connection;
  const node = (toImpl?.(app) as AppImpl | undefined)?._nodeSession;
  const page = toImpl?.(await app.firstWindow()) as PageImpl | undefined;
  const session = page?.delegate._mainFrameSession._client;
  if (!toImpl || !node || !session?._connection || !page?.delegate._targetId) throw new Error("Playwright's inner objects have changed; adapt tests/e2e/support/owner-window.ts.");
  interceptSessions(session);
  const owner = new OwnerWindows(node);
  watched.set(session._connection, owner);
  app.on("window", (opened) => owner.add(toImpl(opened) as PageImpl));
  for (const opened of app.windows()) owner.add(toImpl(opened) as PageImpl);
  await owner.connect();
}
