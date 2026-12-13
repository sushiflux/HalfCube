// English texts of the list of broken references and its status bar button; typed against the German file of the same name.
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"brokenReferences"> = {
  brokenReferences: {
    statusOne: "1 broken reference",
    status: "{count} broken references",
    statusTip: "Show every broken reference and choose it again",
    title: "Broken references",
    titleCount: "Broken references ({count})",
    close: "Close",
    never: "{product} never chooses a replacement itself: you point at what is meant in the view. Nothing is preselected by position and no picture of the old place is shown.",
    tableLabel: "Steps with a lost or ambiguous reference",
    colStep: "Step",
    colReference: "Reference",
    colState: "State",
    colActions: "Actions",
    rowLabel: "{name}, {reference}, {state}",
    kind: {
      plane: "Sketch plane",
      profile: "Profile",
      face: "Face",
      edge: "Edge",
      vertex: "Corner",
      body: "Body",
      reference: "Face, edge or corner",
    },
    state: {
      lost: "Reference lost",
      ambiguous: "Ambiguous",
      ended: "Body ended",
    },
    show: "Show",
    showTip: "Select the step in the timeline",
    open: "Open step",
    openTip: "Open the step and choose the reference again in its dialog",
    sentenceHead: "{name} · {state}",
    sentenceNone: "Choose a row to read the whole sentence.",
    followersOne: "One more step, “{step}”, only builds on “{cause}” and has no reference of its own to choose; it comes back by itself as soon as “{cause}” is calculated again.",
    followers: "{count} more steps ({steps}) only build on steps of this list and have no reference of their own to choose; they come back by themselves as soon as those steps are calculated again.",
    firstFinding: "The engine reports the first finding of each step. After a repair the same step may name another reference; it then appears in the list again.",
    allGood: "All references are fine.",
    allGoodSub: "No step has a lost or ambiguous reference.",
    gone: "This step no longer exists, for example because you undid a change.",
    backLabel: "Back to Broken references",
    backContext: "{name}",
    backDismiss: "Hide the back button",
  },
};

export default texts;
