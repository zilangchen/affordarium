// A direct link to an archive entry explicitly opens it. Normal visits keep history folded.
(() => {
  function revealTarget() {
    if (!location.hash) return;
    const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (!target) return;
    let node = target;
    while (node) {
      if (node.tagName === "DETAILS") node.open = true;
      node = node.parentElement;
    }
  }
  addEventListener("hashchange", revealTarget);
  revealTarget();
})();
