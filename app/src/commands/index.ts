// Public surface of the command interface: createCommands builds the registry with every built-in command on
// top of a HalfCubeModel. The UI, shortcuts and tests run commands by id; list() describes them for the S-key search and MCP.
import type { HalfCubeModel } from "../model/editors.ts";
import { settingsStore } from "../prefs/settings-runtime.ts";
import { defineAnalysisCommands } from "./builtin-analysis.ts";
import { defineAnimationCommands } from "./builtin-animation.ts";
import { defineAppearanceCommands } from "./builtin-appearance.ts";
import { defineBodyCommands } from "./builtin-body.ts";
import { defineBrokenReferenceCommands } from "./builtin-broken-references.ts";
import { defineClipboardCommands } from "./builtin-clipboard.ts";
import { defineComponentCommands } from "./builtin-component.ts";
import { defineConstructionCommands } from "./builtin-construction.ts";
import { defineDocumentCommands } from "./builtin-document.ts";
import { defineDrawingCommands } from "./builtin-drawing.ts";
import { defineExplodeCommands } from "./builtin-explode.ts";
import { defineFilmCommands } from "./builtin-film.ts";
import { defineExportCommands } from "./builtin-export.ts";
import { definePrintCommands } from "./builtin-print.ts";
import { defineLinkCommands } from "./builtin-link.ts";
import { defineMaterialCommands } from "./builtin-material.ts";
import { defineJointCommands, defineJointMotionCommands } from "./builtin-joint.ts";
import { defineOccurrenceCommands } from "./builtin-occurrence.ts";
import { defineOriginCommands } from "./builtin-origin.ts";
import { defineParameterTableCommands } from "./builtin-parameter-table.ts";
import { defineParameterCommands } from "./builtin-parameters.ts";
import { defineLightCommands } from "./builtin-light.ts";
import { defineSelectionSetCommands } from "./builtin-selection-set.ts";
import { defineRenderCommands } from "./builtin-render.ts";
import { defineSurfaceCommands } from "./builtin-surface.ts";
import { defineTimelineCommands } from "./builtin-timeline.ts";
import { defineViewCommands } from "./builtin-view.ts";
import { allSteps } from "../steps/registry.ts";
import { CommandRegistry } from "./registry.ts";
import { CommandWorkspace } from "./workspace.ts";

/** The registry for this model with all built-in commands. */
export function createCommands(model: HalfCubeModel): CommandRegistry {
  const workspace = new CommandWorkspace(model.document);
  // The setting of the sketch page of the settings dialog: finishing a sketch sets its constraints first (read at every finish).
  workspace.provideAutoConstrainOnFinish(() => settingsStore.getState().sketchAutoOnFinish === "on");
  const registry = new CommandRegistry({ model, store: model.document, workspace });
  defineDocumentCommands(registry);
  defineParameterCommands(registry);
  defineBrokenReferenceCommands(registry);
  defineParameterTableCommands(registry);
  defineExportCommands(registry);
  definePrintCommands(registry);
  // The commands of every step kind (steps/<kind>/), found through the step register.
  for (const step of allSteps()) step.defineCommands?.(registry);
  defineViewCommands(registry);
  defineAnalysisCommands(registry);
  defineOriginCommands(registry);
  defineConstructionCommands(registry);
  defineBodyCommands(registry);
  defineComponentCommands(registry);
  defineOccurrenceCommands(registry);
  defineLinkCommands(registry);
  defineJointCommands(registry);
  defineJointMotionCommands(registry);
  defineExplodeCommands(registry);
  defineSelectionSetCommands(registry);
  defineLightCommands(registry);
  defineAnimationCommands(registry);
  defineMaterialCommands(registry);
  defineAppearanceCommands(registry);
  defineSurfaceCommands(registry);
  defineClipboardCommands(registry);
  defineTimelineCommands(registry);
  defineRenderCommands(registry);
  defineFilmCommands(registry);
  defineDrawingCommands(registry);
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
export type { CameraService, FileService, IsolationTarget, ViewStateService, WorkspaceState } from "./workspace.ts";
export * as param from "./params.ts";
export type { Infer, JsonSchema, JsonValue, ObjectOf, Param, ParamIssue, ParseEnv, QuantityInput, QuantityUnit } from "./params.ts";
