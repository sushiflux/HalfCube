// English texts of the window "Video ausgeben" (steps.video.*), typed against de/video.ts.
import type { StepTexts } from "../types.ts";

const videoTexts: StepTexts<"video"> = {
  button: "Export video",
  buttonTip: "Save the animation as a video",
  unavailableDesktop: "Videos are only available in the desktop program.",
  unavailableView: "The 3D view is still starting.",
  unavailableEmpty: "Nothing moves in the animation yet.",
  title: "Export video",
  size: "Size",
  rate: "Frames per second",
  rateHint: "At {size} only 30 frames per second are possible. Windows may not play more.",
  content: "Content",
  contentThis: "This animation",
  contentAll: "All in a row",
  thisEmpty: "Nothing moves in this animation yet.",
  onlyOne: "There is no second animation in which something moves.",
  fileSize: "File size",
  fileSizeAbout: "about {size}",
  start: "Export video",
  saveTitle: "Save video",
  filterName: "MP4 video",
  preparing: "Preparing",
  percent: "{percent} %",
  remainingSeconds: "about {count} s left",
  remainingMinutes: "about {count} min left",
  again: "The graphics card could not write the video. It starts again without it, which takes a little longer.",
  stopped: "Stopped. No video was saved.",
  stopTitle: "Stop the video?",
  stopText: "The unfinished video is removed. An older file with this name stays unchanged.",
  stopConfirm: "Stop the video",
  stopKeep: "Continue",
  saved: "Video saved",
  savedAs: "{name}, {size}",
  reveal: "Show in folder",
  revealFailed: "The folder could not be opened: {message}",
  close: "Close",
  retry: "Try again",
  error: {
    fileLabel: "File",
    systemLabel: "Message",
    e009: {
      headline: "{name} was not exported: this setting is not possible",
      text: "Size, frames per second or length do not go together. Nothing was saved. Choose another size or export the animations one by one.",
    },
    e010: {
      headline: "{name} was not exported: no H.264 encoder",
      text: "This computer cannot write an H.264 video of this size, neither with the graphics card nor without it. Nothing was saved. Choose a smaller size or 30 frames per second.",
    },
    e011: {
      headline: "{name} was not finished: the encoder failed",
      text: "The video could not be written, neither with the graphics card nor without it. The unfinished video was removed, an older file with this name is unchanged. Choose a smaller size or try again; if that does not help, report the error.",
    },
    e012: {
      headline: "{name} was not finished: a frame could not be drawn",
      text: "The 3D view for the video reported an error, often because the graphics card is short of memory. The unfinished video was removed, an older file with this name is unchanged. Close other programs that show 3D, or choose a smaller size.",
    },
    e013: {
      headline: "{name} was not finished: the graphics card was gone for a moment",
      text: "The system reset the graphics card, for example because of a new driver or an overload. The unfinished video was removed, an older file with this name is unchanged. Your document is not affected. Export the video again.",
    },
    e014: {
      headline: "{name} was not exported: a movement could not be computed",
      text: "The engine of {product} did not answer when it was to move connected parts. Nothing was saved. Play the animation once and then export the video again.",
    },
  },
};

export default videoTexts;
