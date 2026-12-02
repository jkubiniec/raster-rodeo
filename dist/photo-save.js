(() => {
  'use strict';
  const dialog = document.getElementById('png-photos');
  const image = document.getElementById('png-photo-image');
  const share = document.getElementById('share-png-photo');
  const hint = document.getElementById('png-photo-hint');
  const download = document.getElementById('download-png-photo');
  const holdHint = 'Touch and hold the print, then choose Save to Photos or Save Image.';
  let file, url;

  function release() {
    image.removeAttribute('src');
    download.removeAttribute('href');
    if (url) URL.revokeObjectURL(url);
    url = null;
    file = null;
  }

  function present(blob, name) {
    const appleTouchDevice = /iP(?:hone|ad|od)/.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (!appleTouchDevice) return false;
    release();
    file = new File([blob], name, {type: 'image/png'});
    url = URL.createObjectURL(file);
    image.src = url;
    download.href = url;
    download.download = name;
    let canShare = false;
    try { canShare = Boolean(navigator.share && navigator.canShare?.({files: [file]})); } catch {}
    share.hidden = !canShare;
    hint.textContent = canShare ? 'Tap Share PNG, then choose Save Image in the share sheet.' : holdHint;
    dialog.showModal();
    return true;
  }

  share.addEventListener('click', async () => {
    // This fresh tap still has user activation even when printing took several seconds.
    try {
      await navigator.share({files: [file]});
    } catch (error) {
      if (error.name !== 'AbortError') hint.textContent = holdHint;
    }
  });
  document.getElementById('close-png-photos').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (!dialog.open) {
      release();
      document.getElementById('export-png').focus({preventScroll: true});
    }
  });
  globalThis.RodeoPhotos = Object.freeze({present});
})();
