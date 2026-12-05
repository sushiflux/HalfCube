// Hang guard: strikes per content fingerprint, the threshold, and the fingerprint itself.
import { describe, expect, it } from "vitest";
import { fingerprint, HANG_GUARD_THRESHOLD, HangGuard } from "../../../app/src/engine/hang-guard.ts";

const cause = (message: string) => ({ kind: "hang" as const, userCancelled: false, message });

describe("HangGuard", () => {
  it("starts empty and locks a fingerprint at the second strike", () => {
    const guard = new HangGuard();
    expect(HANG_GUARD_THRESHOLD).toBe(2);
    expect(guard.empty).toBe(true);
    expect(guard.strike("a", "model.sync", cause("first")).strikes).toBe(1);
    expect(guard.empty).toBe(false);
    expect(guard.locked("a")).toBeUndefined();
    const record = guard.strike("a", "model.sync", { kind: "exit", userCancelled: true, message: "second" });
    expect(record).toEqual({
      fingerprint: "a",
      type: "model.sync",
      strikes: 2,
      causes: [cause("first"), { kind: "exit", userCancelled: true, message: "second" }],
    });
    expect(guard.locked("a")).toEqual(record);
    expect(guard.locked("b")).toBeUndefined();
    expect(guard.strikes("a")).toBe(2);
    expect(guard.strikes("b")).toBe(0);
  });

  it("keeps fingerprints apart", () => {
    const guard = new HangGuard();
    guard.strike("a", "model.sync", cause("1"));
    guard.strike("b", "model.sync", cause("2"));
    expect(guard.locked("a")).toBeUndefined();
    expect(guard.locked("b")).toBeUndefined();
  });

  it("notes the cause of a stop the user asked for without counting a strike, and the guard stays empty", () => {
    const guard = new HangGuard();
    const user = { kind: "hang" as const, userCancelled: true, message: "did not stop after the cancel" };
    const noted = guard.note("a", "model.sync", user);
    expect(noted).toEqual({ fingerprint: "a", type: "model.sync", strikes: 0, causes: [user] });
    expect(guard.empty).toBe(true);
    expect(guard.strikes("a")).toBe(0);
    expect(guard.locked("a")).toBeUndefined();
    // Any number of such stops never locks the content.
    for (let i = 0; i < 5; i++) guard.note("a", "model.sync", user);
    expect(guard.locked("a")).toBeUndefined();
    // A stop nobody asked for counts as before, and the earlier causes stay in the record for the report.
    const first = guard.strike("a", "model.sync", cause("own"));
    expect(first.strikes).toBe(1);
    expect(first.causes).toHaveLength(7);
    expect(guard.empty).toBe(false);
    expect(guard.locked("a")).toBeUndefined();
    expect(guard.strike("a", "model.sync", cause("again")).strikes).toBe(2);
    expect(guard.locked("a")).toBeDefined();
  });

  it("takes another threshold", () => {
    const guard = new HangGuard(1);
    guard.strike("a", "sketch.solve", cause("1"));
    expect(guard.locked("a")?.strikes).toBe(1);
  });
});

describe("fingerprint", () => {
  it("is stable, 16 hex digits, and ignores only id and revision", () => {
    const base = { type: "sketch.solve", sketch: { lines: [1, 2] } };
    expect(fingerprint(base)).toBe(fingerprint({ ...base }));
    expect(fingerprint(base)).toBe(fingerprint({ ...base, id: 4 }));
    expect(fingerprint({ ...base, revision: 2 })).toBe(fingerprint({ ...base, revision: 3 }));
    expect(fingerprint(base)).not.toBe(fingerprint({ ...base, sketch: { lines: [2, 1] } }));
    expect(fingerprint(base)).toMatch(/^[0-9a-f]{16}$/);
  });

  it("tells characters beyond Latin-1 apart and hashes the payload", () => {
    expect(fingerprint({ type: "x", name: "ā" })).not.toBe(fingerprint({ type: "x", name: "ȁ" }));
    const empty = fingerprint({ type: "x" }, new ArrayBuffer(0));
    expect(empty).toBe(fingerprint({ type: "x" }));
    expect(fingerprint({ type: "x" }, new Uint8Array([0]).buffer)).not.toBe(empty);
  });
});
