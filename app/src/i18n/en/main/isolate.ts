// English texts of isolating in the browser tree (typed against de/main/isolate.ts).
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"isolate"> = {
  isolate: {
    button: "Isolate: show only {name}",
    buttonEnd: "End isolation",
    buttonLabel: "Isolate {name}",
    buttonEndLabel: "End the isolation of {name}",
    barLabel: "Isolation",
    barText: "Isolated:",
    endButton: "End",
    endTip: "End isolation (Esc)",
    status: "Isolated:",
    statusHiddenOne: "{count} body hidden, the eyes stay as they are",
    statusHiddenMany: "{count} bodies hidden, the eyes stay as they are",
    statusLeave: "Esc ends it",
    gone: "Isolation ended: “{name}” is no longer there",
    notFound: "“{name}” is no longer there, nothing to isolate",
    notFoundSet: "The set “{name}” has nothing left that could be isolated",
  },
  errors: {
    isolateTitle: "“{name}” could not be isolated",
    isolateText: "Isolating did not work. The model and the eyes in the tree are unchanged.",
  },
};

export default texts;
