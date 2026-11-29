// The close guard (desktop/src/files/close-guard.ts): the page is asked before a window closes, and a plain close never hangs.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLOSE_ACK_TIMEOUT_MS, CLOSE_ANSWER_TIMEOUT_MS, CloseGuard, type GuardTarget } from "../../../desktop/src/files/close-guard.ts";
import { IPC_FILES_CLOSE_QUERY } from "../../../app/src/files/types.ts";

function setup() {
  const sent: Array<{ channel: string; requestId: string }> = [];
  const state = { destroyed: false, gone: false, contentsDestroyed: false, sendFails: false };
  const closes: number[] = [];
  const target: GuardTarget = {
    id: 5,
    close: () => closes.push(1),
    isDestroyed: () => state.destroyed,
    webContents: {
      id: 9,
      isDestroyed: () => state.contentsDestroyed,
      isGone: () => state.gone,
      send: (channel, requestId) => {
        if (state.sendFails) throw new Error("Object has been destroyed");
        sent.push({ channel, requestId });
      },
    },
  };
  const logs: string[] = [];
  let next = 0;
  const keeps: number[] = [];
  const guard = new CloseGuard({ log: (line) => logs.push(line), newRequestId: () => `r${++next}`, onKeepBackups: (id) => keeps.push(id) });
  const prevented: number[] = [];
  const closeEvent = () => guard.onWindowClose(target, () => prevented.push(1));
  return { guard, target, sent, state, closes, logs, prevented, closeEvent, keeps };
}

describe("close guard", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("holds the close back and asks the page", () => {
    const ctx = setup();
    ctx.closeEvent();
    expect(ctx.prevented).toHaveLength(1);
    expect(ctx.sent).toEqual([{ channel: IPC_FILES_CLOSE_QUERY, requestId: "r1" }]);
    expect(ctx.closes).toHaveLength(0);
  });

  it("closes the window when the page allows, and that close passes without a second question", () => {
    const ctx = setup();
    ctx.closeEvent();
    ctx.guard.onAck(9, "r1");
    ctx.guard.onAnswer(9, "r1", true);
    expect(ctx.closes).toHaveLength(1);
    ctx.closeEvent(); // the close the guard itself triggered
    expect(ctx.prevented).toHaveLength(1);
    expect(ctx.sent).toHaveLength(1);
  });

  it("keeps the window open when the page denies, and asks again at the next close", () => {
    const ctx = setup();
    ctx.closeEvent();
    ctx.guard.onAck(9, "r1");
    ctx.guard.onAnswer(9, "r1", false);
    expect(ctx.closes).toHaveLength(0);
    ctx.closeEvent();
    expect(ctx.sent.map((s) => s.requestId)).toEqual(["r1", "r2"]);
    vi.advanceTimersByTime(10 * CLOSE_ACK_TIMEOUT_MS);
  });

  it("closes anyway when the page does not pick the question up in time", () => {
    const ctx = setup();
    ctx.closeEvent();
    vi.advanceTimersByTime(CLOSE_ACK_TIMEOUT_MS - 1);
    expect(ctx.closes).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(ctx.closes).toHaveLength(1);
    expect(ctx.logs).toHaveLength(1);
    ctx.closeEvent();
    expect(ctx.prevented).toHaveLength(1);
  });

  it("waits a long time once the page acknowledged (the user is deciding)", () => {
    const ctx = setup();
    ctx.closeEvent();
    ctx.guard.onAck(9, "r1");
    vi.advanceTimersByTime(CLOSE_ANSWER_TIMEOUT_MS - 1);
    expect(ctx.closes).toHaveLength(0);
    ctx.guard.onAnswer(9, "r1", true);
    expect(ctx.closes).toHaveLength(1);
  });

  it("the fallback timer drops an acknowledged question without closing, and the next close asks again", () => {
    const ctx = setup();
    ctx.closeEvent();
    ctx.guard.onAck(9, "r1");
    vi.advanceTimersByTime(CLOSE_ANSWER_TIMEOUT_MS);
    expect(ctx.closes).toHaveLength(0);
    expect(ctx.logs).toHaveLength(1);
    ctx.guard.onAnswer(9, "r1", true); // a late answer to the dropped question is ignored
    expect(ctx.closes).toHaveLength(0);
    ctx.closeEvent();
    expect(ctx.sent.map((s) => s.requestId)).toEqual(["r1", "r2"]);
    expect(ctx.prevented).toHaveLength(2);
  });

  it("dropping after a navigation or a hang frees the close button without closing the window", () => {
    const ctx = setup();
    ctx.closeEvent();
    ctx.guard.onAck(9, "r1");
    ctx.guard.drop(5);
    expect(ctx.closes).toHaveLength(0);
    vi.advanceTimersByTime(CLOSE_ANSWER_TIMEOUT_MS * 2); // the timers are gone too
    expect(ctx.closes).toHaveLength(0);
    ctx.closeEvent(); // a second click is a new question, not "keep waiting"
    expect(ctx.sent.map((s) => s.requestId)).toEqual(["r1", "r2"]);
  });

  it("dropping before the ack clears the ack timer, and dropping with nothing pending does nothing", () => {
    const ctx = setup();
    ctx.guard.drop(5);
    ctx.closeEvent();
    ctx.guard.drop(5);
    vi.advanceTimersByTime(CLOSE_ACK_TIMEOUT_MS * 2);
    expect(ctx.closes).toHaveLength(0);
  });

  it("a second click on close while the page decides sends no second question and does not close", () => {
    const ctx = setup();
    ctx.closeEvent();
    ctx.guard.onAck(9, "r1");
    ctx.closeEvent();
    expect(ctx.sent).toHaveLength(1);
    expect(ctx.prevented).toHaveLength(2);
    expect(ctx.closes).toHaveLength(0);
  });

  it("ignores answers with a wrong request id or from another window's page", () => {
    const ctx = setup();
    ctx.closeEvent();
    ctx.guard.onAnswer(9, "other", true);
    ctx.guard.onAnswer(10, "r1", true);
    ctx.guard.onAck(10, "r1");
    expect(ctx.closes).toHaveLength(0);
    vi.advanceTimersByTime(CLOSE_ACK_TIMEOUT_MS); // the foreign ack did not stop the timeout
    expect(ctx.closes).toHaveLength(1);
  });

  it("does not ask a page whose process is gone or whose contents are destroyed", () => {
    const ctx = setup();
    ctx.state.gone = true;
    ctx.closeEvent();
    expect(ctx.prevented).toHaveLength(0);
    expect(ctx.sent).toHaveLength(0);
    ctx.state.gone = false;
    ctx.state.contentsDestroyed = true;
    ctx.closeEvent();
    expect(ctx.prevented).toHaveLength(0);
  });

  it("closes at once when the question cannot be sent", () => {
    const ctx = setup();
    ctx.state.sendFails = true;
    ctx.closeEvent();
    expect(ctx.closes).toHaveLength(1);
    expect(ctx.logs[0]).toContain("Object has been destroyed");
  });

  it("closes when the page's process dies during the question", () => {
    const ctx = setup();
    ctx.closeEvent();
    ctx.guard.onAck(9, "r1");
    ctx.guard.abandon(5);
    expect(ctx.closes).toHaveLength(1);
  });

  it("never vetoes once the program quits (the updater's restart calls app.quit())", () => {
    const ctx = setup();
    ctx.guard.onBeforeQuit();
    ctx.closeEvent();
    expect(ctx.prevented).toHaveLength(0);
    expect(ctx.sent).toHaveLength(0);
  });

  it("a question that is open when the program quits is answered with allow", () => {
    const ctx = setup();
    ctx.closeEvent();
    ctx.guard.onAck(9, "r1");
    ctx.guard.onBeforeQuit();
    expect(ctx.closes).toHaveLength(1);
  });

  it("does not close a window that is destroyed in the meantime", () => {
    const ctx = setup();
    ctx.closeEvent();
    ctx.state.destroyed = true;
    ctx.guard.onAnswer(9, "r1", true);
    expect(ctx.closes).toHaveLength(0);
  });

  // The autosave entries of a window survive a close nobody decided about (finding 1 of review 1.1): the guard says so before closing.
  describe("keeping the backups", () => {
    it("reports a page that is gone when the window closes (renderer crash)", () => {
      const ctx = setup();
      ctx.state.gone = true;
      ctx.closeEvent();
      expect(ctx.keeps).toEqual([9]);
    });

    it("reports a page that did not pick the question up in time", () => {
      const ctx = setup();
      ctx.closeEvent();
      vi.advanceTimersByTime(CLOSE_ACK_TIMEOUT_MS);
      expect(ctx.closes).toHaveLength(1);
      expect(ctx.keeps).toEqual([9]);
    });

    it("reports a question that could not be sent", () => {
      const ctx = setup();
      ctx.state.sendFails = true;
      ctx.closeEvent();
      expect(ctx.keeps).toEqual([9]);
    });

    it("reports a page whose process died during the question", () => {
      const ctx = setup();
      ctx.closeEvent();
      ctx.guard.onAck(9, "r1");
      ctx.guard.abandon(5);
      expect(ctx.keeps).toEqual([9]);
    });

    it("reports an answer that says nobody decided (no handler, crashed page), before the window closes", () => {
      const ctx = setup();
      const order: string[] = [];
      const guard = new CloseGuard({
        log: () => undefined,
        newRequestId: () => "r1",
        onKeepBackups: () => order.push("keep"),
      });
      const target = { ...ctx.target, close: () => order.push("close") };
      guard.onWindowClose(target, () => undefined);
      guard.onAnswer(9, "r1", true, true);
      expect(order).toEqual(["keep", "close"]);
    });

    it("does not report a close the page decided (Save, Discard) nor a denied one", () => {
      const ctx = setup();
      ctx.closeEvent();
      ctx.guard.onAck(9, "r1");
      ctx.guard.onAnswer(9, "r1", true);
      expect(ctx.closes).toHaveLength(1);
      expect(ctx.keeps).toEqual([]);
      const denied = setup();
      denied.closeEvent();
      denied.guard.onAnswer(9, "r1", false, true);
      expect(denied.closes).toHaveLength(0);
      expect(denied.keeps).toEqual([]);
    });

    it("does not report a close during app.quit() (the update warning asked the user)", () => {
      const ctx = setup();
      ctx.closeEvent();
      ctx.guard.onAck(9, "r1");
      ctx.guard.onBeforeQuit();
      expect(ctx.closes).toHaveLength(1);
      expect(ctx.keeps).toEqual([]);
    });
  });

  it("forget drops the pending question and its timer", () => {
    const ctx = setup();
    ctx.closeEvent();
    ctx.guard.forget(5);
    vi.advanceTimersByTime(CLOSE_ACK_TIMEOUT_MS * 2);
    expect(ctx.closes).toHaveLength(0);
    ctx.guard.onAnswer(9, "r1", true);
    expect(ctx.closes).toHaveLength(0);
  });
});
