// The tool "auto" of the group "Abhängigkeiten": sets the constraints the whole sketch says (model/auto-constrain.ts). Unlike the other tools of
// the group it picks nothing: one click on its button (or the repeat key) does the work and the tool ends itself, so the user is back in
// selecting at once. The constraints come as ONE undo step; the hint bar says how many (or that none fit).
import { autoConstrainSketch, type AutoConstrainReport } from "../../../model/auto-constrain-run.ts";
import type { EditOutcome } from "../../../model/index.ts";
import { BaseTool, type DrawToolModule, type NoticeLine, type PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface ConstraintToolIds {
    auto: true;
  }
  /** What the hint bar says after the run (sketch.notice.*; the count is the note { kind: "autoSet" } of tool.ts). */
  interface ConstraintNoticeIds {
    autoNone: true;
    autoCut: true;
    autoUnavailable: true;
  }
}

export class AutoConstrainTool extends BaseTool {
  readonly id = "auto";

  inProgress(): boolean {
    return false;
  }

  prompt(): PromptId {
    return "select";
  }

  reset(): void {
    /* nothing is ever in progress */
  }

  /** Called by the session once this tool is the active one. */
  async launch(): Promise<void> {
    // After the session has finished switching to this tool (it reads the active tool right after the switch), back to selecting.
    await Promise.resolve();
    const ctx = this.ctx;
    ctx.done();
    // The stand-in editor of the unit tests has no propose; the program's editor always has it.
    if (!ctx.editor.propose) {
      ctx.notify("autoUnavailable");
      ctx.refresh?.();
      return;
    }
    const made: { report?: AutoConstrainReport } = {};
    const outcome = await ctx.run({ kind: "constraint" }, async (): Promise<EditOutcome> => {
      try {
        const result = await autoConstrainSketch(ctx.editor);
        if (result.ok) {
          made.report = result;
          return { ok: true };
        }
        if (result.reason === "unsupported") return { ok: false, reason: "engine", error: new Error("The sketch editor cannot check proposed constraints.") };
        return result;
      } catch (e) {
        return { ok: false, reason: "engine", error: e instanceof Error ? e : new Error(String(e)) };
      }
    });
    // A refusal was shown by ctx.run (a dialog of its own); the sketch is as it was.
    if (!outcome.ok || !made.report) return;
    const lines: NoticeLine[] = [{ kind: "autoSet", count: made.report.added.length }];
    if (made.report.proposalsCut) lines.push("autoCut");
    ctx.notify({ id: "lines", lines });
    ctx.refresh?.();
  }
}

const auto: DrawToolModule<"auto"> = {
  id: "auto",
  glyph: "cAuto",
  // Normal pointer, nothing drawn. Its order comes after the constraint tools that pick, so it is the last one of the group (the buttons of the
  // group's bar are the eight marked "button"; this one is in the menu under the group's name).
  draws: false,
  order: 1200,
  repeatable: true,
  toolbar: { group: "constraints", family: "auto" },
  create: (ctx) => new AutoConstrainTool(ctx),
};

export default auto;
