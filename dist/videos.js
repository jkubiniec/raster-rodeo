'use strict';
(() => {
  const player = document.getElementById('film');
  const feature = player.closest('.feature');
  const toggle = document.getElementById('toggle-comparison');
  const size = document.getElementById('size-comparison');
  const compact = window.matchMedia('(max-width: 730px)');
  const choices = Array.from(document.querySelectorAll('.study'));
  const comparison = document.getElementById('film-comparison');
  const error = document.getElementById('film-error');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let current, download, objectURL;

  function updateButton() {
    toggle.textContent = player.paused ? 'Play comparison' : 'Pause comparison';
  }

  function updateSizeButton() {
    size.textContent = getComputedStyle(player).maxHeight === 'none' ? 'Fit all three' : 'Full width';
  }

  function play() {
    // iPhone Low Power Mode can require a tap even for a muted film.
    player.play().catch(updateButton);
  }

  function releaseMedia() {
    download?.abort();
    download = null;
    if (objectURL) URL.revokeObjectURL(objectURL);
    objectURL = null;
  }

  async function loadSeekableFile() {
    // Some static hosts return HTTP 200 for byte ranges. A local blob also
    // makes the native scrubber seekable on these hosts, including in WebKit.
    if (download || objectURL || player.src !== comparison.href) return;
    const request = new AbortController();
    download = request;
    try {
      const response = await fetch(comparison.href, {signal: request.signal});
      if (!response.ok) throw new Error('Video download failed');
      const blob = await response.blob();
      if (download !== request) return;
      const time = player.currentTime;
      const resume = !player.paused;
      objectURL = URL.createObjectURL(blob);
      player.src = objectURL;
      if (time > 0) player.currentTime = time;
      if (resume) play();
    } catch {
      if (download === request && player.error) error.hidden = false;
    } finally {
      if (download === request) download = null;
    }
  }

  function selectFromAddress() {
    const study = choices.find(choice => choice.hash === location.hash) || choices[0];
    if (current === study) return;
    const resume = current ? !player.paused : !reducedMotion.matches;
    current = study;
    const id = study.hash.slice(1);
    feature.id = id;
    const title = study.querySelector('strong').textContent;
    const [agents, duration] = study.querySelector('small').textContent.split(' · ');
    const [width, height] = study.dataset.printSize.split(' × ').map(Number);
    // Reserve the full page-width figure while its poster and metadata load.
    player.style.aspectRatio = 'auto ' + width + ' / ' + (height * 2 + width);
    for (const choice of choices) {
      if (choice === study) choice.setAttribute('aria-current', 'true');
      else choice.removeAttribute('aria-current');
    }
    document.getElementById('film-name').textContent = title;
    document.getElementById('film-specs').textContent = [
      agents, '285% scale', study.dataset.paper || 'White paper',
      study.dataset.printSize + ' print', '24 fps', duration
    ].join(' · ');
    document.getElementById('film-description').textContent = study.dataset.description;
    const credit = document.getElementById('film-credit');
    credit.textContent = study.dataset.credit;
    if (study.dataset.creditUrl) credit.href = study.dataset.creditUrl;
    else credit.removeAttribute('href');
    document.getElementById('film-sequence').href = './?study=' + id + '#movie-stage';
    document.getElementById('film-print').href = study.dataset.print;
    document.getElementById('film-source').href = study.dataset.source;
    comparison.href = 'assets/' + id + '-comparison.mp4';
    error.hidden = true;
    player.setAttribute('aria-label', title + ', synchronized source, full emoji print and enlarged detail');
    if (player.src !== comparison.href) {
      releaseMedia();
      player.pause();
      player.poster = 'assets/' + id + '-comparison.jpg';
      player.src = comparison.href;
      player.load();
    }
    player.preload = 'metadata';
    if (resume) play();
    updateButton();
    if (compact.matches && study.hash === location.hash) feature.scrollIntoView({block: 'start'});
  }

  player.addEventListener('loadedmetadata', () => {
    if (!player.seekable.length || player.seekable.end(0) <= 0) loadSeekableFile();
  });
  player.addEventListener('error', () => {
    if (!player.error) return;
    if (objectURL) error.hidden = false;
    else loadSeekableFile();
  });
  player.addEventListener('play', updateButton);
  player.addEventListener('pause', updateButton);
  toggle.addEventListener('click', () => {
    if (player.paused) play();
    else player.pause();
    updateButton();
  });
  size.addEventListener('click', () => {
    player.dataset.fit = String(getComputedStyle(player).maxHeight === 'none');
    updateSizeButton();
  });
  compact.addEventListener('change', updateSizeButton);
  updateSizeButton();
  size.hidden = false;
  toggle.hidden = false;
  window.addEventListener('hashchange', selectFromAddress);
  selectFromAddress();
})();
