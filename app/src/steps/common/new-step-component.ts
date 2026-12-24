// The component a step that is being made goes to, for the dialogs of the steps: what they offer (the bodies a join may go into, for example) lies in the same
// space as the step (document/occurrences.ts). The main window says it once around everything it draws; null: the top component.
import { createContext, useContext } from "react";

export const NewStepComponent = createContext<string | null>(null);

export const useNewStepComponent = (): string | null => useContext(NewStepComponent);
