// Same storage key and System -> Light -> Dark cycle as the app's ThemeToggle, so the choice carries over.
// Loaded in <head>: applies the stored theme before paint, then wires the toggle. Without JS the system decides.
(function () {
  var root = document.documentElement, NEXT = { system: "light", light: "dark", dark: "system" };
  try { var t = localStorage.getItem("theme"); if (t === "light" || t === "dark") root.dataset.theme = t; } catch (e) {}
  document.addEventListener("DOMContentLoaded", function () {
    var b = document.getElementById("theme");
    var show = function () {
      var m = root.dataset.theme || "system";
      b.dataset.mode = m;
      b.lastChild.textContent = m;
      b.setAttribute("aria-label", "Theme: " + m + ". Switch to " + NEXT[m] + ".");
    };
    b.addEventListener("click", function () {
      var m = NEXT[root.dataset.theme || "system"];
      if (m === "system") delete root.dataset.theme; else root.dataset.theme = m;
      try { m === "system" ? localStorage.removeItem("theme") : localStorage.setItem("theme", m); } catch (e) {}
      show();
    });
    show();
    b.hidden = false;
  });
})();
