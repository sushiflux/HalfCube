// Runs before the page is drawn: light or dark. What the visitor chose counts; without a choice the setting of the system does.
// The choice is kept in the browser's own storage (localStorage) and only after a click on the button.
(() => {
  const root = document.documentElement;
  let theme = null;
  try {
    theme = localStorage.getItem("halfcube-theme");
  } catch {
    // storage is switched off: the system decides every time
  }
  if (theme !== "light" && theme !== "dark") theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  root.dataset.theme = theme;
  root.classList.add("js");
})();
