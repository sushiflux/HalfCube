// German texts of the browser folder "3D-Kurven" (the 3D curves with their eyes); put into main.tree of the catalogue (core.ts). English has to match
// this shape exactly (en/main/curves-tree.ts is typed against it).
const texts = {
  tree: {
    curves3d: "3D-Kurven",
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    "curves-tree": typeof texts;
  }
}

export default texts;
