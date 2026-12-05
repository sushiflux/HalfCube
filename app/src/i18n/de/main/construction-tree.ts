// German texts of the browser folder "Konstruktion" (the construction planes, axes and points with their eyes); put into main.tree of the
// catalogue (core.ts). English has to match this shape exactly (en/main/construction-tree.ts is typed against it).
const texts = {
  tree: {
    construction: "Konstruktion",
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    "construction-tree": typeof texts;
  }
}

export default texts;
