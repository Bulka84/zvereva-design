'use strict';

const touch = matchMedia('(pointer: coarse)');

// A floor plan can already sit above an open project. Each dialog keeps its own
// photo, navigation and animations so closing a room restores the previous view.
function createGallery(viewer) {
  const find = selector => viewer.querySelector(selector);
  const stage = find('.view-stage');
  const plan = viewer.closest('.floor-plan');
  let returnToPlan;
  let photo = find('.view-image');
  const overlay = find('.view-ui');
  const info = find('.view-info');
  const details = find('#view-details');
  const discuss = find('.view-text a[href="#contacts"]');
  const fit = find('.view-fit');
  const galleryPager = find('.pager');
  const album = find('.view-album');
  const statusText = find('.view-status');
  const title = find('.view-heading h2');
  const preview = document.createElement('div');
  preview.className = 'view-preview';
  preview.setAttribute('aria-hidden', 'true');
  preview.hidden = true;
  viewer.append(preview);
  const easing = 'cubic-bezier(.22,.72,.24,1)';
  let galleryNumbers = [];
  let project;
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
  let loadingFull;
  let neighbourFrame;
  let stageBounds;
  const decodes = new WeakMap();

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
    details.hidden = !open;
    find('.view-text').scrollTop = 0;
    if (showWhole) reframeViewer();
  }

  // Keep the image at its native aspect ratio. Only the crop and a uniform scale change.
  function photoTransform(rect, position = '50% 50%', contain = false) {
    const width = Number(photo.getAttribute('width'));
    const height = Number(photo.getAttribute('height'));
    const [x, y] = position.split(' ').map(value => parseFloat(value) / 100);
    const scale = (contain ? Math.min : Math.max)(rect.width / width, rect.height / height);
    const left = rect.left + (rect.width - width * scale) * x;
    const top = rect.top + (rect.height - height * scale) * y;
    return 'translate3d(' + left + 'px,' + top + 'px,0) scale(' + scale + ')';
  }
  function framePhoto() {
    const bounds = stageBounds;
    const item = project.photos[photoIndex];
    // On high-DPI phones the native image can be several times the viewport in
    // CSS pixels. Keep the composited layer close to the visible crop, even
    // while showing a thumbnail. The final image uses the full-resolution file.
    const base = touch.matches ? Math.min(1, Math.max(bounds.width / item.width, bounds.height / item.height)) : 1;
    const width = Math.round(item.width * base);
    const height = Math.round(item.height * base);
    photo.width = width;
    photo.height = height;
    // Keep the full composition when the screen and photo have opposite orientations.
    const opposite = (height > width && bounds.width > bounds.height) ||
      (width > height && bounds.height > bounds.width);
    showWhole = fitOverride ?? opposite;
    viewer.classList.toggle('whole', showWhole);
    const position = showWhole ? '50% 50%' : item.position;
    let area = bounds;
    // Let portrait shots use the full height whenever the controls fit in the margins.
    const margin = (bounds.width - bounds.height * width / height) / 2;
    const sideControls = showWhole && !viewer.classList.contains('expanded') &&
      bounds.width >= 960 && bounds.height > 540 && margin >= bounds.width * .225;
    viewer.classList.toggle('side-controls', sideControls);
    if (sideControls) {
      viewer.style.setProperty('--photo-margin', margin + 'px');
    } else if (showWhole) {
      // Keep the entire photograph clear of the captions and controls.
      const top = find('.view-bar').getBoundingClientRect().bottom + 8;
      const text = find('.view-text').getBoundingClientRect();
      const beside = text.left > bounds.left + 1;
      area = {
        left: bounds.left, top,
        width: beside ? text.left - bounds.left : bounds.width,
        height: Math.max(1, (beside ? bounds.bottom - 8 : text.top) - top)
      };
    }
    photo.style.transform = photoTransform(area, position, showWhole);
    const label = showWhole ? 'Заполнить экран' : 'Весь кадр';
    if (fit.textContent !== label) fit.textContent = label;
  }

  // Keep the frame responsive while the selected original downloads. A late
  // decode must not change the image after a swipe or reopening the viewer.
  function stopLoading() {
    cancelAnimationFrame(neighbourFrame);
    loadingFull?.removeAttribute('src');
    loadingFull = null;
  }
  // On touch, share a pending decode with a fast swipe. A completed decode
  // returns true synchronously so the handoff can run in the pointerup task.
  function prepare(image) {
    if (touch.matches && decodes.has(image)) return decodes.get(image);
    const task = image.decode().then(() => {
      if (touch.matches) decodes.set(image, true);
      return true;
    }, () => {
      decodes.delete(image);
      return false;
    });
    if (touch.matches) decodes.set(image, task);
    return task;
  }
  async function loadOriginal(item, image) {
    const full = new Image();
    loadingFull = full;
    full.decoding = 'async';
    full.src = item.src;
    if (!await prepare(full)) {
      if (loadingFull === full && photo === image && !closing) {
        loadingFull = null;
        statusText.className = 'view-status error';
        statusText.textContent = 'Не удалось загрузить полный размер. Открыта миниатюра.';
      }
      return;
    }
    // Keep a single texture throughout each gesture and transition. Reuse
    // the decoded element instead of assigning the URL to a second image.
    while (loadingFull === full && photo === image && !closing) {
      if (drag) {
        await new Promise(resolve => { drag.onRelease = resolve; });
        continue;
      }
      const motion = image.getAnimations().find(animation => animation.playState === 'running');
      if (motion) {
        await motion.finished.catch(() => {});
        continue;
      }
      loadingFull = null;
      full.alt = image.alt;
      full.className = 'view-image';
      full.draggable = false;
      full.width = Number(image.getAttribute('width'));
      full.height = Number(image.getAttribute('height'));
      full.style.transform = image.style.transform;
      image.replaceWith(full);
      photo = item.image = full;
      return;
    }
  }
  function imageFor(index) {
    const item = project.photos[index];
    if (!item.image) {
      const cached = touch.matches && !originPhoto && index === originIndex && takeThumbnail(item.thumb);
      const image = cached || new Image();
      image.className = 'view-image';
      image.draggable = false;
      image.decoding = 'async';
      image.alt = item.alt;
      if (touch.matches) {
        const origin = index === originIndex && originPhoto?.complete && originPhoto.naturalWidth
          ? originPhoto.currentSrc : '';
        if (!cached) image.src = origin || item.thumb || item.src;
        image.onerror = () => {
          image.onerror = null;
          if (image.getAttribute('src') !== item.src) image.src = item.src;
        };
        item.image = image;
        return image;
      }
      if (!details && index === originIndex) {
        image.style.backgroundImage = `url("${item.thumb}")`;
      } else if (index === originIndex && originPhoto?.currentSrc) {
        image.style.backgroundImage = `url("${originPhoto.currentSrc}")`;
      }
      image.onload = async () => {
        if (image.style.backgroundImage) {
          // Keep the preview in place while the browser decodes the larger frame.
          try { await image.decode(); } catch { return; }
        }
        image.style.backgroundImage = '';
        if (viewer.open && image === photo) framePhoto();
      };
      if (!details && index === originIndex) {
        image.onerror = () => {
          if (!viewer.open || image !== photo) return;
          image.onerror = null;
          image.src = item.thumb;
          statusText.className = 'view-status error';
          statusText.textContent = 'Не удалось загрузить полный размер. Открыта миниатюра.';
        };
      }
      image.src = item.src;
      item.image = image;
    }
    return item.image;
  }
  function updateAlbum() {
    markNumber(galleryNumbers, photoIndex);
    const active = galleryNumbers[photoIndex];
    statusText.className = 'view-status visually-hidden';
    statusText.textContent = active.getAttribute('aria-label');
    const total = galleryNumbers.length;
    if (touch.matches) {
      stopLoading();
      const item = project.photos[photoIndex];
      if (photo.src !== new URL(item.src, document.baseURI).href) loadOriginal(item, photo);
      const next = (photoIndex + 1) % total, prev = (photoIndex + total - 1) % total;
      project.photos.forEach((frame, i) => {
        if (i !== photoIndex && i !== next && i !== prev) frame.image = null;
      });
      if (total > 1 && !navigator.connection?.saveData) {
        neighbourFrame = requestAnimationFrame(() => {
          if (closing || !viewer.open || requestedIndex !== photoIndex) return;
          for (const i of new Set([next, prev])) {
            if (project.photos[i].thumb) prepare(imageFor(i));
          }
        });
      }
    } else if (total > 1 && details) {
      imageFor((photoIndex + 1) % total);
      imageFor((photoIndex + total - 1) % total);
    }
  }
  function renderProject(item, origin, start) {
    originPhoto = origin;
    originIndex = start;
    fitOverride = undefined;
    showWhole = false;
    project = item;
    photoIndex = requestedIndex = start;
    photo = imageFor(start);
    photo.className = 'view-image';
    stage.replaceChildren(photo);
    title.textContent = project.title;
    find('.view-meta').textContent = project.info;
    if (details) {
      find('#view-details p').textContent = project.description;
      const link = find('#view-details .plan-link');
      link.hidden = !project.planLink;
      if (project.planLink) {
        link.dataset.openPlan = project.planLink.dataset.openPlan;
        link.href = project.planLink.href;
        link.textContent = project.planLink.textContent;
      }
      info.hidden = !project.description && !project.planLink;
      discuss.textContent = info.hidden ? 'Обсудить' : 'Обсудить похожий проект';
      (info.hidden ? find('.view-heading') : details).append(discuss);
    }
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
    if (details && !details.hidden) detailsOpen(false);
  }

  // Safari can lay out the first frame during a tap. Until the click, the
  // viewer stays invisible and inert, and the page remains scrollable.
  let pending;
  function clearPress() {
    if (!pending) return;
    clearTimeout(pending.timer);
    cancelAnimationFrame(pending.frame);
    pending = null;
    if (!viewer.classList.contains('primed')) return;
    viewer.classList.remove('primed');
    if (viewer.open) return;
    viewer.inert = false;
    stage.replaceChildren();
    galleryPager.replaceChildren();
    project.photos[photoIndex].image = null;
    photo = null;
    galleryNumbers = [];
  }
  function prime(event, item, origin, start = 0) {
    if (!touch.matches || viewer.open || event.button !== 0 || !event.isPrimary ||
        !item?.photos[start] || navigator.connection?.saveData) return;
    clearPress();
    const press = { item, origin, start, src: origin?.currentSrc };
    pending = press;
    press.timer = setTimeout(clearPress, 1200);
    // A scroll can cancel the gesture before the next refresh.
    press.frame = requestAnimationFrame(() => {
      if (press !== pending) return;
      renderProject(item, origin, start);
      viewer.inert = true;
      viewer.classList.add('primed');
      stageBounds = stage.getBoundingClientRect();
      album.scrollLeft = 0;
      framePhoto();
      prepare(photo);
    });
  }
  window.addEventListener('pointercancel', clearPress, {passive: true});
  window.addEventListener('pagehide', clearPress);

  function endDrag() {
    drag?.onRelease?.();
    drag = null;
  }
  function stopTravel() {
    if (drag?.frame) {
      photo.style.transform = drag.frame;
      endDrag();
    }
    travelAnimations.forEach(animation => {
      animation.onfinish = null;
      animation.cancel();
    });
    travelAnimations = [];
    flight?.remove();
    flight = null;
    sourceTitle?.classList.remove('view-title-source');
    title.classList.remove('view-title-source');
    sourceTitle = null;
    const outgoing = stage.querySelector('.outgoing');
    if (outgoing) {
      outgoing.getAnimations().forEach(animation => {
        animation.onfinish = null;
        animation.cancel();
      });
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
    // Avoid animating a full-screen clipping mask on iOS. The zoom and fade
    // can run on the compositor and reverse if the user immediately closes.
    if (touch.matches) {
      const timing = { duration: opening ? 195 : 155, easing, fill: 'both',
        direction: opening ? 'normal' : 'reverse' };
      const animation = viewer.animate([{opacity: 0}, {opacity: 1}], timing);
      travelAnimations.push(animation);
      const transform = photo.style.transform;
      travelAnimations.push(photo.animate([
        { transform: drift(transform, .012) }, { transform: drift(transform, 0) }
      ], timing));
      return animation;
    }
    const full = stage.getBoundingClientRect();
    const box = originPhoto?.parentElement?.getBoundingClientRect() ?? full;
    const visible = originPhoto?.isConnected && box.bottom > 0 && box.top < full.height;
    const duration = visible ? (opening ? 660 : 480) : 300;
    const controlsDuration = 240;
    const timing = { duration, easing, fill: 'both',
      direction: opening ? 'normal' : 'reverse' };
    const mask = 'inset(' + [box.top, full.width - box.right, full.height - box.bottom, box.left].join('px ') + 'px)';
    if (visible) {
      const origin = photoTransform(originPhoto.getBoundingClientRect(), getComputedStyle(originPhoto).objectPosition);
      travelAnimations.push(photo.animate([{transform: origin}, {transform: photo.style.transform}], timing));
      moveTitle(timing);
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

  function showProject(item, origin, animate, start = 0, opener = null) {
    if (viewer.open) return;
    const prepared = pending && viewer.classList.contains('primed') &&
      pending.item === item && pending.start === start && pending.origin === origin &&
      pending.src === origin?.currentSrc;
    if (!prepared) {
      clearPress();
      renderProject(item, origin, start);
    }
    if (prepared) viewer.inert = false;
    // The plan already owns the modal layer. On touch, keep it in place
    // and disable just its active floor while the room covers the viewport.
    if (plan && touch.matches && plan.open && opener) {
      const section = opener.closest('[data-plan]');
      viewer.show();
      section.inert = true;
      returnToPlan = () => {
        section.inert = false;
        if (plan.open) opener.focus({preventScroll: true});
      };
    } else {
      viewer.showModal();
    }
    clearPress();
    if (prepared && !viewer.contains(document.activeElement)) find('.close').focus({preventScroll: true});
    const bounds = stage.getBoundingClientRect();
    if (!prepared) album.scrollLeft = 0;
    if (!prepared || bounds.width !== stageBounds.width || bounds.height !== stageBounds.height) {
      stageBounds = bounds;
      framePhoto();
    }
    updateAlbum();
    scheduleSlide();
    wake(animate);
    if (!animate || reduced.matches) return;
    const animation = travel(true);
    animation.onfinish = () => { if (!closing) stopTravel(); };
  }
  function finishClose() {
    requestId++;
    stopLoading();
    hidePreview();
    stopTravel();
    endDrag();
    viewer.close();
    returnToPlan?.();
    returnToPlan = null;
    if (!details || touch.matches) {
      stage.replaceChildren();
      galleryPager.replaceChildren();
      preview.replaceChildren();
      for (const item of project.photos) item.image = null;
      photo = null;
      galleryNumbers = [];
    }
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
    const opening = travelAnimations.find(animation =>
      animation.effect.target === stage || animation.effect.target === viewer);
    if (opening) {
      opening.onfinish = finishClose;
      travelAnimations.forEach(animation => animation.reverse());
    } else {
      stopTravel();
      travel(false).onfinish = finishClose;
    }
  }
  function reframeViewer() {
    framePhoto();
    // Rotation or a change of viewing mode can narrow the strip without
    // changing the selected photograph.
    if (!album.hidden) revealNumber(galleryNumbers[photoIndex]);
  }
  function resizeViewer(event) {
    if (!viewer.open) return;
    const bounds = stage.getBoundingClientRect();
    if (event.type === 'resize' && bounds.width === stageBounds.width && bounds.height === stageBounds.height) return;
    stageBounds = bounds;
    if (closing) return finishClose();
    hidePreview();
    wake();
    stopTravel();
    reframeViewer();
  }
  window.addEventListener('resize', resizeViewer);
  reduced.addEventListener('change', resizeViewer);
  viewer.addEventListener('cancel', event => { event.preventDefault(); closeProject(); });
  if (plan) {
    // Escape is delivered to the parent modal when the room uses show().
    plan.addEventListener('cancel', event => {
      if (!returnToPlan) return;
      event.preventDefault();
      closeProject();
    });
    plan.addEventListener('close', () => {
      clearPress();
      if (viewer.open) finishClose();
    });
  }
  find('.close').addEventListener('click', closeProject);
  info?.addEventListener('click', () => detailsOpen(details.hidden));
  fit.addEventListener('click', event => {
    if (closing) return;
    const start = getComputedStyle(photo).transform;
    stopTravel();
    fitOverride = !showWhole;
    reframeViewer();
    if (!reduced.matches && event.detail) {
      photo.animate([{transform: start}, {transform: photo.style.transform}],
        {duration: touch.matches ? 240 : 400, easing: 'cubic-bezier(.32,.72,0,1)'});
    }
  });

  // A small amount of overscan keeps the edge of a moving frame outside the screen.
  function drift(transform, amount, width = stageBounds.width, height = stageBounds.height) {
    const margin = Math.abs(amount);
    const left = (amount - margin) * width;
    const top = -margin * height;
    return 'translate3d(' + left + 'px,' + top + 'px,0) scale(' + (1 + 2 * margin) + ') ' + transform;
  }

  function rebound(start) {
    if (start && start !== photo.style.transform && !reduced.matches) {
      photo.animate([{transform: start}, {transform: drift(photo.style.transform, 0)}], {duration: 200, easing});
    }
  }
  async function switchPhoto(index, animate = true, speed = 0, releaseStart) {
    if (closing || !viewer.open || album.hidden) return;
    const total = galleryNumbers.length;
    const next = (index + total) % total;
    const direction = index > requestedIndex ? 1 : -1;
    const id = ++requestId;
    requestedIndex = next;
    if (next === photoIndex) return rebound(releaseStart);
    const incoming = imageFor(next);
    const decoded = prepare(incoming);
    if (decoded !== true) {
      // On a slow connection ease back while loading. An already prepared
      // neighbour takes over directly from the last position of the finger.
      rebound(releaseStart);
      releaseStart = null;
      const loaded = await decoded;
      if (id !== requestId || closing) return;
      if (!loaded) {
        requestedIndex = photoIndex;
        project.photos[next].image = null;
        statusText.className = 'view-status error';
        statusText.textContent = 'Не удалось загрузить фото. Нажмите на его номер ещё раз.';
        return;
      }
    }
    const start = releaseStart || (photo.getAnimations().length ? getComputedStyle(photo).transform : photo.style.transform);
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
    ], { duration: duration * .83, easing, fill: 'forwards' });
    fade.onfinish = () => {
      if (outgoing !== photo) outgoing.remove();
      fade.cancel();
    };
  }

  // Follow a horizontal drag while leaving vertical gestures and pinch zoom to the browser.
  stage.addEventListener('pointerdown', event => {
    if (!event.isPrimary || closing) return;
    dragged = false;
    hiddenAtPress = viewer.classList.contains('immersive');
    if (event.button !== 0) return;
    endDrag();
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp };
    stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId || closing || album.hidden) return;
    const dx = event.clientX - drag.x;
    if (!dragged) {
      if (Math.abs(dx) < Math.max(8, Math.abs(event.clientY - drag.y) * 1.4)) return;
      dragged = true;
      // A late decode from the last swipe must not take over this gesture.
      requestId++;
      // When the user changes direction mid-transition, take over at the
      // visible position and let the previous frame finish fading out.
      if (touch.matches && !travelAnimations.length) {
        const motion = photo.getAnimations();
        if (motion.length) {
          drag.start = getComputedStyle(photo).transform;
          motion.forEach(animation => animation.cancel());
        }
      } else {
        stopTravel();
      }
      wake();
      drag.frame = photo.style.transform;
      drag.width = stageBounds.width;
      drag.height = stageBounds.height;
    }
    if (!showWhole && !reduced.matches) {
      photo.style.transform = drift(drag.start || drag.frame, .043 * Math.tanh(dx / drag.width * 3), drag.width, drag.height);
    }
  });
  function release(event) {
    if (drag?.id !== event.pointerId) return;
    const { x, time, frame } = drag;
    endDrag();
    if (!frame) return;
    const dx = event.clientX - x;
    const speed = Math.abs(dx) / Math.max(30, event.timeStamp - time);
    const start = photo.style.transform;
    photo.style.transform = frame;
    const commit = event.type === 'pointerup' && (Math.abs(dx) > 48 || (Math.abs(dx) > 16 && speed > .4));
    if (!commit) {
      requestedIndex = photoIndex;
      return rebound(start);
    }
    switchPhoto(requestedIndex - Math.sign(dx), true, speed, start);
  }
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
  stage.addEventListener('lostpointercapture', release);
  stage.addEventListener('click', event => {
    if (dragged) return;
    const asleep = hiddenAtPress || viewer.classList.contains('immersive');
    wake();
    const x = event.clientX / stageBounds.width;
    if (album.hidden || (x >= 1/3 && x <= 2/3)) {
      if (!asleep) closeProject();
    } else switchPhoto(requestedIndex + (x < 1/3 ? -1 : 1));
  });
  viewer.addEventListener('keydown', event => {
    if (returnToPlan && event.key === 'Escape') {
      event.preventDefault();
      closeProject();
      return;
    }
    wake(false);
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    switchPhoto(requestedIndex + (event.key === 'ArrowRight' ? 1 : -1), false);
  });
  discuss?.addEventListener('click', () => {
    suggestBrief('Мне понравился проект «' + title.textContent + '». ');
    finishClose();
  });
  return { show: showProject, prime };
}

// One floating thumbnail for the entire plan, including its numbered buttons.
function bindRoomPreview(rooms) {
  const preview = document.createElement('div');
  preview.className = 'room-preview';
  preview.setAttribute('aria-hidden', 'true');
  floorPlan.append(preview);
  const gap = 24, edge = 12;
  let current, timer, frame, x, y, width, height, preferLeft, anchorY;

  function position() {
    frame = null;
    const useLeft = x + gap + width > innerWidth - edge || (preferLeft && x - gap - width >= edge);
    const left = useLeft ? x - gap - width : x + gap;
    const top = Math.min(innerHeight - height - edge, y - anchorY);
    preview.style.transform = `translate3d(${Math.max(edge, left)}px,${Math.max(edge, top)}px,0)`;
  }
  function hide() {
    if (!current) return;
    current = null;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    frame = null;
    preview.classList.remove('visible');
  }
  async function show(room) {
    const image = galleryThumbnail(room.thumb);
    try { await image.decode(); } catch { return; }
    if (room !== current || !floorPlan.open) return;
    preview.replaceChildren(image);
    width = preview.offsetWidth;
    height = preview.offsetHeight;
    // Choose an anchor on entry so the preview won't jump across the cursor.
    const map = room.zone.ownerSVGElement.getBoundingClientRect();
    preferLeft = room.zone.getBoundingClientRect().right + width + gap > map.right;
    const number = room.marker.getBoundingClientRect();
    anchorY = height / 2;
    if (y < number.top && y > height + edge) anchorY = height;
    if (y > number.bottom && y + height < innerHeight - edge) anchorY = 0;
    position();
    preview.classList.add('visible');
  }
  floorPlan.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || event.buttons) return hide();
    const hit = event.target.closest('[data-zone], .room-number');
    const room = hit && rooms.get(hit.dataset.zone || hit.dataset.room);
    if (!room) return hide();
    x = event.clientX;
    y = event.clientY;
    if (current !== room) {
      hide();
      current = room;
      // Skip rooms crossed in passing. Moving over the number keeps the same preview.
      timer = setTimeout(() => show(room), 100);
    } else if (!frame && preview.classList.contains('visible')) {
      frame = requestAnimationFrame(position);
    }
  });
  for (const type of ['pointerleave', 'pointerdown', 'pointercancel', 'keydown', 'scroll', 'change', 'close']) {
    floorPlan.addEventListener(type, hide);
  }
  window.addEventListener('blur', hide);
  window.addEventListener('resize', hide);
}

(() => {
  const { show: showProject, prime: primeProject } = createGallery($('.viewer:not(.room-viewer)'));
  const sample = $('.material-view');
  const tapToPreview = matchMedia('(hover: none), (pointer: coarse), (max-width: 700px)');
  function showSample(link, project, index) {
    sample.querySelector('.material-swatch').dataset.texture = link.querySelector('.material-swatch').dataset.texture;
    sample.querySelector('h2').textContent = link.querySelector('.material-name').textContent;
    const interior = sample.querySelector('.material-interior');
    interior.onpointerdown = event => primeProject(event, project, null, index);
    interior.onclick = () => {
      sample.close();
      showProject(project, null, true, index);
    };
    sample.showModal();
    scheduleSlide();
  }
  sample.addEventListener('click', event => {
    if (event.target === sample) sample.close();
  });
  document.querySelectorAll('a[data-project][data-photo]').forEach(link => {
    link.setAttribute('aria-haspopup', 'dialog');
    const material = link.classList.contains('material');
    const originPhoto = () => link.querySelector('img.active') ?? link.querySelector('img');
    if (material) {
      const desktopLabel = link.getAttribute('aria-label');
      const touchLabel = link.querySelector('.material-name').textContent + '. Увеличить образец';
      const updateLabel = () => link.setAttribute('aria-label', tapToPreview.matches ? touchLabel : desktopLabel);
      tapToPreview.addEventListener('change', updateLabel);
      updateLabel();
    } else {
      link.addEventListener('pointerdown', event => {
        primeProject(event, projects[link.dataset.project], originPhoto(), Number(link.dataset.photo));
      }, {passive: true});
    }
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      link.focus({ preventScroll: true });
      const project = projects[Number(link.dataset.project)];
      const index = Number(link.dataset.photo);
      if (material && (tapToPreview.matches || event.pointerType === 'touch')) {
        return showSample(link, project, index);
      }
      showProject(project, originPhoto(), event.detail > 0, index);
    });
  });
  $('.caption').addEventListener('pointerdown', event => {
    const { project, photo } = slides[current].dataset;
    primeProject(event, projects[project], null, Number(photo));
  }, {passive: true});
  $('.caption').addEventListener('click', event => {
    const { project, photo: start } = slides[current].dataset;
    if (!projects[project]) return;
    showProject(projects[project], null, event.detail > 0, Number(start));
  });

  const { show: showRoom, prime: primeRoom } = createGallery($('.room-viewer'));
  const furniture = $('.furniture');
  const previews = new Map();
  let hovered, focused;
  let highlighted = [];
  function highlightRoom() {
    const next = hovered || focused || [];
    if (next === highlighted) return;
    for (const part of highlighted) part.classList.remove('paired');
    for (const part of next) part.classList.add('paired');
    highlighted = next;
  }
  for (const row of floorPlan.querySelectorAll('.room-name[data-room]')) {
    const marker = floorPlan.querySelector('.room-number[data-room="' + row.dataset.room + '"]');
    const zone = floorPlan.querySelector('[data-zone="' + row.dataset.room + '"]');
    const template = row.nextElementSibling;
    const floor = row.closest('ol').getAttribute('aria-label');
    const room = {
      title: row.dataset.title,
      info: [floor, row.lastElementChild.textContent].filter(Boolean).join(' · '),
      photos: galleryPhotos(template)
    };
    const thumb = room.photos[0]?.thumb;
    if (thumb) previews.set(row.dataset.room, { zone, marker, thumb });
    const parts = [zone, marker, row];
    for (const part of parts) {
      part.addEventListener('pointerdown', event => primeRoom(event, room, null), {passive: true});
      part.addEventListener('pointerenter', event => {
        if (event.pointerType === 'touch') return;
        hovered = parts;
        highlightRoom();
      });
      part.addEventListener('pointerleave', () => {
        if (hovered === parts) hovered = null;
        highlightRoom();
      });
      // Some browsers make SVG paths tabbable when they have focus listeners.
      if (part !== zone) {
        part.addEventListener('focus', () => {
          if (!part.matches(':focus-visible')) return;
          hovered = null;
          focused = parts;
          highlightRoom();
        });
        part.addEventListener('blur', () => {
          focused = null;
          highlightRoom();
        });
      }
      part.addEventListener('click', event => {
        // The contour extends the button's hit area without another tab stop.
        const opener = part === zone ? marker : part;
        opener.focus({preventScroll: true});
        if (room.photos.length) {
          showRoom(room, null, event.detail > 0, 0, opener);
        } else {
          furniture.querySelector('.sketch-content').replaceChildren(template.content.cloneNode(true));
          furniture.showModal();
        }
      });
    }
  }
  bindRoomPreview(previews);
})();
