// German titles of the projection commands of the sketch (sketch.project, sketch.intersect, sketch.projection.unlink; defined in
// commands/builtin-sketch-project.ts).
const texts = {
  sketch: {
    project: "Projizieren",
    intersect: "Schnittmenge",
    projection: { unlink: "Verknüpfung lösen" },
  },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    "sketch-project": typeof texts;
  }
}
