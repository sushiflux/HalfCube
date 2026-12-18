// General symbols of the website (Tabler Icons, MIT). Used by the build and by the scripts in the browser.
const PATHS = {
  down: "M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M7 11l5 5l5-5M12 4v12",
  search: "M3 10a7 7 0 1 0 14 0a7 7 0 1 0-14 0m18 11l-6-6",
  right: "M5 12h14M13 18l6-6M13 6l6 6",
  left: "M5 12h14M5 12l6 6M5 12l6-6",
  sun: "M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0m-5 0h1m8-9v1m8 8h1m-9 8v1M5.6 5.6l.7.7m12.1-.7l-.7.7m0 11.4l.7.7m-12.1-.7l-.7.7",
  moon: "M12 3h.393a7.5 7.5 0 0 0 7.92 12.446A9 9 0 1 1 12 2.992z",
  menu: "M4 6h16M4 12h16M4 18h16",
  x: "M18 6L6 18M6 6l12 12",
  flag: "M5 5a5 5 0 0 1 7 0a5 5 0 0 0 7 0v9a5 5 0 0 1-7 0a5 5 0 0 0-7 0zM5 21v-7",
  play: "M7 4v16l13-8z",
  pause: "M8 5v14M16 5v14",
  split: "M8 8l-4 4l4 4M16 8l4 4l-4 4",
  chevron: "M6 9l6 6l6-6",
};

export const icon = (name, cls = "ic") =>
  `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="${PATHS[name]}"/></svg>`;
