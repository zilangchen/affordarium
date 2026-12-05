"use strict";

for (const menu of document.querySelectorAll(".project-nav details")) {
  document.addEventListener("click", event => {
    if (menu.open && !menu.contains(event.target)) menu.open = false;
  });
  menu.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      menu.open = false;
      menu.querySelector("summary").focus();
    }
  });
}

// Keep the reader's place when switching language: same page, same query and anchor.
for (const link of document.querySelectorAll(".lang-switch a[data-lang]")) {
  link.addEventListener("click", event => {
    if (link.getAttribute("aria-current") === "true") { event.preventDefault(); return; }
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const url = new URL(link.getAttribute("href"), location.href);
    url.search = location.search;
    url.hash = location.hash;
    location.href = url.href;
  });
}
