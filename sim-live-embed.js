/* Live simulator on the results page: load the iframe only when asked, and keep its language and day/night mode in step with the page. */
(function () {
  var box = document.querySelector('.sim-live-frame');
  if (!box) return;
  var zh = (document.documentElement.lang || '').indexOf('zh') === 0;
  function theme() { return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; }
  function src() { return box.getAttribute('data-src') + '?lang=' + (zh ? 'zh' : 'en') + '&theme=' + theme(); }
  var full = document.querySelector('.sim-live-note a[href^="sim-live/"]');
  function syncFull() { if (full) full.href = src(); }
  syncFull();
  var frame = null;
  /* In a small or short window the frame cannot hold the stick and the buttons: open the simulator as its own page. Back returns here. */
  var away = matchMedia('(max-width:700px), (max-height:500px)');
  box.querySelector('.sim-live-start').addEventListener('click', function () {
    if (away.matches) { location.href = src(); return; }
    frame = document.createElement('iframe');
    frame.src = src();
    frame.title = zh ? '网页里实时开小车' : 'Live car simulator';
    frame.allow = 'fullscreen';
    frame.setAttribute('allowfullscreen', '');
    box.innerHTML = '';
    box.appendChild(frame);
    box.classList.add('is-live');
    frame.focus();
  });
  document.addEventListener('affordarium-theme', function () {
    syncFull();
    if (frame) frame.src = src();
  });
})();
