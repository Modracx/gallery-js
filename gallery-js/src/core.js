/*!
 * gallery-js — shared internals
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */

/** Teardown handle stashed on the container element. */
export const GALLERY_KEY = Symbol.for("gallery-js.gallery");

export function createElement(tag, style = {}) {
  const el = document.createElement(tag);
  Object.assign(el.style, style);
  return el;
}

export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

/** Put an attribute back to a value read earlier with getAttribute(). */
export function restoreAttribute(el, name, value) {
  // Writing first matters for `style`: Chrome leaves an empty attribute behind
  // when inline styles set from script are removed directly.
  el.setAttribute(name, value === null ? "" : value);
  if (value === null) el.removeAttribute(name);
}

/** Wrap `i` into [0, length). Handles negatives, unlike a bare `%`. */
export function wrapIndex(i, length) {
  if (!(length > 0)) return 0;
  return ((i % length) + length) % length;
}

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export function prefersReducedMotion() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

export function watchReducedMotion(callback) {
  if (typeof window === "undefined" || !window.matchMedia) return function () {};
  const mq = window.matchMedia(REDUCED_MOTION_QUERY);
  const handler = (e) => callback(e.matches);
  if (mq.addEventListener) {
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }
  mq.addListener(handler);
  return () => mq.removeListener(handler);
}

/** The smallest event emitter that does the job. */
export function createEmitter() {
  const handlers = Object.create(null);
  return {
    on(name, fn) {
      (handlers[name] || (handlers[name] = [])).push(fn);
      return function off() {
        const list = handlers[name];
        if (!list) return;
        const i = list.indexOf(fn);
        if (i !== -1) list.splice(i, 1);
      };
    },
    emit(name, payload) {
      const list = handlers[name];
      if (!list) return;
      // Copy first: a handler is allowed to unsubscribe itself.
      list.slice().forEach((fn) => fn(payload));
    },
    clear() {
      Object.keys(handlers).forEach((k) => delete handlers[k]);
    },
  };
}

const FOCUSABLE = [
  "a[href]",
  "iframe",
  "video[controls]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

/**
 * Keep Tab inside `root` while it is open, and hand focus back to whatever had
 * it when the trap is released. A modal that leaks focus to the page behind is
 * unusable with a screen reader.
 */
export function trapFocus(root) {
  const previouslyFocused = document.activeElement;

  function onKeyDown(e) {
    if (e.key !== "Tab") return;
    const items = Array.prototype.slice
      .call(root.querySelectorAll(FOCUSABLE))
      // `button` also matches tabindex="-1", which Tab never reaches.
      .filter((el) => el.tabIndex >= 0 && el.offsetParent !== null && !el.hasAttribute("data-gallery-guard"));
    if (!items.length) {
      e.preventDefault();
      return;
    }
    // -1 when focus is on the root itself, e.g. after clicking the backdrop.
    const at = items.indexOf(document.activeElement);
    if (e.shiftKey && at <= 0) {
      e.preventDefault();
      items[items.length - 1].focus();
    } else if (!e.shiftKey && (at === -1 || at === items.length - 1)) {
      e.preventDefault();
      items[0].focus();
    }
  }

  root.addEventListener("keydown", onKeyDown);

  return function release() {
    root.removeEventListener("keydown", onKeyDown);
    if (previouslyFocused && previouslyFocused.focus) {
      previouslyFocused.focus({ preventScroll: true });
    }
  };
}

/**
 * Stop the page behind a modal from scrolling, compensating for the
 * scrollbar's width so the layout does not jump as it disappears.
 */
export function lockScroll() {
  const body = document.body;
  const previousOverflow = body.style.overflow;
  const previousPadding = body.style.paddingRight;
  const gap = window.innerWidth - document.documentElement.clientWidth;

  body.style.overflow = "hidden";
  if (gap > 0) {
    const current = parseFloat(getComputedStyle(body).paddingRight) || 0;
    body.style.paddingRight = current + gap + "px";
  }

  return function unlock() {
    body.style.overflow = previousOverflow;
    body.style.paddingRight = previousPadding;
  };
}

/** Run and drop the teardown stored under `key`, if any. */
export function teardown(container, key) {
  if (container && container[key]) {
    container[key]();
    delete container[key];
  }
}

/** Fill "{index} of {total}" from `values`. Functions are called with them. */
export function format(template, values) {
  if (typeof template === "function") return template(values);
  return String(template).replace(/\{(\w+)\}/g, (match, key) =>
    key in values ? values[key] : match
  );
}

/** Stroke icons on a 24px grid. */
const ICONS = {
  close: "M6 6l12 12M18 6L6 18",
  prev: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  zoomIn: "M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.5 15.5L20 20M7.5 10.5h6M10.5 7.5v6",
  zoomOut: "M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.5 15.5L20 20M7.5 10.5h6",
  play: "M8 5l11 7-11 7z",
  pause: "M8 5v14M16 5v14",
  fullscreen: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
  exitFullscreen: "M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5",
  download: "M12 4v11M7 10.5l5 5 5-5M5 20h14",
  share: "M12 15V4M8 7.5L12 3.5l4 4M6 11H5v9h14v-9h-1",
  done: "M5 12.5l5 5L19 7",
};

const SVG_NS = "http://www.w3.org/2000/svg";

export function createIcon(name) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "gallery-icon");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", ICONS[name]);
  svg.appendChild(path);
  return svg;
}

const STYLES = `
.gallery-lightbox{position:fixed;inset:0;z-index:var(--gallery-z-index,2147483000);align-items:center;justify-content:center;background:var(--gallery-backdrop,rgba(8,8,10,.94));color:var(--gallery-color,#fff);font:var(--gallery-font,14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif);touch-action:none;outline:none;-webkit-user-select:none;user-select:none}
.gallery-lightbox .gallery-stage{position:absolute;inset:0;box-sizing:border-box;display:flex;align-items:center;justify-content:center;overflow:hidden}
.gallery-lightbox .gallery-figure{margin:0;max-width:92vw;max-height:var(--gallery-max-height,88vh);display:flex;align-items:center;justify-content:center}
.gallery-lightbox .gallery-image,.gallery-lightbox .gallery-video{display:block;width:auto;height:auto;max-width:92vw;max-height:var(--gallery-max-height,88vh)}
.gallery-lightbox .gallery-image{object-fit:contain;transform-origin:center;will-change:transform;-webkit-user-drag:none}
.gallery-lightbox .gallery-embed{display:block;border:0;width:min(92vw,calc(var(--gallery-max-height,88vh)*16/9));aspect-ratio:16/9;background:#000}
.gallery-lightbox .gallery-error{padding:24px;text-align:center}
.gallery-lightbox .gallery-spinner{position:absolute;box-sizing:border-box;width:36px;height:36px;border:3px solid;border-color:var(--gallery-accent,#fff) transparent transparent;border-radius:50%;pointer-events:none;animation:gallery-js-spin .7s linear infinite}
.gallery-lightbox .gallery-toolbar{position:absolute;top:var(--gallery-spacing,12px);inset-inline-end:var(--gallery-spacing,12px);z-index:3;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;max-width:calc(100% - 110px)}
.gallery-lightbox .gallery-button{box-sizing:border-box;display:flex;align-items:center;justify-content:center;width:var(--gallery-button-size,44px);height:var(--gallery-button-size,44px);margin:0;padding:0;border:1px solid var(--gallery-button-border,rgba(255,255,255,.18));border-radius:var(--gallery-button-radius,50%);background:var(--gallery-button-background,rgba(0,0,0,.42));color:inherit;font:inherit;font-size:18px;line-height:1;text-decoration:none;cursor:pointer}
.gallery-lightbox .gallery-button-custom{width:auto;min-width:var(--gallery-button-size,44px);padding:0 10px;border-radius:var(--gallery-button-radius,999px)}
.gallery-lightbox .gallery-button[hidden]{display:none}
.gallery-lightbox .gallery-button:disabled,.gallery-lightbox .gallery-button[aria-disabled=true]{opacity:.35;cursor:default}
.gallery-lightbox .gallery-button:focus-visible,.gallery-lightbox .gallery-thumb:focus-visible{outline:3px solid var(--gallery-accent,#fff);outline-offset:2px}
.gallery-lightbox .gallery-icon{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.gallery-lightbox .gallery-prev,.gallery-lightbox .gallery-next{position:absolute;top:50%;z-index:3;transform:translateY(-50%)}
.gallery-lightbox .gallery-prev{inset-inline-start:var(--gallery-spacing,12px)}
.gallery-lightbox .gallery-next{inset-inline-end:var(--gallery-spacing,12px)}
.gallery-lightbox[dir=rtl] .gallery-prev .gallery-icon,.gallery-lightbox[dir=rtl] .gallery-next .gallery-icon{transform:scaleX(-1)}
.gallery-lightbox .gallery-counter{position:absolute;top:calc(var(--gallery-spacing,12px) + 12px);inset-inline-start:calc(var(--gallery-spacing,12px) + 6px);z-index:3;opacity:.85;font-variant-numeric:tabular-nums}
.gallery-lightbox .gallery-caption{position:absolute;left:0;right:0;bottom:0;z-index:3;padding:16px 64px;text-align:center;background:var(--gallery-caption-background,linear-gradient(to top,rgba(0,0,0,.55),transparent));pointer-events:none}
.gallery-lightbox .gallery-thumbs{position:absolute;left:0;right:0;bottom:0;z-index:4;display:flex;gap:8px;padding:10px;justify-content:safe center;overflow-x:auto;background:var(--gallery-thumbs-background,rgba(0,0,0,.35))}
.gallery-lightbox .gallery-thumb{box-sizing:border-box;flex:0 0 auto;display:flex;align-items:center;justify-content:center;width:var(--gallery-thumb-width,56px);height:var(--gallery-thumb-height,42px);margin:0;padding:0;border:2px solid transparent;border-radius:4px;overflow:hidden;background:#222;color:inherit;opacity:.55;cursor:pointer}
.gallery-lightbox .gallery-thumb[aria-selected=true]{opacity:1;border-color:var(--gallery-accent,#fff)}
.gallery-lightbox .gallery-thumb img{display:block;width:100%;height:100%;object-fit:cover}
.gallery-lightbox .gallery-live{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%)}
[data-gallery-justified]::after{content:"";flex:1000000 1 0;min-width:0}
:where([data-gallery-type=video]){position:relative}
[data-gallery-type=video]::after{content:"";position:absolute;left:50%;top:50%;width:48px;height:48px;margin:-24px 0 0 -24px;border-radius:50%;pointer-events:none;background:rgba(0,0,0,.55) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%23fff'%3E%3Cpath d='M9 7l8 5-8 5z'/%3E%3C/svg%3E") center/32px no-repeat}
@keyframes gallery-js-spin{to{transform:rotate(360deg)}}
`;

const STYLES_KEY = Symbol.for("gallery-js.styles");

/** Add the library's stylesheet to the page, once. */
export function ensureStyles() {
  if (document[STYLES_KEY]) return;
  document[STYLES_KEY] = true;
  // A constructed sheet still works where the CSP forbids inline styles.
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(STYLES);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  } catch (e) {
    const style = document.createElement("style");
    style.textContent = STYLES;
    document.head.appendChild(style);
  }
}
