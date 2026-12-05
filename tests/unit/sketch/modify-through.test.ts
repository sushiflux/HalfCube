// What a modifying tool uses of the tool context: modifyThrough (one modification as one edit of the editor) and curveOpsThrough (what the engine
// says about the sketch, asked before the click).
import { describe, expect, it } from "vitest";
import type { CurveOp } from "../../../app/src/engine/generated/protocol.ts";
import type { EditOutcome, SketchEditor } from "../../../app/src/model/index.ts";
import { curveOpsThrough, modifyThrough, type ToolContext } from "../../../app/src/screens/sketch/tool.ts";

const contextOf = (editor: unknown): ToolContext => ({ editor: editor as SketchEditor }) as unknown as ToolContext;

describe("modifyThrough", () => {
  it("hands the modification to the editor and returns its outcome", async () => {
    const calls: unknown[][] = [];
    const editor = {
      modify: (...args: unknown[]): Promise<EditOutcome> => {
        calls.push(args);
        return Promise.resolve({ ok: false, reason: "invalid", message: "No cut.", code: "trimNoCut" });
      },
    };
    const outcome = await modifyThrough(contextOf(editor), "trim" as never, { at: "l1" } as never);
    expect(outcome).toEqual({ ok: false, reason: "invalid", message: "No cut.", code: "trimNoCut" });
    expect(calls).toEqual([["trim", { at: "l1" }]]);
  });
});

describe("curveOpsThrough", () => {
  it("asks the editor, which keeps its own `this`, and returns the answer", async () => {
    const seen: CurveOp[] = [];
    const editor = {
      secret: "kept",
      curveOps(this: { secret: string }, op: CurveOp) {
        seen.push(op);
        return Promise.resolve({ ok: true as const, value: [{ curve: this.secret, cuts: [] }] });
      },
    };
    expect(await curveOpsThrough(contextOf(editor), { op: "cuts" })).toEqual({ ok: true, value: [{ curve: "kept", cuts: [] }] });
    expect(seen).toEqual([{ op: "cuts" }]);
  });
});
