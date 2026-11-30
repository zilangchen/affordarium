function showLinkedSystem() {
  const target = document.getElementById(window.location.hash.slice(1));
  if (!target || !target.closest("main")) return;

  const closed = [];
  for (let parent = target; parent; parent = parent.parentElement) {
    if (parent.tagName === "DETAILS" && !parent.open) closed.push(parent);
  }
  if (!closed.length) return;

  for (const fold of closed) fold.open = true;
  requestAnimationFrame(() => target.scrollIntoView({block: "start"}));
}

window.addEventListener("hashchange", showLinkedSystem);
document.addEventListener("click", event => {
  const link = event.target.closest("a[href^='#']");
  if (link && link.hash === window.location.hash) showLinkedSystem();
});
showLinkedSystem();
