'use strict';
(() => {
  const player = document.getElementById('film');
  const frame = player.closest('.screen');
  const controls = document.getElementById('view-controls');
  const choices = Array.from(document.querySelectorAll('.study'));
  const file = document.getElementById('film-file');
  const error = document.getElementById('film-error');
  const detail = document.getElementById('film-detail');
  const detailFrame = document.getElementById('detail-frame');
  let current, view, pending, download, objectURL;
  const needsBlob = new Set();

  function updateDetail() {
    if (!detail.open || !current) {
      detailFrame.replaceChildren();
      return;
    }
    const image = new Image();
    image.alt = current.dataset.detailAlt;
    image.src = 'assets/' + current.hash.slice(1) + '-detail.gif';
    detailFrame.replaceChildren(image);
    document.getElementById('detail-caption').textContent =
      current.querySelector('strong').textContent + ' · Loop from the emoji print';
  }

  function releaseMedia() {
    download?.abort();
    download = null;
    if (objectURL) URL.revokeObjectURL(objectURL);
    objectURL = null;
  }

  function showError() {
    releaseMedia();
    pending = null;
    frame.removeAttribute('aria-busy');
    error.hidden = false;
  }

  async function loadBlob(request) {
    const controller = new AbortController();
    download = controller;
    try {
      const response = await fetch(request.url, {signal: controller.signal});
      if (!response.ok) throw new Error('Video download failed');
      const blob = await response.blob();
      if (request !== pending) return;
      objectURL = URL.createObjectURL(blob);
      request.url = objectURL;
      player.src = objectURL;
      player.load();
    } catch {
      if (request === pending && !controller.signal.aborted) showError();
    } finally {
      if (download === controller) download = null;
    }
  }

  function select(study, nextView) {
    if (study === current && nextView === view && error.hidden && !player.error) return;
    const sameFilm = study === current;
    const time = sameFilm ? (pending?.time ?? player.currentTime) : 0;
    const resume = sameFilm && (pending?.resume ?? (!player.paused && !player.ended));
    current = study;
    view = nextView;

    const title = study.querySelector('strong').textContent;
    const [agents, duration] = study.querySelector('small').textContent.split(' · ');
    const isPrint = view === 'print';
    const url = study.dataset[view];
    const poster = study.querySelector('img').getAttribute('src');
    for (const choice of choices) {
      if (choice === study) choice.setAttribute('aria-current', 'true');
      else choice.removeAttribute('aria-current');
    }
    for (const button of controls.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.view === view));
    }
    document.getElementById('film-name').textContent = title;
    document.getElementById('film-specs').textContent = [agents, '285% scale', study.dataset.paper || 'White paper', study.dataset.printSize+' print', '24 fps', duration].join(' · ');
    document.getElementById('film-description').textContent = study.dataset.description;
    const credit = document.getElementById('film-credit');
    credit.textContent = study.dataset.credit;
    if (study.dataset.creditUrl) credit.href = study.dataset.creditUrl;
    else credit.removeAttribute('href');
    document.getElementById('film-sequence').href = './?study='+study.hash.slice(1)+'#movie-stage';
    if (!sameFilm) updateDetail();
    frame.style.setProperty('--film-aspect', study.dataset.printSize.replace(' × ', ' / '));
    file.href = url;
    file.textContent = isPrint ? 'Download print MP4' : 'Download source MP4';
    player.setAttribute('aria-label', title + (isPrint ? ' emoji print' : ' source video'));
    error.hidden = true;
    if (isPrint && !sameFilm) player.setAttribute('poster', poster);
    else player.removeAttribute('poster');

    if (!sameFilm && url === player.getAttribute('src') && !player.error) return;
    releaseMedia();
    player.pause();
    pending = {time, resume, url: new URL(url, document.baseURI).href};
    frame.setAttribute('aria-busy', 'true');
    player.preload = 'auto';
    if (needsBlob.has(pending.url)) {
      loadBlob(pending);
      return;
    }
    player.src = url;
    player.load();
  }

  player.addEventListener('loadedmetadata', () => {
    if (!player.readyState || download || (pending && player.currentSrc !== pending.url)) return;
    // Some static hosts return a full response to byte-range requests.
    if (!objectURL && (!player.seekable.length || player.seekable.end(0) <= 0)) {
      const url = player.currentSrc;
      if (url !== file.href) return;
      needsBlob.add(url);
      pending ??= {time: player.currentTime, resume: !player.paused, url};
      player.pause();
      frame.setAttribute('aria-busy', 'true');
      loadBlob(pending);
      return;
    }
    if (!pending) return;
    // Seek within the frame, including the first one, so paused video paints.
    const lastFrame = Math.max(0, Math.round(player.duration * 24) - 1);
    const index = Math.min(Math.floor(pending.time * 24 + 1e-6), lastFrame);
    player.currentTime = (index + 0.25) / 24;
  });
  player.addEventListener('seeked', () => {
    if (!pending || player.currentSrc !== pending.url || player.seeking || player.readyState < 2) return;
    const {resume} = pending;
    pending = null;
    frame.removeAttribute('aria-busy');
    if (resume) player.play().catch(() => {});
  });
  player.addEventListener('error', () => {
    if (player.error && !download) showError();
  });

  function fromAddress() {
    const next = choices.find(choice => choice.hash === location.hash) || choices[0];
    select(next, 'print');
  }
  for (const button of controls.querySelectorAll('button')) {
    button.addEventListener('click', () => select(current, button.dataset.view));
  }
  detail.addEventListener('toggle', updateDetail);
  detail.hidden = false;
  window.addEventListener('hashchange', fromAddress);
  controls.hidden = false;
  fromAddress();
})();
