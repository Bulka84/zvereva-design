'use strict';

const $ = selector => document.querySelector(selector);
const header = $('.masthead');
const menu = $('.menu');
const hero = $('.hero');
const slides = [...document.querySelectorAll('.scene')];
const posters = slides.map(scene => scene.querySelector('img'));
const portrait = matchMedia($('.scenes').dataset.phoneMedia);
const numbers = [...hero.querySelectorAll('.pager button')];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const desktopMotion = matchMedia('(min-width: 1001px) and (hover: hover) and (pointer: fine)');
const form = $('#request');
function galleryPhotos(template) {
  return [...template.content.querySelectorAll('img')].map(img => ({
    src: img.getAttribute('src'),
    thumb: img.dataset.thumb,
    alt: img.alt,
    width: Number(img.getAttribute('width')),
    height: Number(img.getAttribute('height')),
    position: img.dataset.position
  }));
}
const projects = [...document.querySelectorAll('.project')].map(article => {
  return {
    photos: galleryPhotos(article.querySelector('.project-photos')),
    planLink: article.querySelector('[data-open-plan]'),
    title: article.querySelector('h3').textContent,
    info: article.querySelector('.project-meta').textContent,
    description: article.querySelector('.project-description').textContent
  };
});
let current = 0;
let requestedSlide = 0;
const pauseButton = $('.hero-pause');
const slideInterval = Number(hero.dataset.interval || 7) * 1000;
hero.style.setProperty('--interval', slideInterval + 'ms');
let slideTimer;
let paused = false;
let heroVisible = false;
let pressing = false;

function canPlay() {
  return heroVisible && !paused && !pressing && !reduced.matches &&
    !document.hidden && !header.classList.contains('menu-open') && !$('dialog[open]');
}

function releaseFilm(film) {
  if (!film) return;
  film.pause();
  film.remove();
  film.removeAttribute('src');
  film.load();
}

// Pick exactly one source, even when both videos share a single fallback photograph.
function syncMotion(playing) {
  const scene = slides[current];
  const poster = posters[current];
  const key = portrait.matches ? 'mobileLoop' : 'loop';
  const src = !reduced.matches && !navigator.connection?.saveData && scene.dataset[key];
  // The lens belongs to the photograph. A blocked or missing movie must not
  // disable the camera or the daylight on the original, full-size still.
  const lens = !reduced.matches && scene.dataset[portrait.matches ? 'mobileLens' : 'lens'];
  const loaded = poster.complete && poster.naturalWidth > 0;
  if (!lens) delete scene.dataset.camera;
  else if (scene.dataset.camera !== lens) scene.dataset.camera = lens;
  hero.classList.toggle('still', !playing || !loaded);
  if (pauseButton) pauseButton.hidden = reduced.matches || (slides.length === 1 && !src && !lens);
  let film = scene.querySelector('video');
  if (film && film.getAttribute('src') !== src) {
    releaseFilm(film);
    film = null;
  }
  if (!src) return;
  if (!playing) return film?.pause();
  if (!loaded) return;
  if (!film) {
    film = document.createElement('video');
    film.muted = film.defaultMuted = film.loop = film.playsInline = true;
    film.disablePictureInPicture = true;
    film.setAttribute('aria-hidden', 'true');
    film.addEventListener('playing', () => film.classList.add('ready'));
    film.addEventListener('error', () => {
      // Allow another attempt on the next visit to this slide.
      if (film.isConnected) releaseFilm(film);
    });
    scene.append(film);
    film.src = src;
  }
  if (film.paused) film.play().catch(() => {
    // Keep the poster visible if autoplay was refused, including after a tab switch.
    if (film.paused) film.classList.remove('ready');
  });
}

function scheduleSlide() {
  clearTimeout(slideTimer);
  const playing = canPlay();
  syncMotion(playing);
  if (playing && slides.length > 1) slideTimer = setTimeout(advanceSlide, slideInterval);
}

portrait.addEventListener('change', () => syncMotion(canPlay()));
navigator.connection?.addEventListener?.('change', () => syncMotion(canPlay()));
// <picture> switches files automatically, but alt and the pager describe the selected shot.
posters.forEach((image, index) => {
  image.addEventListener('load', () => {
    if (index === current) syncMotion(canPlay());
  });
  const source = image.previousElementSibling;
  const portraitAlt = source?.dataset.alt;
  if (!portraitAlt) return;
  const originalAlt = image.alt;
  const button = numbers[index];
  const originalDetail = button?.getAttribute('aria-description');
  function describe() {
    image.alt = portrait.matches ? portraitAlt : originalAlt;
    if (!button) return;
    const detail = portrait.matches ? portraitAlt : originalDetail;
    if (detail) button.setAttribute('aria-description', detail);
    else button.removeAttribute('aria-description');
  }
  portrait.addEventListener('change', describe);
  describe();
});

function loadSlide(index) {
  const image = posters[index];
  if (image.dataset.src) {
    const source = image.previousElementSibling;
    if (source?.dataset.srcset) {
      // Enable the art-directed source first so phones never request the desktop fallback.
      source.srcset = source.dataset.srcset;
      delete source.dataset.srcset;
    }
    image.src = image.dataset.src;
    delete image.dataset.src;
  }
  return image;
}

function advanceSlide() {
  if (!canPlay()) return;
  // Wait for slow downloads in sequence, skipping only unavailable photographs.
  for (let step = 1; step < slides.length; step++) {
    const next = (current + step) % slides.length;
    const image = loadSlide(next);
    if (!image.complete || image.naturalWidth) return selectSlide(next, 'fade');
  }
  scheduleSlide();
}

if (pauseButton) {
  navigator.connection?.addEventListener?.('change', scheduleSlide);
  pauseButton.addEventListener('click', () => {
    paused = !paused;
    pauseButton.textContent = paused ? 'Пуск' : 'Пауза';
    pauseButton.setAttribute('aria-label', paused ? 'Пуск автопоказа' : 'Пауза в автопоказе');
    scheduleSlide();
  });
  function resumePage() {
    pressing = false;
    scheduleSlide();
  }
  document.addEventListener('visibilitychange', resumePage);
  window.addEventListener('pageshow', event => {
    if (event.persisted) resumePage();
  });
  document.addEventListener('close', scheduleSlide, true);
  hero.addEventListener('pointerdown', event => {
    pressing = true;
    // Touch starts a possible scroll. Defer the next slide without freezing the shot.
    if (event.pointerType === 'touch') clearTimeout(slideTimer);
    else scheduleSlide();
  });
  function release() {
    if (!pressing) return;
    pressing = false;
    scheduleSlide();
  }
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  window.addEventListener('blur', release);
}

const navigation = $('#navigation');
const links = [...navigation.querySelectorAll('a')];
const menuPhoto = $('.menu-photo');
const menuSources = {
  '#portfolio': '.project-main img',
  '#details': '.detail-photo img.active',
  '#about': '.studio-photo img',
  '#process': '.process-final',
  '#services': '.project:nth-child(2) .project-main img',
  '#contacts': '.contact-photo img'
};
let menuRequest = 0;

// On rapid selections keep at most two decoded frames in the document.
function showPreview(container, image, duration) {
  const previous = container.lastElementChild;
  if (!previous || reduced.matches) {
    container.replaceChildren(image);
    return;
  }
  if (previous.previousElementSibling) {
    for (const effect of previous.getAnimations()) {
      if (effect.id === 'preview-fade') effect.cancel();
    }
    previous.previousElementSibling.remove();
  }
  container.append(image);
  const fade = image.animate([{ opacity: 0 }, { opacity: 1 }], {
    id: 'preview-fade', duration: desktopMotion.matches ? duration : 240, easing: 'cubic-bezier(.22,.72,.24,1)'
  });
  fade.onfinish = () => previous.remove();
}

async function previewLink(link) {
  const request = ++menuRequest;
  links.forEach(item => item.classList.toggle('is-current', item === link));
  const source = $(menuSources[link.hash]) || $('.studio-photo img');
  const src = source.currentSrc || source.src;
  if (menuPhoto.lastElementChild?.src === src) return;
  const image = new Image();
  image.alt = '';
  image.style.objectPosition = getComputedStyle(source).objectPosition;
  image.src = src;
  try {
    await image.decode();
  } catch {
    return;
  }
  if (request !== menuRequest || navigation.inert) return;
  showPreview(menuPhoto, image, 470);
}

function toggleMenu(open) {
  header.classList.toggle('menu-open', open);
  menu.setAttribute('aria-expanded', String(open));
  menu.textContent = open ? 'Закрыть' : 'Меню';
  menu.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
  $('main').inert = $('footer').inert = $('.skip').inert = open;
  navigation.inert = !open;
  if (open) {
    navigation.scrollTop = 0;
    links[0].focus({preventScroll: true});
  } else {
    menuRequest++;
    menu.focus({preventScroll: true});
  }
  scheduleSlide();
}

links.forEach(link => {
  link.addEventListener('focus', () => previewLink(link));
  link.addEventListener('pointerenter', event => {
    if (event.pointerType !== 'touch') previewLink(link);
  });
});
menu.addEventListener('click', () => toggleMenu(navigation.inert));
header.addEventListener('click', event => {
  if (event.target.closest('a') && !navigation.inert) toggleMenu(false);
});
document.addEventListener('keydown', event => {
  if (navigation.inert) return;
  if (event.key === 'Escape') toggleMenu(false);
  if (event.key !== 'Tab') return;
  const first = $('.logo');
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    menu.focus();
  } else if (!event.shiftKey && document.activeElement === menu) {
    event.preventDefault();
    first.focus();
  }
});

// Each layer shares a single projection. Only the finishes and the light change.
function setupProcess(section) {
  const frame = section.querySelector('.process-frame');
  const controls = section.querySelector('.process-steps');
  const steps = [...controls.querySelectorAll('button')];
  const plane = section.querySelector('.process-plane');
  const wood = plane.querySelector('.process-wood');
  const stone = plane.querySelector('.process-stone');
  const light = plane.querySelector('.process-light');
  const final = plane.querySelector('.process-final');
  const stops = [0, .38, .68, 1];
  let progress;
  let active;
  const clamp = value => Math.max(0, Math.min(1, value));
  function ramp(from, to, p) {
    const t = clamp((p - from) / (to - from));
    return t * t * (3 - 2 * t);
  }
  function paint(p) {
    if (p === progress) return;
    progress = p;
    const index = stops.reduce((best, stop, i) =>
      Math.abs(p - stop) < Math.abs(p - stops[best]) ? i : best, 0);
    if (active !== index) {
      active = index;
      steps.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
    }
    plane.style.setProperty('--focus', .16 + .8 * ramp(.18, .99, p));
    wood.style.opacity = .82 * ramp(.04, .31, p);
    stone.style.opacity = .94 * ramp(.16, .37, p);
    // On touch screens blend the registered light layer without repainting a
    // full-size gradient mask on every scroll sample.
    light.style.opacity = ramp(.4, desktopMotion.matches ? .56 : .67, p);
    if (desktopMotion.matches) {
      const sunshine = ramp(.4, .94, p);
      const edge = 116 - 132 * sunshine;
      light.style.maskImage = sunshine === 1 ? 'none' :
        'linear-gradient(107deg, transparent ' + (edge - 16) + '%, black ' + (edge + 16) + '%)';
    }
    final.style.opacity = ramp(.72, .98, p);
  }

  function bounds() {
    const box = section.getBoundingClientRect();
    return { top: box.top, travel: box.height - frame.offsetHeight };
  }
  function scroll() {
    if (reduced.matches) return;
    const { top, travel } = bounds();
    paint(travel > 0 ? clamp(-top / travel) : 0);
  }
  steps.forEach((button, i) => button.addEventListener('click', () => {
    const { top, travel } = bounds();
    if (reduced.matches || travel < 1) paint(stops[i]);
    else window.scrollBy({top: top + travel * stops[i], behavior: 'smooth'});
  }));
  controls.hidden = false;
  section.classList.add('is-ready');
  paint(0);
  desktopMotion.addEventListener('change', () => {
    light.style.maskImage = '';
    progress = undefined;
    if (reduced.matches) paint(stops[active]);
    else scroll();
  });
  reduced.addEventListener('change', () => reduced.matches ? paint(stops[active]) : scroll());
  if (!('IntersectionObserver' in window)) return scroll;
  let nearby = true;
  new IntersectionObserver(([entry]) => {
    nearby = entry.isIntersecting;
    scroll();
  }, { rootMargin: '240px 0px' }).observe(section);
  return () => { if (nearby) scroll(); };
}

const scrollProcess = setupProcess($('#process'));
const backdrop = $('.scenes');
const wordmark = $('.wordmark');
let scrollFrame = 0;
let lastOffset = -1;

function updateScroll() {
  scrollFrame = 0;
  const height = hero.clientHeight;
  const offset = reduced.matches ? 0 : Math.min(height, Math.max(0, window.scrollY));
  scrollProcess();
  if (offset === lastOffset) return;
  lastOffset = offset;
  const progress = offset / height;
  if (heroVisible !== (progress < .5)) {
    heroVisible = progress < .5;
    scheduleSlide();
  }
  // Keep the mobile camera attached to the page during native, asynchronous scroll.
  const shift = desktopMotion.matches ? offset : 0;
  backdrop.style.transform = shift ? `translate3d(0,${shift * .68}px,0)` : '';
  wordmark.style.transform = shift ? `translateY(calc(-50% + ${shift * .24}px))` : '';
  wordmark.style.opacity = Math.max(0, 1 - progress * 1.65);
}
function scheduleScroll() {
  if (!scrollFrame) scrollFrame = requestAnimationFrame(updateScroll);
}
window.addEventListener('scroll', scheduleScroll, { passive: true });
function refreshViewport() {
  lastOffset = -1;
  scheduleScroll();
  if (numbers.length) revealNumber(numbers[current]);
}
window.addEventListener('resize', refreshViewport);
desktopMotion.addEventListener('change', refreshViewport);
updateScroll();

if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    for (const { isIntersecting, target, boundingClientRect } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      if (!reduced.matches && boundingClientRect.top > 0) target.classList.add('revealing');
    }
  }, { rootMargin: '0px 0px 24px' });
  document.querySelectorAll('.project h3, .project-meta, .about h2, .services h2, .contacts h2')
    .forEach(element => observer.observe(element));

  // Keep only nearby filtered pictures on separate layers during touch scrolling.
  if (matchMedia('(pointer: coarse)').matches) {
    const pictures = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (target !== hero) target.classList.toggle('is-nearby', isIntersecting);
        if (!isIntersecting) continue;
        // WebKit can evict decoded pixels offscreen. Prepare them on the way
        // back as well, once per source even for the four material passes.
        const sources = new Set();
        const images = target === hero ? [posters[current]] : target.querySelectorAll('img');
        for (const img of images) {
          if (img.loading === 'lazy') {
            img.decoding = 'async';
            img.loading = 'eager';
          }
          const src = img.currentSrc || img.src;
          if (sources.has(src)) continue;
          sources.add(src);
          img.decode().catch(() => {});
        }
      }
    }, { rootMargin: '500px 0px' });
    pictures.observe(hero);
    document.querySelectorAll('.project-image, .detail-photo, .studio-photo, .contact-photo, .process-plane')
      .forEach(element => pictures.observe(element));
  }
}

function revealNumber(active) {
  const strip = active.closest('.hero-strip, .view-album, .detail-tabs');
  if (strip.scrollWidth <= strip.clientWidth) return;
  if (!active.previousElementSibling) {
    strip.scrollLeft = 0;
    return;
  }
  const viewport = strip.getBoundingClientRect();
  const button = active.getBoundingClientRect();
  if (button.left < viewport.left) strip.scrollLeft += button.left - viewport.left;
  if (button.right > viewport.right) strip.scrollLeft += button.right - viewport.right;
}
function markNumber(buttons, index) {
  buttons.forEach((button, i) => {
    const pressed = String(i === index);
    if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
  });
  buttons[0].parentElement.style.setProperty('--offset', index * 100 + '%');
  revealNumber(buttons[index]);
}

let slideAnimation = null;
function endTransition() {
  slideAnimation?.cancel();
  slideAnimation = null;
  const previous = backdrop.querySelector('.previous');
  previous?.classList.remove('previous');
  // Retire uploaded clips after the fade, keeping at most two video decoders alive.
  if (previous && previous !== slides[current]) releaseFilm(previous.querySelector('video'));
}
reduced.addEventListener('change', () => {
  endTransition();
  updateScroll();
  scheduleSlide();
});

async function selectSlide(n, effect = 'wipe') {
  const next = (n + slides.length) % slides.length;
  requestedSlide = next;
  if (next === current) return scheduleSlide();
  const image = loadSlide(next);
  if (!image.complete || !image.naturalWidth) {
    clearTimeout(slideTimer);
    try {
      await image.decode();
    } catch {
      if (next !== requestedSlide) return;
      requestedSlide = current;
      if (effect !== 'fade') $('#announce').textContent = 'Не удалось загрузить фотографию.';
      return scheduleSlide();
    }
    if (next !== requestedSlide) return;
    if (effect === 'fade' && !canPlay()) {
      requestedSlide = current;
      return;
    }
  }
  const old = current;
  slides[old].querySelector('video')?.pause();
  current = next;
  endTransition();
  slides.forEach((scene, i) => {
    scene.classList.toggle('active', i === current);
    posters[i].setAttribute('aria-hidden', String(i !== current));
  });
  scheduleSlide();
  if (effect !== 'instant' && !reduced.matches) {
    slides[old].classList.add('previous');
    if (effect === 'fade') {
      // Fade just the incoming image so the background never shows through.
      slideAnimation = slides[current].animate([{opacity: 0}, {opacity: 1}], { duration: 1400 });
    } else {
      const forward = (old + 1) % slides.length === current;
      const start = forward ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)';
      slideAnimation = slides[current].animate([{clipPath: start}, {clipPath: 'inset(0 0 0 0)'}], {
        duration: desktopMotion.matches ? 800 : 260, easing: 'cubic-bezier(.77,0,.175,1)'
      });
    }
    slideAnimation.onfinish = event => { if (slideAnimation === event.target) endTransition(); };
  } else releaseFilm(slides[old].querySelector('video'));
  const project = projects[slides[current].dataset.project];
  $('.caption').hidden = !project;
  $('.caption-name').textContent = project?.title ?? '';
  $('.caption-meta').textContent = project?.info ?? '';
  markNumber(numbers, current);
  const announcement = project ? [project.title, project.info].filter(Boolean).join(', ') : image.alt;
  $('#announce').textContent = effect === 'fade' ? '' : announcement;
  loadSlide((current + 1) % slides.length);
  loadSlide((current + slides.length - 1) % slides.length);
}
numbers.forEach((button, i) => button.addEventListener('click', event => selectSlide(i, event.detail ? 'wipe' : 'instant')));
document.addEventListener('keydown', event => {
  if (!numbers.length || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || $('dialog[open]') ||
      header.classList.contains('menu-open') || (!hero.contains(event.target) && event.target !== document.body) ||
      hero.getBoundingClientRect().bottom < innerHeight / 2) return;
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
  event.preventDefault();
  selectSlide(requestedSlide + (event.key === 'ArrowRight' ? 1 : -1), 'instant');
  if (numbers.includes(event.target)) numbers[requestedSlide].focus({ preventScroll: true });
});
function onSwipe(surface, move) {
  let touch = null;
  surface.addEventListener('touchstart', event => {
    const strip = event.target.closest('.hero-strip');
    const scrolling = strip && strip.scrollWidth > strip.clientWidth;
    touch = !scrolling && event.touches.length === 1 ? event.touches[0] : null;
  }, { passive: true });
  surface.addEventListener('touchcancel', () => { touch = null; });
  surface.addEventListener('touchend', event => {
    if (!touch) return;
    const dx = event.changedTouches[0].clientX - touch.clientX;
    const dy = event.changedTouches[0].clientY - touch.clientY;
    if (Math.abs(dx) > Math.max(50, Math.abs(dy) * 1.5)) move(dx < 0 ? 1 : -1);
    touch = null;
  }, { passive: true });
}
if (numbers.length) onSwipe(hero, direction => selectSlide(requestedSlide + direction));

let lastSuggestion = '';

// Replace only a suggestion we supplied. Keep anything the visitor has written.
function suggestBrief(text) {
  const brief = form.elements.brief;
  if (!brief.value.trim() || brief.value === lastSuggestion) {
    lastSuggestion = text;
    brief.value = text;
    brief.setCustomValidity('');
  }
}
const floorPlan = $('.floor-plan');
const planSections = new Map([...floorPlan.querySelectorAll('[data-plan]')]
  .map(section => [section.dataset.plan, section]));
const thumbnails = new Map();
function galleryThumbnail(thumb) {
  if (!thumbnails.has(thumb)) {
    const image = new Image();
    image.alt = '';
    image.decoding = 'async';
    image.fetchPriority = 'low';
    image.onerror = () => thumbnails.delete(thumb);
    image.src = thumb;
    thumbnails.set(thumb, image);
  }
  return thumbnails.get(thumb);
}
// A touch gallery can use the actual warmed image as its opening frame.
function takeThumbnail(thumb) {
  const image = thumbnails.get(thumb);
  if (!image || image.isConnected) return;
  thumbnails.delete(thumb);
  image.fetchPriority = 'auto';
  return image;
}
// Start the actual vector drawings before the dialog becomes visible. The
// project gallery reuses its plan link, so resolve its current key each time.
function prepareDrawings(link) {
  if (navigator.connection?.saveData) return;
  const section = planSections.get(link.dataset.openPlan);
  if (!section) return;
  for (const image of section.querySelectorAll('.floor-figure img[loading="lazy"]')) {
    image.loading = 'eager';
    image.decode().catch(() => {});
  }
}
const nearbyPlans = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (entry.isIntersecting) prepareDrawings(entry.target);
  }
}, { rootMargin: '500px 0px' }) : null;

function warmRoomPhotos(layout) {
  if (!floorPlan.open || layout.closest('[hidden], [inert]')) return;
  for (const template of layout.querySelectorAll('.room-photos')) {
    const { thumb } = template.content.querySelector('img').dataset;
    if (thumb) galleryThumbnail(thumb);
  }
}
function selectFloor(section) {
  const selected = section.querySelector('input[name="floor"]:checked')?.getAttribute('aria-controls');
  for (const layout of section.querySelectorAll('.floor-layout')) {
    const inactive = Boolean(selected && layout.id !== selected);
    if (layout.inert !== inactive) layout.inert = inactive;
    if (inactive || navigator.connection?.saveData) continue;
    // Let the floor paint before fetching room previews. A quick switch or
    // close should not start work for a floor that is no longer visible.
    requestAnimationFrame(() => requestAnimationFrame(() => warmRoomPhotos(layout)));
  }
}
// Reset while the plan still has a scroll box, before closing or switching.
// Doing this just after showModal forces Safari to lay out the entire plan.
function resetPlanScroll() {
  if (!floorPlan.querySelector('.room-viewer[open]')) floorPlan.scrollTop = 0;
}
floorPlan.addEventListener('submit', resetPlanScroll);
floorPlan.addEventListener('cancel', resetPlanScroll);
floorPlan.addEventListener('change', event => {
  resetPlanScroll();
  selectFloor(event.target.closest('[data-plan]'));
});
document.querySelectorAll('[data-open-plan]').forEach(link => {
  link.setAttribute('aria-haspopup', 'dialog');
  nearbyPlans?.observe(link);
  link.addEventListener('pointerdown', () => prepareDrawings(link), { passive: true });
  link.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const section = planSections.get(link.dataset.openPlan);
    if (!section) return;
    event.preventDefault();
    link.focus({ preventScroll: true });
    // On touch, avoid focusing a clipped radio and scrolling it into view
    // while Safari is still laying out the dialog.
    const touch = matchMedia('(pointer: coarse)').matches;
    for (const item of planSections.values()) {
      item.hidden = item !== section;
      item.querySelector('form .close').autofocus = touch && item === section;
    }
    floorPlan.setAttribute('aria-label', section.getAttribute('aria-label'));
    section.querySelector('form').reset();
    selectFloor(section);
    floorPlan.showModal();
    scheduleSlide();
  });
});
document.querySelectorAll('.offers details').forEach(offer => {
  offer.querySelector('a').addEventListener('click', () => {
    const name = offer.querySelector('summary span').textContent;
    suggestBrief('Меня интересует услуга «' + name + '». ');
  });
});

function setupDetails(section) {
  const link = section.querySelector('.detail-photo');
  const toggle = section.querySelector('.detail-toggle');
  const tabs = section.querySelector('.detail-tabs');
  const buttons = [...tabs.querySelectorAll('button')];
  const title = section.querySelector('.detail-title');
  const [name, meta] = section.querySelectorAll('.detail-meta span');
  let active = buttons.findIndex(button => button.getAttribute('aria-pressed') === 'true');
  let requested = active;
  let interior = false;
  let revision = 0;

  async function select(index, room = false) {
    const id = ++revision;
    requested = (index + buttons.length) % buttons.length;
    const button = buttons[requested];
    const { project: projectId, photo, interior: wide } = button.dataset;
    const project = projects[projectId];
    const frame = room ? wide : photo;
    if (link.dataset.project === projectId && link.dataset.photo === frame) return;

    const item = project.photos[frame];
    const next = new Image(item.width, item.height);
    next.src = item.src;
    next.alt = item.alt;
    next.style.objectPosition = item.position;
    try {
      await next.decode();
    } catch {
      if (id === revision) requested = active;
      return;
    }
    // A newer selection may have finished first on a slow connection.
    if (id !== revision) return;
    active = requested;
    interior = room;
    const previous = link.querySelector('.active');
    previous.classList.remove('active');
    previous.setAttribute('aria-hidden', 'true');
    next.className = 'active';
    showPreview(link, next, 760);
    link.href = item.src;
    link.dataset.project = projectId;
    link.dataset.photo = frame;
    name.textContent = project.title;
    meta.textContent = project.info;
    title.textContent = room ? button.dataset.room : button.textContent;
    toggle.textContent = room ? 'Вернуться к детали' : 'Показать интерьер';
    buttons.forEach(tab => tab.setAttribute('aria-pressed', String(tab === button)));
    revealNumber(button);
  }

  toggle.hidden = false;
  toggle.addEventListener('click', () => select(active, !interior));
  if (buttons.length > 1) {
    tabs.hidden = false;
    buttons.forEach((button, index) => button.addEventListener('click', () => select(index)));
    onSwipe(link, direction => select(requested + direction));
    window.addEventListener('resize', () => revealNumber(buttons[active]));
    revealNumber(buttons[active]);
  }
}
if ($('#details')) setupDetails($('#details'));

// A brief stays on this device until the visitor chooses their own email client.
const draft = $('.draft');
$('.draft .close').addEventListener('click', () => draft.close());
draft.addEventListener('click', event => {
  if (event.target !== draft) return;
  const rect = draft.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom) draft.close();
});
const message = $('.draft textarea');
const email = $('.email').textContent.trim();
const demo = email.toLowerCase().endsWith('.example');
form.querySelector('[type=submit]').disabled = false;
if (demo) {
  $('.email').hidden = true;
  $('.send').hidden = true;
  $('.contacts .note').textContent = 'Вы сможете проверить текст и скопировать его.';
  $('.draft-to').textContent = 'Почта студии пока не указана.';
}
form.addEventListener('input', event => event.target.setCustomValidity(''));
form.addEventListener('submit', event => {
  event.preventDefault();
  const read = key => form.elements[key].value.trim();
  if (!read('brief')) {
    form.elements.brief.setCustomValidity('Добавьте короткое описание проекта.');
    form.reportValidity();
    return;
  }
  const subject = 'Дизайн интерьера — ' + read('name');
  message.value = 'Здравствуйте! Меня зовут ' + read('name') + '.\n\n' +
    read('brief') + '\n\nДля связи со мной — ' + read('contact');
  $('.draft .note').textContent = demo ? 'Скопируйте текст, чтобы сохранить его у себя.' :
    'Отправьте письмо в почтовом приложении или скопируйте текст.';
  if (!demo) $('.send').href = 'mailto:' + email + '?subject=' + encodeURIComponent(subject) +
    '&body=' + encodeURIComponent(message.value);
  draft.showModal();
  scheduleSlide();
});
$('.copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(message.value);
    $('.draft .note').textContent = 'Текст скопирован.';
  } catch {
    message.focus();
    message.select();
    $('.draft .note').textContent = 'Текст выделен. Выберите «Скопировать» на устройстве.';
  }
});
