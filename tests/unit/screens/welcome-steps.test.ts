import { describe, expect, it } from "vitest";
import { nextPage, previousPage, stepState, welcomePages } from "../../../app/src/screens/welcome/steps.ts";

describe("the pages of the welcome screen", () => {
  it("has three pages: slogan, what this version can do, how to start", () => {
    expect([...welcomePages]).toEqual([1, 2, 3]);
  });

  it("goes forward and back one page and stays at the ends", () => {
    expect(nextPage(1)).toBe(2);
    expect(nextPage(2)).toBe(3);
    expect(nextPage(3)).toBe(3);
    expect(previousPage(3)).toBe(2);
    expect(previousPage(2)).toBe(1);
    expect(previousPage(1)).toBe(1);
  });

  it("marks the steps before the page done, the page active and the rest still to come", () => {
    expect(welcomePages.map((step) => stepState(step, 1))).toEqual(["active", "todo", "todo"]);
    expect(welcomePages.map((step) => stepState(step, 2))).toEqual(["done", "active", "todo"]);
    expect(welcomePages.map((step) => stepState(step, 3))).toEqual(["done", "done", "active"]);
  });
});
