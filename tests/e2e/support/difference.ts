// What a failed comparison of two pictures leaves behind: both pictures and their difference, as files in the result folder of the test.
import { writeFileSync } from "node:fs";
import { test } from "@playwright/test";
import { differenceImage, encodePng, type Image } from "./png.ts";

export async function keepDifference(before: Image, after: Image): Promise<void> {
  for (const [name, image] of [["before", before], ["after", after], ["difference", differenceImage(before, after)]] as const) {
    const path = test.info().outputPath(`${name}.png`);
    writeFileSync(path, encodePng(image));
    await test.info().attach(name, { path, contentType: "image/png" });
  }
}
