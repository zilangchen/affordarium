"use strict";
(() => {
  const menu = document.getElementById("docs-menu");
  const mobile = window.matchMedia("(max-width: 780px)");
  function setMenu() { menu.open = !mobile.matches; }
  setMenu();
  mobile.addEventListener("change", setMenu);
  const links = Array.from(menu.querySelectorAll("a[href^='#']"));
  function highlight(id) {
    for (const link of links) {
      if (link.hash === "#" + id) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    }
  }
  menu.addEventListener("click", event => {
    const link = event.target.closest("a[href^='#']");
    if (link && mobile.matches) menu.open = false;
  });
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) highlight(entry.target.id);
    }, {rootMargin:"0px 0px -66% 0px"});
    for (const link of links) observer.observe(document.getElementById(link.hash.slice(1)));
  }
})();
