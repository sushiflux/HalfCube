// Two things must never take the same click in the 3D view (steps/use-step-commands.ts): what is chosen for an analysis ends a tool that only reads, and a
// command with input to lose stays and is confirmed or cancelled first.
import { describe, expect, it, vi } from "vitest";
import { holdsWindow, makeWay } from "../../../app/src/steps/use-step-commands.ts";

const command = (active: boolean, readsOnly?: boolean) => {
  const c = { on: active, isActive: () => c.on, cancel: vi.fn<() => void>(() => void (c.on = false)), ...(readsOnly === undefined ? {} : { readsOnly }) };
  return c;
};

describe("making way for clicks that are meant for something else", () => {
  it("ends a tool that only reads, and leaves what does not run alone", () => {
    const measure = command(true, true), extrude = command(false);
    expect(makeWay([extrude, measure])).toBe(true);
    expect(measure.on).toBe(false);
    expect(extrude.cancel).not.toHaveBeenCalled();
  });

  it("does not end a command whose input would be lost", () => {
    const extrude = command(true);
    expect(makeWay([extrude, command(false, true)])).toBe(false);
    expect(extrude.on).toBe(true);
    expect(extrude.cancel).not.toHaveBeenCalled();
  });

  it("is free when nothing runs", () => expect(makeWay([command(false), command(false, true)])).toBe(true));
});

it("a tool that only reads does not hold up undo and the unit of the document; every other command does", () => {
  expect(holdsWindow([command(true, true)])).toBe(false);
  expect(holdsWindow([command(false), command(true)])).toBe(true);
});
