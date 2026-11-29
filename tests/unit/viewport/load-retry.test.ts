// The one-time automatic reload guard: once per session, never a loop, and safe without storage.
import { describe, expect, it } from "vitest";
import { claimAutoReload, clearAutoReload } from "../../../app/src/viewport/load-retry.ts";

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe("claimAutoReload", () => {
  it("allows exactly one reload until the view started", () => {
    const store = memory();
    expect(claimAutoReload(store)).toBe(true);
    expect(claimAutoReload(store)).toBe(false);
    clearAutoReload(store);
    expect(claimAutoReload(store)).toBe(true);
  });

  it("never reloads when storage throws", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    expect(claimAutoReload(broken)).toBe(false);
    expect(() => clearAutoReload(broken)).not.toThrow();
  });
});
