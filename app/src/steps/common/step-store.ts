// The open document for what the step dialogs draw. The main window's list of step commands puts it around their overlays (use-step-commands.ts), so a
// field that every dialog shares does not have to be handed the store by each of them.
import { createContext } from "react";
import type { DocumentStore } from "../../document/store.ts";

export const StepStoreContext = createContext<DocumentStore | null>(null);
