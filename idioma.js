// El menú de idiomas: recuerda lo elegido y se cierra con Escape o al tocar fuera.
(() => {
  const menus = () => document.querySelectorAll(".lenguas[open]");
  document.addEventListener("click", event => {
    const link = event.target.closest?.(".lenguas a[hreflang]");
    if (link) try { localStorage.setItem("ritvo-idioma", link.hreflang); } catch {}
    menus().forEach(menu => { if (!menu.contains(event.target)) menu.open = false; });
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") menus().forEach(menu => { menu.open = false; menu.querySelector("summary").focus(); });
  });
})();

// Las páginas de una sola dirección (cuenta, tele, invitación, VLC) cambian de idioma sin cambiar de página:
// manda ?lang, después lo elegido la última vez y después el navegador.
(() => {
  const codes = ["es", "en", "fr", "de", "it", "pt"];
  const params = new URLSearchParams(location.search);
  let saved = "";
  try { saved = localStorage.getItem("ritvo-idioma") || ""; } catch {}
  const asked = (params.get("lang") || saved || navigator.language || "").slice(0, 2).toLowerCase();
  const lang = window.idioma = codes.includes(asked) ? asked : "en";
  const menu = document.querySelector(".lenguas[data-aqui]");
  if (!menu) return;
  const label = { es: "Idioma", en: "Language", fr: "Langue", de: "Sprache", it: "Lingua", pt: "Idioma" }[lang];
  const summary = menu.querySelector("summary");
  summary.textContent = lang.toUpperCase();
  menu.querySelectorAll("a[hreflang]").forEach(link => {
    if (link.hreflang === lang) { summary.setAttribute("aria-label", label + ": " + link.textContent); link.remove(); return; }
    params.set("lang", link.hreflang);
    link.href = "?" + params + location.hash;
  });
  // La invitación lleva el apodo detrás de «#»: que no se pierda si cambia después de cargar.
  addEventListener("hashchange", () => location.reload());
})();
