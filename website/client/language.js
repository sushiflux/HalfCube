// The address without a language: leads to the language the visitor chose before, otherwise to the one of the browser (German for German, English for all others).
(() => {
  let language = null;
  try {
    language = localStorage.getItem("halfcube-language");
  } catch {
    // storage is switched off: the browser's language decides
  }
  if (language !== "de" && language !== "en") language = /^de\b/i.test(navigator.languages?.[0] ?? navigator.language ?? "") ? "de" : "en";
  location.replace(`${language}/index.html${location.hash}`);
})();
