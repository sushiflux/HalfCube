// English texts of the toolbar entries of the group "Modify" that are no step kind of their own; typed against the German file of the same name.
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"body-modify"> = {
  toolbar: {
    pressPull: "Press/Pull",
    pressPullTip: "Press/Pull: move a face along its normal, the neighbouring faces follow",
    delete: "Delete",
    deleteTip: "Delete: take the chosen object and the steps that made it out of the document",
    recompute: "Recompute all",
    recomputeTip: "Recompute all: rebuild the whole part from scratch",
  },
};

export default texts;
