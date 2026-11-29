// The pages of the welcome screen and how the step list on the left reads them. Pure functions so they can be tested on their own.

/** 1 the slogan, 2 what this version can do, 3 how to start. */
export const welcomePages = [1, 2, 3] as const;
export type WelcomePage = (typeof welcomePages)[number];

export type StepState = "done" | "active" | "todo";

/** A step is done before the page, active on it and still to come after it. */
export function stepState(step: WelcomePage, page: WelcomePage): StepState {
  return step < page ? "done" : step === page ? "active" : "todo";
}

/** The page after this one; the last page stays. */
export function nextPage(page: WelcomePage): WelcomePage {
  return page === 1 ? 2 : 3;
}

/** The page before this one; the first page stays. */
export function previousPage(page: WelcomePage): WelcomePage {
  return page === 3 ? 2 : 1;
}
