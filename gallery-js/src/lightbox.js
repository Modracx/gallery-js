/*!
 * gallery-js/lightbox — the fullscreen viewer
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */
import {
  clamp,
  createElement,
  createEmitter,
  createIcon,
  ensureStyles,
  format,
  lockScroll,
  prefersReducedMotion,
  trapFocus,
  wrapIndex,
} from "./core.js";
import { embedUrl, normalizeItem } from "./media.js";

export const lightboxDefaults = {
  /** Wrap from the last image back to the first. */
  loop: true,
  /** Show the "3 / 12" counter. */
  counter: true,
  /** Show the caption strip. */
  captions: true,
  /** Show the prev/next arrows. */
  arrows: true,
  /** Show the thumbnail strip along the bottom. */
  thumbnails: false,
  /** Close when the backdrop behind the image is clicked. */
  closeOnBackdrop: true,
  /** Fade duration in ms. Ignored under reduced motion. */
  speed: 200,
  /** Backdrop colour. `null` leaves it to the --gallery-backdrop CSS variable. */
  backdrop: null,
  /** Allow zooming into the image. */
  zoom: true,
  /** Show the zoom in / zoom out buttons. */
  zoomButtons: true,
  /** How far a click or double-click goes. */
  zoomScale: 2.5,
  /** Ceiling for wheel and pinch zoom. */
  maxZoom: 6,
  /** Images either side of the current one to fetch ahead of time. */
  preload: 1,
  /** "fade", or "zoom" to grow the image out of its thumbnail. */
  transition: "fade",
  /** Ms per picture, or `true` for 5000. Adds a play / pause button. */
  slideshow: false,
  /** Start the slideshow on open. Ignored under reduced motion. */
  autoplay: false,
  /** Show a fullscreen button, where the browser supports it. */
  fullscreen: false,
  /** Show a download button. */
  download: false,
  /** Show a share button: the system share sheet, or copy the link. */
  share: false,
  /** Your own toolbar buttons: { name, label, icon, onClick, visible }. */
  buttons: [],
  /** "ltr" or "rtl"; "auto" follows the page. */
  direction: "auto",
  /** Every piece of text the viewer uses. */
  labels: {
    dialog: "Image gallery",
    close: "Close gallery",
    prev: "Previous image",
    next: "Next image",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    play: "Start slideshow",
    pause: "Stop slideshow",
    fullscreen: "Enter fullscreen",
    exitFullscreen: "Exit fullscreen",
    download: "Download",
    share: "Share",
    copied: "Link copied",
    thumbnails: "Choose image",
    thumbnail: "Image {index}",
    counter: "{index} / {total}",
    position: "Image {index} of {total}",
    error: "This item could not be loaded",
  },
};

const SLIDESHOW_MS = 5000;
/** One press of a zoom button or key. */
const ZOOM_STEP = 1.5;
/** Drag further than this and a release navigates rather than springs back. */
const SWIPE_RATIO = 0.18;
/** Taps closer together than this count as one, so a double-click zooms once. */
const DOUBLE_TAP_MS = 300;
/** Vertical drag past this closes the viewer. */
const DISMISS_PX = 110;

function toItems(source) {
  return Array.from(source || [])
    .map((it) => (it && it.trigger ? it : normalizeItem(it)))
    .filter((it) => it.src);
}

/**
 * Build a reusable lightbox over `items`. The DOM is created once and kept
 * hidden between openings — rebuilding it every time would drop the browser's
 * decoded-image cache along with it.
 *
 * `items` may be URLs, or objects with at least a `src`.
 */
export function createLightbox(source, options = {}) {
  let items = toItems(source);
  const settings = {
    ...lightboxDefaults,
    ...options,
    labels: { ...lightboxDefaults.labels, ...options.labels },
  };
  const emitter = createEmitter();

  let index = 0;
  let open = false;
  let releaseFocus = null;
  let unlockScroll = null;
  let scale = 1;
  let panX = 0;
  let panY = 0;
  let drag = null;
  let lastTap = 0;
  let hideTimer = null; // pending display:none from a fade-out
  let pointers = new Map();
  let pinchStart = 0;
  const preloaded = new Set();
  let media = null; // the <video>, <iframe> or error standing in for the image
  let growing = false; // the next image to load should grow from its thumbnail
  let flight = null; // the Animation carrying the image to or from its thumbnail
  let playing = false;
  let slideTimer = null;
  let rtl = false;
  const slideMs = settings.slideshow === true ? SLIDESHOW_MS : Number(settings.slideshow) || 0;

  const reduced = () => prefersReducedMotion();
  const ms = () => (reduced() ? 0 : settings.speed);

  /* ------------------------------------------------------------------ *
   * DOM
   * ------------------------------------------------------------------ */

  ensureStyles();

  function part(tag, name, parent) {
    const el = createElement(tag);
    el.className = `gallery-${name}`;
    if (parent) parent.appendChild(el);
    return el;
  }

  function makeButton(name, label, iconName, onClick, parent) {
    const button = part("button", "button", parent);
    button.classList.add(`gallery-${name}`);
    button.type = "button";
    button.setAttribute("aria-label", label);
    if (iconName) button.appendChild(createIcon(iconName));
    button.addEventListener("click", onClick);
    return button;
  }

  function relabel(button, label, iconName) {
    button.setAttribute("aria-label", label);
    button.replaceChildren(createIcon(iconName));
  }

  // Only what changes at runtime is set inline; the look is in core's sheet.
  const root = part("div", "lightbox");
  root.style.display = "none";
  root.style.opacity = "0";
  if (settings.backdrop) root.style.setProperty("--gallery-backdrop", settings.backdrop);
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", settings.labels.dialog);
  root.dataset.galleryLightbox = "";
  // Focusable from script only: clicking the image keeps focus in the dialog.
  root.tabIndex = -1;

  // An iframe hides Tab from us. Shift+Tab out of one lands here, not behind.
  const guard = part("div", "guard", root);
  guard.setAttribute("data-gallery-guard", "");
  guard.setAttribute("aria-hidden", "true");
  guard.addEventListener("focus", () => closeBtn.focus());

  const stage = part("div", "stage", root);
  const figure = part("div", "figure", stage);
  const image = part("img", "image", figure);
  image.draggable = false;
  const spinner = part("div", "spinner", stage);
  spinner.style.display = "none";

  let prevBtn = null;
  let nextBtn = null;
  if (settings.arrows) {
    prevBtn = makeButton("prev", settings.labels.prev, "prev", () => controller.prev(), root);
    nextBtn = makeButton("next", settings.labels.next, "next", () => controller.next(), root);
  }

  const toolbar = part("div", "toolbar", root);

  const customButtons = (settings.buttons || []).map((config) => {
    const button = makeButton(
      config.name || "custom",
      config.label,
      null,
      (event) => config.onClick({ event, index, item: current(), lightbox: controller }),
      toolbar
    );
    button.classList.add("gallery-button-custom");
    // Text goes in as text; pass an element for an SVG.
    button.append(config.icon instanceof Node ? config.icon.cloneNode(true) : config.icon || config.label);
    return { button, visible: config.visible };
  });

  let zoomOutBtn = null;
  let zoomInBtn = null;
  if (settings.zoom && settings.zoomButtons) {
    zoomOutBtn = makeButton("zoom-out", settings.labels.zoomOut, "zoomOut", () => controller.zoomOut(), toolbar);
    zoomInBtn = makeButton("zoom-in", settings.labels.zoomIn, "zoomIn", () => controller.zoomIn(), toolbar);
  }

  let playBtn = null;
  if (slideMs) {
    playBtn = makeButton("play", settings.labels.play, "play", () => {
      if (playing) controller.pause();
      else controller.play();
    }, toolbar);
  }

  let fullscreenBtn = null;
  if (settings.fullscreen && document.fullscreenEnabled) {
    fullscreenBtn = makeButton("fullscreen", settings.labels.fullscreen, "fullscreen", () => {
      const change = isFullscreen() ? document.exitFullscreen() : root.requestFullscreen();
      change.catch(() => {}); // refused by the browser: stay as we are
    }, toolbar);
  }

  let downloadLink = null;
  if (settings.download) {
    downloadLink = part("a", "button", toolbar);
    downloadLink.classList.add("gallery-download");
    downloadLink.setAttribute("aria-label", settings.labels.download);
    downloadLink.setAttribute("download", "");
    // Browsers ignore `download` across origins; open those beside the page.
    downloadLink.target = "_blank";
    downloadLink.rel = "noopener";
    downloadLink.appendChild(createIcon("download"));
  }

  const shareBtn = settings.share
    ? makeButton("share", settings.labels.share, "share", shareCurrent, toolbar)
    : null;

  const closeBtn = makeButton("close", settings.labels.close, "close", () => controller.close(), toolbar);

  const counterEl = settings.counter ? part("div", "counter", root) : null;
  const captionEl = settings.captions ? part("div", "caption", root) : null;

  let thumbBar = null;
  if (settings.thumbnails) {
    thumbBar = part("div", "thumbs", root);
    thumbBar.setAttribute("role", "tablist");
    thumbBar.setAttribute("aria-label", settings.labels.thumbnails);
  }

  // A polite live region: the image itself is swapped, which a screen reader
  // has no other way of noticing.
  const live = part("div", "live", root);
  live.setAttribute("aria-live", "polite");

  /* ------------------------------------------------------------------ *
   * Rendering
   * ------------------------------------------------------------------ */

  function current() {
    return items[index];
  }

  function applyTransform(instant) {
    image.style.transition =
      instant || reduced() ? "none" : `transform ${ms()}ms ease-out`;
    image.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${scale})`;
    image.style.cursor = !settings.zoom
      ? "default"
      : scale > 1
      ? "grab"
      : "zoom-in";
    // aria-disabled, not disabled: that would drop focus from the button.
    if (zoomInBtn) {
      zoomOutBtn.setAttribute("aria-disabled", String(scale <= 1));
      zoomInBtn.setAttribute("aria-disabled", String(scale >= settings.maxZoom));
    }
    // Zoomed in, a responsive image needs a larger candidate.
    const item = current();
    if (scale > 1 && item && item.srcset && image.offsetWidth) {
      const wanted = Math.ceil(image.offsetWidth * scale);
      if (wanted > (parseInt(image.sizes, 10) || 0) || !/px$/.test(image.sizes)) {
        // `sizes` also sets the natural size: hold the image where it is.
        image.style.width = image.offsetWidth + "px";
        image.sizes = wanted + "px";
      }
    }
  }

  function canZoom() {
    const item = current();
    return settings.zoom && !!item && item.type === "image" && !media;
  }

  function resetZoom(instant) {
    scale = 1;
    panX = 0;
    panY = 0;
    applyTransform(instant);
  }

  /** Where the image is centred before any pan. The figure is never transformed. */
  function imageCenter() {
    const rect = figure.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  /** Keep the image from being panned entirely outside the viewport. */
  function clampPan() {
    // offsetWidth ignores transforms, so this is right even mid-transition.
    const halfW = (image.offsetWidth * scale) / 2;
    const halfH = (image.offsetHeight * scale) / 2;
    const c = imageCenter();
    panX = clamp(panX, Math.min(0, window.innerWidth - c.x - halfW), Math.max(0, halfW - c.x));
    panY = clamp(panY, Math.min(0, window.innerHeight - c.y - halfH), Math.max(0, halfH - c.y));
  }

  /** Change the scale while keeping the point at (x, y) where it is. */
  function zoomAt(next, x, y) {
    const c = imageCenter();
    const ratio = next / scale;
    panX = x - c.x - (x - c.x - panX) * ratio;
    panY = y - c.y - (y - c.y - panY) * ratio;
    scale = next;
    if (scale === 1) {
      panX = 0;
      panY = 0;
    }
    clampPan();
  }

  /** Fit the image into the space the caption and thumbnail strip leave. */
  function reserveChrome() {
    const strip = thumbBar ? thumbBar.offsetHeight : 0;
    if (captionEl) captionEl.style.bottom = strip + "px";
    const used = strip + (captionEl ? captionEl.offsetHeight : 0);
    stage.style.paddingBottom = used + "px";
    root.style.setProperty(
      "--gallery-max-height",
      used ? `min(88vh, calc(100vh - ${used + 24}px))` : "88vh"
    );
  }

  function preloadAround(i) {
    for (let d = 1; d <= settings.preload; d++) {
      [i - d, i + d].forEach((n) => {
        const at = settings.loop ? wrapIndex(n, items.length) : n;
        if (at < 0 || at >= items.length) return;
        const { src, srcset, sizes, type } = items[at];
        if (type !== "image" || preloaded.has(src)) return;
        preloaded.add(src);
        const pre = new Image();
        if (srcset) {
          pre.sizes = sizes || "92vw";
          pre.srcset = srcset;
        }
        pre.src = src;
      });
    }
  }

  /** Swap the image out for another element, or back in with `null`. */
  function setMedia(el) {
    if (media) {
      if (media.tagName === "VIDEO") media.pause();
      media.remove();
    }
    media = el;
    image.style.display = el ? "none" : "block";
    guard.tabIndex = el && el.tagName === "IFRAME" ? 0 : -1;
    if (el) figure.appendChild(el);
  }

  function showError(item) {
    spinner.style.display = "none";
    const message = createElement("div");
    message.className = "gallery-error";
    message.textContent = settings.labels.error;
    setMedia(message);
    emitter.emit("error", { index, item });
    scheduleSlide();
  }

  function showImage(item) {
    setMedia(null);
    let loaded = false;
    image.style.opacity = "0";
    image.onload = function () {
      if (loaded) return; // zooming can load a larger srcset candidate later
      loaded = true;
      spinner.style.display = "none";
      image.style.transition = reduced() || growing ? "none" : `opacity ${ms()}ms ease-out`;
      image.style.opacity = "1";
      if (growing) fly(true);
      growing = false;
      scheduleSlide();
    };
    image.onerror = function () {
      if (!loaded) showError(item);
    };
    image.alt = item.alt || item.caption || "";
    image.style.width = "";
    // Without this, two items sharing a src would never fire `load` again.
    image.removeAttribute("src");
    if (item.srcset) {
      image.sizes = item.sizes || "92vw";
      image.srcset = item.srcset;
    } else {
      image.removeAttribute("srcset");
      image.removeAttribute("sizes");
    }
    image.src = item.src;
  }

  function showVideo(item) {
    const video = createElement("video");
    video.className = "gallery-video";
    video.controls = true;
    video.playsInline = true;
    video.preload = "metadata";
    video.setAttribute("aria-label", item.alt || item.caption || settings.labels.dialog);
    if (item.poster) video.poster = item.poster;
    (item.tracks || []).forEach((data) => {
      video.appendChild(Object.assign(createElement("track"), data));
    });
    video.onloadedmetadata = function () {
      spinner.style.display = "none";
    };
    video.onerror = function () {
      if (media === video) showError(item);
    };
    video.onended = function () {
      if (playing) advance();
    };
    video.src = item.src;
    setMedia(video);
    scheduleSlide();
  }

  function showEmbed(item) {
    const url = embedUrl(item.src) || new URL(item.src, document.baseURI).href;
    if (!/^https?:/.test(url)) {
      showError(item);
      return;
    }
    const frame = createElement("iframe");
    frame.className = "gallery-embed";
    frame.title = item.caption || item.alt || settings.labels.dialog;
    frame.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
    frame.allowFullscreen = true;
    // YouTube refuses to play without a referrer.
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    frame.onload = function () {
      spinner.style.display = "none";
    };
    frame.src = url;
    setMedia(frame);
    scheduleSlide();
  }

  function render() {
    const item = current();
    if (!item) return;

    clearTimeout(slideTimer);
    if (flight) flight.cancel();
    resetZoom(true);
    spinner.style.display = "block";
    updateChrome();
    if (item.type === "video") showVideo(item);
    else if (item.type === "embed") showEmbed(item);
    else showImage(item);

    const at = { index: index + 1, total: items.length };
    live.textContent =
      format(settings.labels.position, at) + (item.caption ? ": " + item.caption : "");

    preloadAround(index);
    emitter.emit("change", { index, item });
  }

  /** Everything around the picture that depends on which one is showing. */
  function updateChrome() {
    const item = current();
    if (counterEl) {
      counterEl.textContent = format(settings.labels.counter, {
        index: index + 1,
        total: items.length,
      });
    }
    if (captionEl) {
      captionEl.textContent = item.caption || "";
      captionEl.style.display = item.caption ? "block" : "none";
    }

    if (prevBtn) {
      const atStart = !settings.loop && index === 0;
      const atEnd = !settings.loop && index === items.length - 1;
      // Disabling the focused arrow would drop focus out of the dialog.
      const focused = document.activeElement;
      if ((atStart && focused === prevBtn) || (atEnd && focused === nextBtn)) {
        closeBtn.focus({ preventScroll: true });
      }
      prevBtn.disabled = atStart;
      nextBtn.disabled = atEnd;
    }

    const isImage = item.type === "image";
    setVisible(zoomInBtn, isImage);
    setVisible(zoomOutBtn, isImage);
    setVisible(downloadLink, item.type !== "embed" || !!item.download);
    if (downloadLink) downloadLink.href = item.download || item.src;
    customButtons.forEach(({ button, visible }) => {
      setVisible(button, !visible || !!visible(item));
    });

    syncThumbs();
    reserveChrome();
  }

  function setVisible(button, visible) {
    if (!button) return;
    if (!visible && button === document.activeElement) closeBtn.focus({ preventScroll: true });
    button.hidden = !visible;
  }

  /* ------------------------------------------------------------------ *
   * Growing out of, and back into, the thumbnail
   * ------------------------------------------------------------------ */

  /** The keyframe that puts the image exactly over its thumbnail, or null. */
  function thumbFrame() {
    const item = current();
    const el = item && item.thumbEl;
    if (settings.transition !== "zoom" || reduced() || media || !el || !image.animate) return null;
    const box = el.getBoundingClientRect();
    const w = image.offsetWidth;
    const h = image.offsetHeight;
    const onScreen =
      box.width > 0 && box.bottom > 0 && box.right > 0 &&
      box.top < window.innerHeight && box.left < window.innerWidth;
    if (!w || !h || !onScreen) return null;

    // Cover the thumbnail as object-fit does, and clip what it crops.
    const s = Math.max(box.width / w, box.height / h);
    const c = imageCenter();
    const x = box.left + box.width / 2 - c.x;
    const y = box.top + box.height / 2 - c.y;
    return {
      transform: `translate3d(${x}px, ${y}px, 0) scale(${s})`,
      clipPath: `inset(${(h - box.height / s) / 2}px ${(w - box.width / s) / 2}px)`,
    };
  }

  function fly(opening) {
    const away = thumbFrame();
    if (!away || !settings.speed) return;
    const home = { transform: image.style.transform, clipPath: "inset(0px 0px)" };
    flight = image.animate(opening ? [away, home] : [home, away], {
      duration: settings.speed * (opening ? 1.5 : 1),
      easing: "ease-out",
      fill: opening ? "none" : "forwards",
    });
  }

  /* ------------------------------------------------------------------ *
   * Slideshow
   * ------------------------------------------------------------------ */

  /** Start the countdown for the picture that is now showing. */
  function scheduleSlide() {
    clearTimeout(slideTimer);
    if (!playing || !open) return;
    if (media && media.tagName === "VIDEO") {
      // A video moves on when it ends. If it may not start, use the timer.
      media.play().catch(() => {
        if (playing && open) slideTimer = setTimeout(advance, slideMs);
      });
      return;
    }
    slideTimer = setTimeout(advance, slideMs);
  }

  function advance() {
    if (!playing || !open) return;
    // Nobody is watching, or somebody is looking closely: try again later.
    if (document.hidden || scale > 1) scheduleSlide();
    else if (items.length < 2 || (!settings.loop && index === items.length - 1)) controller.pause();
    else controller.next();
  }

  function setPlaying(next) {
    if (playing === next) return;
    playing = next;
    if (playBtn) {
      relabel(playBtn, settings.labels[next ? "pause" : "play"], next ? "pause" : "play");
    }
    // Announcing every slide would talk over everything else.
    live.setAttribute("aria-live", next ? "off" : "polite");
    if (next) scheduleSlide();
    else clearTimeout(slideTimer);
    emitter.emit("slideshow", { playing: next });
  }

  /* ------------------------------------------------------------------ *
   * Fullscreen and sharing
   * ------------------------------------------------------------------ */

  function isFullscreen() {
    return document.fullscreenElement === root;
  }

  function onFullscreenChange() {
    if (!fullscreenBtn) return;
    const name = isFullscreen() ? "exitFullscreen" : "fullscreen";
    relabel(fullscreenBtn, settings.labels[name], name);
  }

  function shareCurrent() {
    const item = current();
    // With `hash` on, the page's own URL already points at this picture.
    const url = settings.hash ? window.location.href : new URL(item.src, document.baseURI).href;
    if (navigator.share) {
      navigator.share({ title: item.caption || document.title, url }).catch(() => {});
      return;
    }
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(url).then(
      () => {
        relabel(shareBtn, settings.labels.copied, "done");
        live.textContent = settings.labels.copied;
        setTimeout(() => relabel(shareBtn, settings.labels.share, "share"), 1600);
      },
      () => {}
    );
  }

  function buildThumbs() {
    if (!thumbBar) return;
    const hadFocus = thumbBar.contains(document.activeElement);
    thumbBar.textContent = "";
    items.forEach((item, i) => {
      const t = part("button", "thumb", thumbBar);
      t.type = "button";
      t.setAttribute("role", "tab");
      t.setAttribute(
        "aria-label",
        format(settings.labels.thumbnail, { index: i + 1, total: items.length })
      );
      const src = item.thumb || item.poster || (item.type === "image" ? item.src : "");
      if (src) {
        const img = createElement("img");
        img.src = src;
        img.alt = "";
        t.appendChild(img);
      } else {
        t.appendChild(createIcon("play"));
      }
      t.addEventListener("click", () => controller.goTo(i));
    });
    if (hadFocus) closeBtn.focus({ preventScroll: true });
  }

  function syncThumbs() {
    if (!thumbBar) return;
    const hadFocus = thumbBar.contains(document.activeElement);
    Array.from(thumbBar.children).forEach((t, i) => {
      const on = i === index;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      if (!on) return;
      if (hadFocus) t.focus({ preventScroll: true });
      const bar = thumbBar.getBoundingClientRect();
      const box = t.getBoundingClientRect();
      thumbBar.scrollLeft += box.left + box.width / 2 - (bar.left + bar.width / 2);
    });
  }

  /* ------------------------------------------------------------------ *
   * Gestures
   * ------------------------------------------------------------------ */

  function pointerDistance() {
    const pts = Array.from(pointers.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  stage.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button, video, iframe")) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      pinchStart = pointerDistance() / scale;
      drag = null;
      return;
    }
    drag = {
      id: e.pointerId,
      // Pointer capture retargets pointerup to the stage, so note this now.
      onImage: e.target === image,
      x: e.clientX,
      y: e.clientY,
      panX,
      panY,
      moved: false,
      zoomed: scale > 1,
    };
    stage.setPointerCapture(e.pointerId);
  });

  stage.addEventListener("pointermove", (e) => {
    if (pointers.has(e.pointerId)) {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (pointers.size === 2 && canZoom() && pinchStart) {
      const [a, b] = Array.from(pointers.values());
      zoomAt(
        clamp(pointerDistance() / pinchStart, 1, settings.maxZoom),
        (a.x + b.x) / 2,
        (a.y + b.y) / 2
      );
      applyTransform(true);
      return;
    }

    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) drag.moved = true;

    if (drag.zoomed) {
      // Zoomed in, so the gesture pans the image instead of navigating.
      panX = drag.panX + dx;
      panY = drag.panY + dy;
      clampPan();
      applyTransform(true);
      return;
    }

    // Not zoomed: horizontal drags preview the next image, vertical drags
    // preview dismissal, and the dominant axis wins.
    const horizontal = Math.abs(dx) > Math.abs(dy);
    if (horizontal) {
      slide(`translate3d(${dx}px, 0, 0) scale(1)`);
      root.style.opacity = "1";
    } else {
      const fade = clamp(1 - Math.abs(dy) / (DISMISS_PX * 3), 0.35, 1);
      slide(`translate3d(0, ${dy}px, 0) scale(${fade})`);
      root.style.opacity = String(fade);
    }
  });

  function slide(transform) {
    image.style.transition = "none";
    image.style.transform = transform;
  }

  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchStart = 0;
    if (!drag || e.pointerId !== drag.id) return;

    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    const wasMoved = drag.moved;
    const wasZoomed = drag.zoomed;
    const onImage = drag.onImage;
    drag = null;
    if (stage.hasPointerCapture(e.pointerId)) stage.releasePointerCapture(e.pointerId);

    if (e.type === "pointercancel") {
      root.style.opacity = "1";
      applyTransform(false);
      return;
    }

    if (!wasMoved) {
      const now = Date.now();
      const repeat = now - lastTap < DOUBLE_TAP_MS;
      lastTap = now;
      if (repeat) return;
      // A clean tap: zoom if it landed on the image, close if on the backdrop.
      if (onImage) controller.toggleZoom(e);
      else if (settings.closeOnBackdrop) controller.close();
      return;
    }

    if (wasZoomed) return;

    const horizontal = Math.abs(dx) > Math.abs(dy);
    if (!horizontal && Math.abs(dy) > DISMISS_PX) {
      controller.close();
      return;
    }
    if (horizontal && Math.abs(dx) > window.innerWidth * SWIPE_RATIO) {
      (dx < 0) !== rtl ? controller.next() : controller.prev();
      return;
    }
    root.style.opacity = "1";
    applyTransform(false);
  }

  stage.addEventListener("pointerup", endPointer);
  stage.addEventListener("pointercancel", endPointer);

  stage.addEventListener(
    "wheel",
    (e) => {
      if (!canZoom() || !open) return;
      e.preventDefault();
      const next = clamp(scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 1, settings.maxZoom);
      zoomAt(next, e.clientX, e.clientY);
      applyTransform(true);
    },
    { passive: false }
  );

  /* ------------------------------------------------------------------ *
   * Wiring
   * ------------------------------------------------------------------ */

  function onKeyDown(e) {
    // Alt+Left is Back and Ctrl+Plus is page zoom: leave the browser its keys.
    if (!open || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    // A focused video seeks with the arrows; Escape still closes.
    if (e.key !== "Escape" && e.target.closest && e.target.closest("video, input, textarea, select")) return;
    switch (e.key) {
      case "Escape":
        e.preventDefault();
        controller.close();
        break;
      case "ArrowLeft":
        e.preventDefault();
        if (rtl) controller.next();
        else controller.prev();
        break;
      case "ArrowRight":
        e.preventDefault();
        if (rtl) controller.prev();
        else controller.next();
        break;
      case "Home":
        e.preventDefault();
        controller.goTo(0);
        break;
      case "End":
        e.preventDefault();
        controller.goTo(items.length - 1);
        break;
      case "+":
      case "=":
        e.preventDefault();
        controller.zoomIn();
        break;
      case "-":
        e.preventDefault();
        controller.zoomOut();
        break;
      case "0":
        e.preventDefault();
        if (scale > 1) resetZoom(false);
        break;
      default:
    }
  }

  function onResize() {
    if (!open) return;
    const item = current();
    if (image.style.width && item) {
      image.style.width = "";
      image.sizes = item.sizes || "92vw";
    }
    reserveChrome();
    clampPan();
    applyTransform(true);
  }

  /** Zoom around the middle of the window, which is what is being looked at. */
  function zoomBy(factor) {
    if (!open || !canZoom()) return;
    const next = clamp(scale * factor, 1, settings.maxZoom);
    if (next === scale) return;
    zoomAt(next, window.innerWidth / 2, window.innerHeight / 2);
    applyTransform(false);
  }

  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("fullscreenchange", onFullscreenChange);
  window.addEventListener("resize", onResize);

  const controller = {
    root,
    get index() {
      return index;
    },
    get isOpen() {
      return open;
    },
    get items() {
      return items;
    },
    get scale() {
      return scale;
    },
    get isPlaying() {
      return playing;
    },

    /** Replace the item list, e.g. after the gallery's DOM changed. */
    setItems(next) {
      const before = current();
      items = toItems(next);
      buildThumbs();
      if (!items.length) {
        index = 0;
        return controller.close();
      }
      // Stay on the same picture, wherever it has moved to.
      const at = before
        ? items.findIndex((it) =>
            before.trigger ? it.trigger === before.trigger : it.src === before.src
          )
        : -1;
      index = at >= 0 ? at : clamp(index, 0, items.length - 1);
      if (!open) return controller;
      if (at >= 0 && items[at].src === before.src) updateChrome();
      else render();
      return controller;
    },

    open(at) {
      if (!items.length) return controller;
      // Already open: move there. Opening twice would lock scrolling twice.
      if (open) return controller.goTo(clamp(at || 0, 0, items.length - 1));
      index = clamp(at || 0, 0, items.length - 1);
      lastTap = Date.now(); // the click that opened us may be a double-click
      if (!root.isConnected) document.body.appendChild(root);

      // A close still fading out has a display:none queued behind it. Reopening
      // inside that window would otherwise be hidden by the stale timer.
      if (hideTimer !== null) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }

      if (flight) flight.cancel();
      growing = settings.transition === "zoom" && !reduced();
      rtl =
        (settings.direction === "auto"
          ? getComputedStyle(document.body).direction
          : settings.direction) === "rtl";
      root.dir = rtl ? "rtl" : "ltr";

      open = true;
      root.style.display = "flex";
      unlockScroll = lockScroll();
      render();

      // Fade in on the next frame so the display change has committed.
      requestAnimationFrame(() => {
        root.style.transition = reduced() ? "none" : `opacity ${ms()}ms ease-out`;
        root.style.opacity = "1";
      });

      releaseFocus = trapFocus(root);
      closeBtn.focus({ preventScroll: true });
      emitter.emit("open", { index, item: current() });
      if (settings.autoplay && !reduced()) controller.play();
      return controller;
    },

    close() {
      if (!open) return controller;
      open = false;
      growing = false;
      setPlaying(false);
      if (isFullscreen()) document.exitFullscreen().catch(() => {});
      if (media && media.tagName === "VIDEO") media.pause();
      if (items.length) fly(false);
      root.style.transition = reduced() ? "none" : `opacity ${ms()}ms ease-out`;
      root.style.opacity = "0";

      const finish = function () {
        hideTimer = null;
        root.style.display = "none";
        if (flight) flight.cancel();
        setMedia(null); // stops an embed that would play on unseen
        resetZoom(true);
        emitter.emit("closed", { index });
      };
      if (unlockScroll) {
        unlockScroll();
        unlockScroll = null;
      }
      if (releaseFocus) {
        releaseFocus();
        releaseFocus = null;
      }
      emitter.emit("close", { index });
      if (reduced() || !settings.speed) finish();
      else hideTimer = setTimeout(finish, settings.speed);
      return controller;
    },

    goTo(i) {
      if (!items.length) return controller;
      const next = settings.loop ? wrapIndex(i, items.length) : clamp(i, 0, items.length - 1);
      if (next === index) {
        // Nowhere to go, e.g. a single image: undo any half-finished swipe.
        root.style.opacity = "1";
        applyTransform(false);
        return controller;
      }
      index = next;
      growing = false; // only the picture that was opened grows
      root.style.opacity = "1";
      render();
      return controller;
    },
    next() {
      if (!settings.loop && index === items.length - 1) {
        applyTransform(false);
        return controller;
      }
      return controller.goTo(index + 1);
    },
    prev() {
      if (!settings.loop && index === 0) {
        applyTransform(false);
        return controller;
      }
      return controller.goTo(index - 1);
    },

    zoomIn() {
      zoomBy(ZOOM_STEP);
      return controller;
    },
    zoomOut() {
      zoomBy(1 / ZOOM_STEP);
      return controller;
    },

    play() {
      if (open && slideMs) setPlaying(true);
      return controller;
    },
    pause() {
      setPlaying(false);
      return controller;
    },

    toggleZoom(e) {
      if (!canZoom()) return controller;
      if (scale > 1) {
        resetZoom(false);
        return controller;
      }
      // Zoom toward the point that was clicked, or the centre without one.
      const at = e && e.clientX != null ? { x: e.clientX, y: e.clientY } : imageCenter();
      zoomAt(settings.zoomScale, at.x, at.y);
      applyTransform(false);
      return controller;
    },

    on(name, fn) {
      return emitter.on(name, fn);
    },

    destroy() {
      if (hideTimer !== null) clearTimeout(hideTimer);
      clearTimeout(slideTimer);
      open = false;
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      window.removeEventListener("resize", onResize);
      setMedia(null);
      if (unlockScroll) unlockScroll();
      if (releaseFocus) releaseFocus();
      emitter.clear();
      root.remove();
    },
  };

  buildThumbs();
  return controller;
}
