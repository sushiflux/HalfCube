// German titles of the commands of the split steps (splitBody.*, splitFace.*, splitSilhouette.*; defined in steps/<kind>/commands.ts).
const texts = {
  splitBody: { create: "Körper teilen", edit: "Körper teilen bearbeiten" },
  splitFace: { create: "Fläche teilen", edit: "Fläche teilen bearbeiten" },
  splitSilhouette: { create: "Silhouette teilen", edit: "Silhouette teilen bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    split: typeof texts;
  }
}
