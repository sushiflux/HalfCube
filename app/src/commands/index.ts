// Public surface of the command interface: createCommands builds the registry with every built-in command on
// top of a HalfCubeModel. The UI, shortcuts and tests run commands by id; list() describes them for the S-key search and MCP.
import type { HalfCubeModel } from "../model/editors.ts";
import { defineAnalysisCommands } from "./builtin-analysis.ts";
import { defineBodyCommands } from "./builtin-body.ts";
import { defineDocumentCommands } from "./builtin-document.ts";
import { defineExtrudeCommands } from "./builtin-extrude.ts";
import { defineOriginCommands } from "./builtin-origin.ts";
import { defineSketchCommands } from "./builtin-sketch.ts";
import { defineViewCommands } from "./builtin-view.ts";
import { CommandRegistry } from "./registry.ts";
import { CommandWorkspace } from "./workspace.ts";

/** The registry for this model with all built-in commands. */
export function createCommands(model: HalfCubeModel): CommandRegistry {
  const registry = new CommandRegistry({ model, store: model.document, workspace: new CommandWorkspace(model.document) });
  defineDocumentCommands(registry);
  defineSketchCommands(registry);
  defineExtrudeCommands(registry);
  defineViewCommands(registry);
  defineAnalysisCommands(registry);
  defineOriginCommands(registry);
  defineBodyCommands(registry);
  return registry;
}

export { CommandFailure, CommandRegistry, fail, failParams } from "./registry.ts";
export type {
  Availability,
  AvailabilityContext,
  CommandContext,
  CommandDefinition,
  CommandError,
  CommandErrorCode,
  CommandInfo,
  CommandResult,
  CommandSource,
  RunOptions,
  Unavailable,
} from "./registry.ts";
export { CommandWorkspace } from "./workspace.ts";
export type { CameraService, FileService, WorkspaceState } from "./workspace.ts";
export * as param from "./params.ts";
export type { Infer, JsonSchema, JsonValue, ObjectOf, Param, ParamIssue, ParseEnv, QuantityInput, QuantityUnit } from "./params.ts";
