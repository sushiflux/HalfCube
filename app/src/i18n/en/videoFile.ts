// English texts of a video file that could not be written (steps.videoFile.*), typed against de/videoFile.ts.
import type { StepTexts } from "../types.ts";

const videoFileTexts: StepTexts<"videoFile"> = {
  error: {
    fileLabel: "File",
    systemLabel: "Message",
    unnamed: "The video",
    e001: {
      headline: "{name} could not be saved: no disk space",
      text: "There is not enough free space on the target drive, or it does not take a file this large. The unfinished video was removed, an older file with this name is unchanged. Free up space or choose another drive.",
    },
    e002: {
      headline: "{name} could not be saved: no permission to write",
      text: "You are not allowed to write here (the file, the folder or the drive is write-protected). Nothing was saved. Choose another place.",
    },
    e003: {
      headline: "{name} could not be saved: file name or path not valid",
      text: "The file name or the path is not valid or too long, or the folder no longer exists. Nothing was saved. Choose another name or place.",
    },
    e004: {
      headline: "{name} could not be replaced: file in use",
      text: "Another program has the older file with this name open, probably because it is playing it. That file is unchanged, the new video was not saved. Close the other program or choose another name, then export the video again.",
    },
    e005: {
      headline: "{name} could not be saved",
      text: "The system refused to write the file. The unfinished video was removed. Try again or choose another place.",
    },
    e006: {
      headline: "{name} became too large",
      text: "A video can be {max} at most. Nothing was saved. Choose a smaller picture size or export the animations one by one.",
    },
    e007: {
      headline: "{name} could not be written",
      text: "The video could not be handed to the program that writes the file. Nothing was saved. Try again; if that does not help, restart {product} and report the error.",
    },
    e008: {
      headline: "{name} was not finished",
      text: "The export ended before the video was complete. The unfinished video was removed, an older file with this name is unchanged. Export the video again.",
    },
  },
};

export default videoFileTexts;
