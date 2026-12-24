// The time left of a picture, against courses as they were measured: seconds and percent of the samples.
import { describe, expect, it } from "vitest";
import { RestTime } from "../../../../app/src/screens/main/render/rest-time.ts";

type Course = { total: number; points: [seconds: number, percent: number][] };
// Both get faster on the way: more and more parts of the picture are clear.
const STANDARD: Course = { total: 25.3, points: [[0, 0.2], [0.8, 0.98], [1.6, 1.76], [2.4, 2.54], [3.1, 3.32], [3.9, 4.1], [4.7, 4.88], [5.5, 5.66], [6.2, 6.45], [7.7, 8.01], [9.1, 9.57], [10.4, 11.13], [11.8, 12.7], [13.4, 14.26], [14.9, 15.63], [16.1, 18.75], [16.9, 21.88], [17.5, 25], [18.5, 31.25], [19.3, 37.5], [19.9, 43.75], [20.7, 53.13], [21.5, 65.63], [22.2, 78.13], [23, 96.88]] };
const ULTRA: Course = { total: 1138.9, points: [[0, 0.01], [30.5, 1.17], [59.6, 2.34], [89.7, 3.61], [119.7, 4.88], [149.5, 5.96], [180.1, 6.84], [209.7, 8.11], [239.1, 9.38], [268.7, 10.74], [297.7, 11.62], [327.4, 12.7], [355.9, 13.77], [386.2, 14.94], [414.6, 16.11], [444.9, 17.48], [473.7, 18.85], [503, 20.41], [533.2, 22.07], [563.3, 23.73], [592.6, 25.39], [621.8, 27.25], [650.8, 29.2], [679.6, 31.25], [709, 33.11], [738.2, 35.16], [767.1, 37.6], [795.7, 40.43], [824.9, 43.65], [853.8, 46.97], [882.8, 50.59], [911.9, 54.49], [940.4, 58.79], [968.9, 63.48], [997.8, 67.68], [1027.6, 71.88], [1056.3, 77.25], [1084.8, 84.28], [1113.3, 92.09], [1138.9, 100]] };
const SIZE = { width: 1920, height: 1080 };

/** What is said at every point: how far the time is (0 to 1), what is said and what is true (s). */
function said({ total, points }: Course, denoise: boolean) {
  const rest = new RestTime({ ...SIZE, denoise });
  return points.flatMap(([s, percent]) => {
    const ms = rest.add(s * 1000, percent / 100);
    return ms === null ? [] : [{ at: s / total, says: ms / 1000, left: total - s }];
  });
}

describe("the time left of a picture", () => {
  it.each([["standard", STANDARD, true], ["ultra", ULTRA, false]] as const)("%s: nothing is said before it holds, and then it is right within a twentieth of the whole time", (_, course, denoise) => {
    const all = said(course, denoise);
    expect(all.length).toBeGreaterThanOrEqual(3);
    // The mean pace so far would say more than twice what is left there.
    const first = course.points.find(([s]) => s / course.total >= all[0]!.at)!;
    expect((first[0] * (100 - first[1])) / first[1]).toBeGreaterThan(2 * (course.total - first[0]));
    for (const { says, left } of all) expect(Math.abs(says - left)).toBeLessThan(0.05 * course.total);
  });

  it("a picture at an even pace is told as soon as the estimate holds", () => {
    const rest = new RestTime({ ...SIZE, denoise: false });
    for (let i = 1; i < 11; i++) expect(rest.add(i * 1000, i / 20)).toBeNull();
    expect(rest.add(11_000, 0.55)! / 1000).toBeCloseTo(9, 0);
  });

  it("counts down between two points, never below nothing, and says nothing about the first moments", () => {
    const rest = new RestTime({ ...SIZE, denoise: false });
    for (let i = 1; i <= 6; i++) rest.add(i * 1000, i / 10);
    const at = rest.restAt(6000)!;
    expect(rest.restAt(7000)).toBeCloseTo(at - 1000, 3);
    expect(rest.restAt(60_000)).toBe(0);
    const quick = new RestTime({ ...SIZE, denoise: true });
    for (let i = 1; i <= 9; i++) expect(quick.add(i * 100, i / 10)).toBeNull();
  });
});
