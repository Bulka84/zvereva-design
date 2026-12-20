'use strict';

(() => {
  const viewer = $('.viewer');
  const stage = $('.view-stage');
  let photo = $('.view-image');
  const overlay = $('.view-ui');
  const info = $('.view-info');
  const discuss = $('.view-text a[href="#contacts"]');
  const fit = $('.view-fit');
  const galleryPager = $('.viewer .pager');
  const album = $('.view-album');
  const statusText = $('.view-status');
  const title = $('#view-title');
  const preview = document.createElement('div');
  preview.className = 'view-preview';
  preview.setAttribute('aria-hidden', 'true');
  preview.hidden = true;
  viewer.append(preview);
  const easing = 'cubic-bezier(.22,.72,.24,1)';
  const touch = matchMedia('(pointer: coarse)');
  let galleryNumbers = [];
  let selected = 0;
  let photoIndex = 0;
  let requestedIndex = 0;
  let requestId = 0;
  let originPhoto = null;
  let originIndex = 0;
  let showWhole = false;
  let fitOverride;
  let closing = false;
  let idleTimer;
  let previewButton;
  let flight;
  let sourceTitle;
  let travelAnimations = [];
  let drag;
  let dragged = false;
  let hiddenAtPress = false;

  // Keep the preview outside the horizontally scrolling strip so it is never clipped.
  function hidePreview() {
    previewButton = null;
    preview.hidden = true;
  }
  function previewPhoto(button, item) {
    if (closing || !viewer.open || viewer.classList.contains('expanded')) return;
    previewButton = button;
    const image = new Image();
    image.alt = '';
    image.onerror = () => { if (previewButton === button) hidePreview(); };
    image.onload = () => {
      if (previewButton !== button) return;
      const box = button.getBoundingClientRect();
      preview.replaceChildren(image);
      preview.hidden = false;
      const left = box.left + (box.width - preview.offsetWidth) / 2;
      preview.style.left = Math.max(12, Math.min(left, viewer.clientWidth - preview.offsetWidth - 12)) + 'px';
      preview.style.bottom = viewer.clientHeight - box.top + 10 + 'px';
    };
    image.src = item.thumb || item.src;
  }
  album.addEventListener('scroll', hidePreview);

  function wake(pointer = true) {
    clearTimeout(idleTimer);
    viewer.classList.remove('immersive');
    if (!pointer || !viewer.open || reduced.matches || closing || showWhole || viewer.classList.contains('expanded')) return;
    idleTimer = setTimeout(() => {
      if (previewButton || statusText.classList.contains('error') ||
          (matchMedia('(hover: hover)').matches && overlay.querySelector('button:hover, a:hover'))) return;
      viewer.classList.add('immersive');
    }, 3200);
  }
  viewer.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse') wake();
  });
  viewer.addEventListener('focusin', () => {
    if (viewer.classList.contains('immersive')) wake(false);
  });
  overlay.addEventListener('click', event => wake(event.detail > 0));

  function detailsOpen(open) {
    hidePreview();
    viewer.classList.toggle('expanded', open);
    info.setAttribute('aria-expanded', String(open));
    info.textContent = open ? 'Свернуть' : 'О проекте';
    $('#view-details').hidden = !open;
    $('.view-text').scrollTop = 0;
    if (showWhole) framePhoto();
  }

  // Keep the image at its native aspect ratio. Only the crop and a uniform scale change.
  function photoTransform(rect, position = '50% 50%', contain = false) {
    const { width, height } = photo;
    const [x, y] = position.split(' ').map(value => parseFloat(value) / 100);
    const scale = (contain ? Math.min : Math.max)(rect.width / width, rect.height / height);
    const left = rect.left + (rect.width - width * scale) * x;
    const top = rect.top + (rect.height - height * scale) * y;
    return 'translate3d(' + left + 'px,' + top + 'px,0) scale(' + scale + ')';
  }
  function framePhoto() {
    const project = projects[selected];
    photo.width = photo.naturalWidth || project.photos[photoIndex].width;
    photo.height = photo.naturalHeight || project.photos[photoIndex].height;
    const bounds = stage.getBoundingClientRect();
    // Keep the full composition when the screen and photo have opposite orientations.
    const opposite = (photo.height > photo.width && bounds.width > bounds.height) ||
      (photo.width > photo.height && bounds.height > bounds.width);
    showWhole = fitOverride ?? opposite;
    viewer.classList.toggle('whole', showWhole);
    const position = showWhole ? '50% 50%' : project.photos[photoIndex].position;
    // Let portrait shots use the full height whenever the controls fit in the margins.
    const margin = (bounds.width - bounds.height * photo.width / photo.height) / 2;
    const sideControls = showWhole && !viewer.classList.contains('expanded') &&
      bounds.width >= 960 && bounds.height > 540 && margin >= bounds.width * .225;
    viewer.classList.toggle('side-controls', sideControls);
    if (sideControls) {
      viewer.style.setProperty('--photo-margin', margin + 'px');
    } else if (showWhole) {
      // Keep the entire photograph clear of the captions and controls.
      const top = $('.view-bar').getBoundingClientRect().bottom + 8;
      const bottom = $('.view-text').getBoundingClientRect().top;
      bounds.y = top;
      bounds.height = Math.max(1, bottom - top);
    }
    photo.style.transform = photoTransform(bounds, position, showWhole);
    fit.textContent = showWhole ? 'Заполнить экран' : 'Весь кадр';
  }

  // Load the selected photo and its immediate neighbours.
  function imageFor(index) {
    const item = projects[selected].photos[index];
    if (!item.image) {
      const image = new Image();
      image.className = 'view-image';
      image.draggable = false;
      image.decoding = 'async';
      image.alt = item.alt;
      if (index === originIndex && originPhoto?.currentSrc) {
        image.style.backgroundImage = `url("${originPhoto.currentSrc}")`;
      }
      image.onload = () => {
        image.style.backgroundImage = '';
        if (viewer.open && image === photo) framePhoto();
      };
      image.src = item.src;
      item.image = image;
    }
    return item.image;
  }
  function updateAlbum() {
    const total = galleryNumbers.length;
    markNumber(galleryNumbers, photoIndex);
    const active = galleryNumbers[photoIndex];
    statusText.className = 'view-status visually-hidden';
    statusText.textContent = active.getAttribute('aria-label');
    if (total > 1) {
      imageFor((photoIndex + 1) % total);
      imageFor((photoIndex + total - 1) % total);
    }
  }
  function renderProject(index, start) {
    selected = index;
    photoIndex = requestedIndex = start;
    const project = projects[selected];
    photo = imageFor(start);
    photo.className = 'view-image';
    stage.replaceChildren(photo);
    title.textContent = project.title;
    $('.view-meta').textContent = project.info;
    $('#view-details p').textContent = project.description;
    $('#view-details .plan-link').hidden = !project.hasPlan;
    info.hidden = !project.description;
    discuss.textContent = info.hidden ? 'Обсудить' : 'Обсудить похожий проект';
    (info.hidden ? $('.view-heading') : $('#view-details')).append(discuss);
    galleryNumbers = project.photos.map((item, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = String(i + 1).padStart(2, '0');
      button.setAttribute('aria-label', `Фото ${i + 1} из ${project.photos.length}. ${item.alt}`);
      button.addEventListener('click', event => switchPhoto(i, event.detail > 0));
      button.addEventListener('pointerenter', event => {
        if (event.pointerType === 'mouse') previewPhoto(button, item);
      });
      button.addEventListener('focus', () => {
        if (button.matches(':focus-visible')) previewPhoto(button, item);
      });
      button.addEventListener('pointerleave', hidePreview);
      button.addEventListener('blur', hidePreview);
      return button;
    });
    galleryPager.replaceChildren(...galleryNumbers);
    galleryPager.style.setProperty('--count', galleryNumbers.length);
    album.hidden = galleryNumbers.length < 2;
    stage.classList.toggle('has-album', !album.hidden);
    album.scrollLeft = 0;
    updateAlbum();
    detailsOpen(false);
    framePhoto();
  }

  function stopTravel() {
    if (drag?.frame) {
      photo.style.transform = drag.frame;
      drag = null;
    }
    travelAnimations.forEach(animation => animation.cancel());
    travelAnimations = [];
    flight?.remove();
    flight = null;
    sourceTitle?.classList.remove('view-title-source');
    title.classList.remove('view-title-source');
    sourceTitle = null;
    const outgoing = stage.querySelector('.outgoing');
    if (outgoing) {
      outgoing.getAnimations().forEach(animation => animation.cancel());
      outgoing.remove();
    }
    photo.getAnimations().forEach(animation => animation.cancel());
  }

  // The original and destination titles may have different clipping ancestors.
  // A single temporary copy travels between their baselines inside the dialog.
  function moveTitle(timing) {
    const source = originPhoto?.closest('.project')?.querySelector('h3');
    if (!source) return;
    const a = source.getBoundingClientRect();
    const b = title.getBoundingClientRect();
    const from = getComputedStyle(source), to = getComputedStyle(title);
    const size = parseFloat(to.fontSize);
    const scale = parseFloat(from.fontSize) / size;
    // An off-screen or wrapped heading is better left in the normal crossfade.
    if (a.bottom < 0 || a.top >= viewer.clientHeight || b.bottom <= 0 ||
        a.height > size * scale * 1.5 || b.height > size * 1.5 || viewer.classList.contains('expanded')) return;
    flight = document.createElement('h2');
    flight.className = 'view-flight';
    flight.setAttribute('aria-hidden', 'true');
    flight.textContent = title.textContent;
    Object.assign(flight.style, { left: b.left + 'px', top: b.top + 'px', fontSize: to.fontSize,
      color: to.color, textShadow: to.textShadow });
    viewer.append(flight);
    sourceTitle = source;
    sourceTitle.classList.add('view-title-source');
    title.classList.add('view-title-source');
    const offset = 'translate(' + (a.left - b.left) + 'px,' + (a.top - b.top) + 'px) scale(' + scale + ')';
    travelAnimations.push(flight.animate([
      { transform: offset, color: from.color, textShadow: 'none' },
      { transform: 'none', color: to.color, textShadow: to.textShadow }
    ], timing));
  }

  // The clipping rectangle follows the thumbnail bounds, including its off-centre crop.
  function travel(opening) {
    const full = stage.getBoundingClientRect();
    const box = originPhoto?.parentElement?.getBoundingClientRect() ?? full;
    const visible = originPhoto?.isConnected && box.bottom > 0 && box.top < full.height;
    const duration = touch.matches ? (opening ? 280 : 200) : visible ? (opening ? 660 : 480) : 300;
    const controlsDuration = touch.matches ? 140 : 240;
    const timing = { duration, easing, fill: 'both',
      direction: opening ? 'normal' : 'reverse' };
    const mask = 'inset(' + [box.top, full.width - box.right, full.height - box.bottom, box.left].join('px ') + 'px)';
    if (visible) {
      const origin = photoTransform(originPhoto.getBoundingClientRect(), getComputedStyle(originPhoto).objectPosition);
      travelAnimations.push(photo.animate([{transform: origin}, {transform: photo.style.transform}], timing));
      if (!touch.matches) moveTitle(timing);
    }
    travelAnimations.push(overlay.animate([{opacity: 0}, {opacity: 1}], {
      ...timing, duration: controlsDuration, delay: opening ? duration - controlsDuration : 0
    }));
    // When returning from a different angle, blend back to the original thumbnail.
    const frames = visible ? [
      {clipPath: mask, opacity: photoIndex === originIndex ? 1 : 0},
      {opacity: 1, offset: .4},
      {clipPath: 'inset(0 0 0 0)', opacity: 1}
    ] : [{opacity: 0}, {opacity: 1}];
    const animation = stage.animate(frames, timing);
    travelAnimations.push(animation);
    return animation;
  }

  function showProject(index, origin, animate, start = 0) {
    if (viewer.open) return;
    originPhoto = origin;
    originIndex = start;
    fitOverride = undefined;
    viewer.showModal();
    scheduleSlide();
    renderProject(index, start);
    wake(animate);
    if (!animate || reduced.matches) return;
    const animation = travel(true);
    animation.onfinish = () => { if (!closing) stopTravel(); };
  }
  function finishClose() {
    requestId++;
    hidePreview();
    stopTravel();
    drag = null;
    viewer.close();
    wake(false);
    closing = false;
  }
  function closeProject() {
    if (closing || !viewer.open) return;
    if (reduced.matches) return finishClose();
    closing = true;
    clearTimeout(idleTimer);
    hidePreview();
    // Reverse in place if the visitor closes before the photo has finished opening.
    const [opening] = stage.getAnimations();
    if (opening) {
      opening.onfinish = finishClose;
      travelAnimations.forEach(animation => animation.reverse());
    } else {
      stopTravel();
      travel(false).onfinish = finishClose;
    }
  }
  function resizeViewer() {
    if (!viewer.open) return;
    if (closing) return finishClose();
    hidePreview();
    wake();
    stopTravel();
    framePhoto();
  }
  window.addEventListener('resize', resizeViewer);
  reduced.addEventListener('change', resizeViewer);
  viewer.addEventListener('cancel', event => { event.preventDefault(); closeProject(); });
  $('.viewer .close').addEventListener('click', closeProject);
  info.addEventListener('click', () => detailsOpen($('#view-details').hidden));
  fit.addEventListener('click', event => {
    if (closing) return;
    const start = getComputedStyle(photo).transform;
    stopTravel();
    fitOverride = !showWhole;
    framePhoto();
    if (!reduced.matches && event.detail) {
      photo.animate([{transform: start}, {transform: photo.style.transform}],
        {duration: touch.matches ? 240 : 400, easing: 'cubic-bezier(.32,.72,0,1)'});
    }
  });

  // A small amount of overscan keeps the edge of a moving frame outside the screen.
  function drift(transform, amount, width = stage.clientWidth, height = stage.clientHeight) {
    const margin = Math.abs(amount);
    const left = (amount - margin) * width;
    const top = -margin * height;
    return 'translate3d(' + left + 'px,' + top + 'px,0) scale(' + (1 + 2 * margin) + ') ' + transform;
  }

  async function switchPhoto(index, animate = true, speed = 0) {
    if (closing || !viewer.open || album.hidden) return;
    const total = galleryNumbers.length;
    const next = (index + total) % total;
    const direction = index > requestedIndex ? 1 : -1;
    const id = ++requestId;
    requestedIndex = next;
    if (next === photoIndex) return;
    const incoming = imageFor(next);
    try {
      await incoming.decode();
    } catch {
      if (id !== requestId || closing) return;
      requestedIndex = photoIndex;
      projects[selected].photos[next].image = null;
      statusText.className = 'view-status error';
      statusText.textContent = 'Не удалось загрузить фото. Нажмите на его номер ещё раз.';
      return;
    }
    if (id !== requestId || closing) return;
    const start = getComputedStyle(photo).transform;
    stopTravel();
    const outgoing = photo;
    photo = incoming;
    photo.className = 'view-image';
    photoIndex = next;
    stage.prepend(photo);
    framePhoto();
    updateAlbum();
    if (galleryNumbers.includes(document.activeElement)) {
      galleryNumbers[next].focus({preventScroll: true});
    }
    if (!animate || reduced.matches) {
      outgoing.remove();
      return;
    }
    outgoing.className = 'outgoing';
    const duration = touch.matches ? 260 - 60 * Math.min(1, speed) : 580 - 180 * Math.min(1, speed);
    const distance = showWhole ? 0 : direction * .027;
    photo.animate([
      { transform: drift(photo.style.transform, distance) },
      { transform: drift(photo.style.transform, 0) }
    ], { duration, easing });
    const fade = outgoing.animate([
      { opacity: 1, transform: start },
      { opacity: 0, transform: drift(outgoing.style.transform, -distance * 1.65) }
    ], { duration: duration * .83, easing });
    fade.onfinish = () => { if (outgoing !== photo) outgoing.remove(); };
  }

  // Follow a horizontal drag while leaving vertical gestures and pinch zoom to the browser.
  stage.addEventListener('pointerdown', event => {
    if (!event.isPrimary || closing) return;
    dragged = false;
    hiddenAtPress = viewer.classList.contains('immersive');
    if (event.button !== 0 || album.hidden) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp };
    stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId || closing) return;
    const dx = event.clientX - drag.x;
    if (!dragged) {
      if (Math.abs(dx) < Math.max(8, Math.abs(event.clientY - drag.y) * 1.4)) return;
      dragged = true;
      // A late decode from the last swipe must not take over this gesture.
      requestId++;
      stopTravel();
      wake();
      drag.frame = photo.style.transform;
      drag.width = stage.clientWidth;
      drag.height = stage.clientHeight;
    }
    if (!showWhole && !reduced.matches) {
      photo.style.transform = drift(drag.frame, .043 * Math.tanh(dx / drag.width * 3), drag.width, drag.height);
    }
  });
  function release(event) {
    if (drag?.id !== event.pointerId) return;
    const { x, time, frame } = drag;
    drag = null;
    if (!frame) return;
    const dx = event.clientX - x;
    const speed = Math.abs(dx) / Math.max(30, event.timeStamp - time);
    const start = photo.style.transform;
    photo.style.transform = frame;
    const commit = event.type === 'pointerup' && (Math.abs(dx) > 48 || (Math.abs(dx) > 16 && speed > .4));
    const settle = start !== frame && !reduced.matches
      ? photo.animate([{transform: start}, {transform: drift(frame, 0)}], {duration: 200, easing}) : null;
    if (!commit) {
      requestedIndex = photoIndex;
      return;
    }
    // Keep the release position until the next photo is decoded. A successful
    // handoff cancels this animation in stopTravel; only a failed switch rebounds.
    settle?.pause();
    switchPhoto(requestedIndex - Math.sign(dx), true, speed).finally(() => {
      if (settle?.playState === 'paused') settle.play();
    });
  }
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
  stage.addEventListener('lostpointercapture', release);
  stage.addEventListener('click', event => {
    if (dragged) return;
    const asleep = hiddenAtPress || viewer.classList.contains('immersive');
    wake();
    const x = event.clientX / stage.clientWidth;
    if (album.hidden || (x >= 1/3 && x <= 2/3)) {
      if (!asleep) closeProject();
    } else switchPhoto(requestedIndex + (x < 1/3 ? -1 : 1));
  });
  viewer.addEventListener('keydown', event => {
    wake(false);
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    switchPhoto(requestedIndex + (event.key === 'ArrowRight' ? 1 : -1), false);
  });
  document.querySelectorAll('a[data-project][data-photo]').forEach(link => {
    link.setAttribute('aria-haspopup', 'dialog');
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      link.focus({ preventScroll: true });
      const origin = link.querySelector('img.active') ?? link.querySelector('img');
      showProject(Number(link.dataset.project), origin, event.detail > 0, Number(link.dataset.photo));
    });
  });
  $('.caption').addEventListener('click', event => {
    const { project, photo: start } = slides[current].dataset;
    if (!projects[project]) return;
    showProject(Number(project), null, event.detail > 0, Number(start));
  });
  discuss.addEventListener('click', () => {
    suggestBrief('Мне понравился проект «' + title.textContent + '». ');
    finishClose();
  });
})();
