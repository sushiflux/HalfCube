// English texts of the analysis kind "centerOfMass" (typed against de/main/analysis-centerOfMass.ts).
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"analysis-centerOfMass"> = {
  analysis: {
    kind: { centerOfMass: "Centre of mass" },
    kindHint: { centerOfMass: "Shows the centre of the bodies, each and together: the centre of mass with a material, else the centre of volume" },
    hint: { centerOfMass: "When every body has a material this is the centre of mass, with the density of each material. Otherwise the same density is used for every body: the centre of volume. Hidden bodies are not counted." },
    mass: {
      cardBody: "Centre of volume · {name}",
      cardTotal: "Centre of volume, all · {count} bodies",
      cardBodyMass: "Centre of mass · {name}",
      cardTotalMass: "Centre of mass, all · {count} bodies",
      massLine: "Mass {mass} {unit}",
      coordinates: "X {x} · Y {y} · Z {z} {unit}",
      volumeLine: "Volume {volume} {unit}",
      showValues: "Values in the view",
      showEach: "Each body on its own too",
      showInertia: "Inertia and principal axes",
      valuesHeading: "Values",
      copy: "Copy values",
      noValues: "There are no values for this target yet.",
      totalHeading: "Total · {count} bodies",
      volume: "Volume",
      reportTitle: "Centre of volume (the same density for every body): {name}",
      reportTitleMass: "Centre of mass (with the material of each body): {name}",
      volumeBecause: "Centre of volume, because these have no material: {names}",
      volumeBecauseNone: "Centre of volume, because no body has a material",
      inertiaHeading: "Inertia about the centre of volume, density 1",
      inertiaHeadingMass: "Inertia about the centre of mass in {unit}",
      principalHeading: "Principal moments of inertia",
      axis: "axis {x} · {y} · {z}",
      axisWord: "axis",
      symmetryTwo: "Two moments are equal: every axis in their plane is a principal axis.",
      symmetryAll: "All three moments are equal: every axis is a principal axis.",
      skippedHeading: "Without mass data, not counted",
      reasonMesh: "Mesh body without a closed surface",
      reasonNoData: "The engine sends no mass data for this body",
    },
  },
};

export default texts;
