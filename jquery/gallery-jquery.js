/*!
 * jQuery gallery — responsive media gallery & accessible lightbox
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 *
 * Standalone file, needs only jQuery. Registers $.fn.Gallery.
 */
(function ($) {
  /* ---------------------------------------------------------------- *
   * core
   * ---------------------------------------------------------------- */

  /** Teardown handle stashed on the container element. */
  const GALLERY_KEY = Symbol.for("gallery-js.gallery");

  function createElement(tag, style = {}) {
    const el = document.createElement(tag);
    Object.assign(el.style, style);
    return el;
  }

  function clamp(value, min, max) {
    return value < min ? min : value > max ? max : value;
  }

  /** Put an attribute back to a value read earlier with getAttribute(). */
  function restoreAttribute(el, name, value) {
    // Writing first matters for `style`: Chrome leaves an empty attribute behind
    // when inline styles set from script are removed directly.
    el.setAttribute(name, value === null ? "" : value);
    if (value === null) el.removeAttribute(name);
  }

  /** Wrap `i` into [0, length). Handles negatives, unlike a bare `%`. */
  function wrapIndex(i, length) {
    if (!(length > 0)) return 0;
    return ((i % length) + length) % length;
  }

  const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

  function prefersReducedMotion() {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia(REDUCED_MOTION_QUERY).matches;
  }

  function watchReducedMotion(callback) {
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
  function createEmitter() {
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
  function trapFocus(root) {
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
  function lockScroll() {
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
  function teardown(container, key) {
    if (container && container[key]) {
      container[key]();
      delete container[key];
    }
  }

  /** Fill "{index} of {total}" from `values`. Functions are called with them. */
  function format(template, values) {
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

  function createIcon(name) {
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
  function ensureStyles() {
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

  /* ---------------------------------------------------------------- *
   * media
   * ---------------------------------------------------------------- */

  const VIDEO_FILE = /\.(mp4|m4v|webm|ogv|mov)(?:[?#]|$)/i;
  const YOUTUBE =
    /^(?:https?:)?\/\/(?:www\.|m\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{6,})/i;
  const VIMEO =
    /^(?:https?:)?\/\/(?:www\.|player\.)?vimeo\.com\/(?:[^?#]*\/)?(\d{5,})(?:\/(\w+)|[^#]*[?&]h=(\w+))?/i;
  const MEDIA_TYPES = ["image", "video", "embed"];

  /** Player URL for a YouTube or Vimeo link, or null for anything else. */
  function embedUrl(src) {
    const youtube = YOUTUBE.exec(src);
    if (youtube) return `https://www.youtube-nocookie.com/embed/${youtube[1]}`;
    const vimeo = VIMEO.exec(src);
    if (vimeo) {
      const key = vimeo[2] || vimeo[3];
      return `https://player.vimeo.com/video/${vimeo[1]}${key ? `?h=${key}` : ""}`;
    }
    return null;
  }

  function mediaType(src, explicit) {
    if (MEDIA_TYPES.indexOf(explicit) !== -1) return explicit;
    if (embedUrl(src)) return "embed";
    return VIDEO_FILE.test(src) ? "video" : "image";
  }

  /** Accept "photo.jpg" or { src, caption, … } and fill in the rest. */
  function normalizeItem(raw) {
    const data = typeof raw === "string" ? { src: raw } : raw || {};
    return {
      trigger: null,
      thumbEl: null,
      srcset: "",
      sizes: "",
      poster: "",
      thumb: null,
      caption: "",
      alt: "",
      ...data,
      type: mediaType(data.src || "", data.type),
    };
  }

  /** Thumbnail link for an item given as data. Mirrors what readItem() reads. */
  function createTrigger(item) {
    const link = document.createElement("a");
    link.href = item.src;
    const attributes = {
      srcset: item.srcset,
      sizes: item.sizes,
      poster: item.poster,
      caption: item.caption,
      category: Array.isArray(item.category) ? item.category.join(" ") : item.category,
      download: item.download,
      type: item.type === "image" ? "" : item.type,
    };
    Object.keys(attributes).forEach((name) => {
      if (attributes[name]) link.dataset[name] = attributes[name];
    });

    const thumb = item.thumb || item.poster || (item.type === "image" ? item.src : "");
    if (thumb) {
      const img = document.createElement("img");
      img.loading = "lazy";
      if (item.width && item.height) {
        img.width = item.width;
        img.height = item.height;
      }
      img.alt = item.alt || item.caption || "";
      img.src = thumb;
      link.appendChild(img);
    } else {
      link.textContent = item.caption || item.alt || item.src;
    }
    return link;
  }

  /* ---------------------------------------------------------------- *
   * grid
   * ---------------------------------------------------------------- */

  const gridDefaults = {
    /** "grid" lays the thumbnails out in even columns, "masonry" packs them by
     *  height, "justified" fills rows of equal height, "none" leaves your own
     *  CSS alone. */
    layout: "grid",
    /** Column count, or "auto" to fit as many as `minColumnWidth` allows. */
    columns: "auto",
    /** Narrowest a column may get before the count drops, in px. */
    minColumnWidth: 200,
    /** Px between thumbnails. */
    gap: 12,
    /**
     * Crop thumbnails to this width/height ratio — `1` for squares, `16/9` for
     * widescreen. `null` keeps each image's natural proportions.
     */
    aspectRatio: null,
    /** Round the thumbnail corners, in px. */
    radius: 6,
    /** Masonry reading order: "column" runs down each column, "row" runs across. */
    masonryOrder: "column",
    /** Height the rows of a justified layout aim for, in px. */
    rowHeight: 220,
  };

  const LAYOUTS = ["grid", "masonry", "justified", "none"];

  /** Used until a thumbnail's real proportions are known. */
  const FALLBACK_RATIO = 1.5;

  function thumbRatio(item) {
    const explicit = Number(item.trigger.dataset.ratio);
    if (explicit > 0) return explicit;
    const img = item.thumbEl;
    if (!img) return FALLBACK_RATIO;
    if (img.naturalWidth && img.naturalHeight) return img.naturalWidth / img.naturalHeight;
    const ratio = img.getAttribute("width") / img.getAttribute("height");
    return ratio > 0 && isFinite(ratio) ? ratio : FALLBACK_RATIO;
  }

  /** Rows of equal height, from flexbox alone: widths grow in step with ratios. */
  function justifyRows(container, items, settings) {
    Object.assign(container.style, {
      display: "flex",
      flexWrap: "wrap",
      alignItems: "flex-start",
      gap: settings.gap + "px",
    });
    container.setAttribute("data-gallery-justified", "");

    function size(item) {
      const ratio = thumbRatio(item);
      const cell = item.cell || item.trigger;
      cell.style.flex = `${ratio} 1 ${ratio * settings.rowHeight}px`;
      cell.style.minWidth = "0";
      item.trigger.style.aspectRatio = String(ratio);
      if (item.thumbEl) item.thumbEl.style.height = "100%";
    }

    function onLoad(e) {
      items.forEach((item) => {
        if (item.thumbEl === e.target) size(item);
      });
    }

    items.forEach(size);
    // `load` does not bubble, so listen on the way down.
    container.addEventListener("load", onLoad, true);
    return function () {
      container.removeEventListener("load", onLoad, true);
      container.removeAttribute("data-gallery-justified");
    };
  }

  /** Masonry that reads across: each thumbnail joins the shortest column. */
  function packRows(container, items, settings) {
    const cells = items.filter((it) => !it.hidden).map((it) => it.cell || it.trigger);
    if (getComputedStyle(container).position === "static") container.style.position = "relative";
    cells.forEach((cell) => {
      Object.assign(cell.style, { position: "absolute", margin: "0", boxSizing: "border-box" });
    });

    let lastWidth = 0;
    let widthBefore = 0;
    let changedAt = 0;

    /**
     * A layout can bring in the page's scrollbar, which narrows the container,
     * whose new layout needs no scrollbar, and so on forever. When the width
     * bounces straight back, stay with the narrower one.
     */
    function settle(width) {
      if (width === lastWidth) return width;
      const now = Date.now();
      if (width === widthBefore && width > lastWidth && now - changedAt < 500) return lastWidth;
      widthBefore = lastWidth;
      lastWidth = width;
      changedAt = now;
      return width;
    }

    function place() {
      const css = getComputedStyle(container);
      const px = (name) => parseFloat(css[name]) || 0;
      const available = container.clientWidth - px("paddingLeft") - px("paddingRight");
      if (available <= 0) return;
      const width = settle(available);
      const gap = settings.gap;
      const count =
        settings.columns === "auto"
          ? Math.max(1, Math.floor((width + gap) / (settings.minColumnWidth + gap)))
          : settings.columns;
      const columnWidth = (width - gap * (count - 1)) / count;
      const heights = new Array(count).fill(0);

      // Write every width before reading any height, for a single reflow.
      cells.forEach((cell) => {
        cell.style.width = columnWidth + "px";
      });
      const cellHeights = cells.map((cell) => cell.offsetHeight);
      cells.forEach((cell, i) => {
        const column = heights.indexOf(Math.min(...heights));
        const across = css.direction === "rtl" ? count - 1 - column : column;
        cell.style.left = px("paddingLeft") + across * (columnWidth + gap) + "px";
        cell.style.top = px("paddingTop") + heights[column] + "px";
        heights[column] += cellHeights[i] + gap;
      });

      const content = Math.max(0, Math.max(...heights) - gap);
      const extra =
        css.boxSizing === "border-box"
          ? px("paddingTop") + px("paddingBottom") + px("borderTopWidth") + px("borderBottomWidth")
          : 0;
      container.style.height = content + extra + "px";
    }

    place();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", place);
      container.addEventListener("load", place, true);
      return function () {
        window.removeEventListener("resize", place);
        container.removeEventListener("load", place, true);
      };
    }
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    });
    observer.observe(container);
    // Cells change height as their images load.
    cells.forEach((cell) => observer.observe(cell));
    return function () {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }

  /**
   * Lay the gallery's triggers out. Returns a cleanup that restores whatever the
   * container and items looked like first. Items marked `hidden` are taken out of
   * the layout, whichever one it is.
   */
  function applyGrid(container, items, options = {}) {
    const settings = { ...gridDefaults, ...options };
    if (LAYOUTS.indexOf(settings.layout) === -1) {
      throw new TypeError(
        `applyGrid: layout must be one of ${LAYOUTS.join(", ")}, got "${settings.layout}"`
      );
    }

    const saved = new Map(); // element -> its original style attribute
    function save(el) {
      if (el && !saved.has(el)) saved.set(el, el.getAttribute("style"));
    }
    save(container);
    items.forEach((it) => {
      save(it.trigger);
      save(it.thumbEl);
      save(it.cell);
    });

    let stopLayout = null;
    if (settings.layout !== "none") {
      ensureStyles();
      stopLayout = layOut(container, items, settings);
    }
    items.forEach((it) => {
      if (it.hidden) (it.cell || it.trigger).style.display = "none";
    });

    return function cleanup() {
      if (stopLayout) stopLayout();
      saved.forEach((value, el) => restoreAttribute(el, "style", value));
    };
  }

  function layOut(container, items, settings) {
    const columnMasonry = settings.layout === "masonry" && settings.masonryOrder !== "row";
    const crop = settings.aspectRatio && settings.layout === "grid";

    items.forEach((it) => {
      Object.assign(it.trigger.style, {
        display: "block",
        position: "relative",
        overflow: "hidden",
        borderRadius: settings.radius + "px",
        cursor: "zoom-in",
        ...(columnMasonry ? { breakInside: "avoid", marginBottom: settings.gap + "px" } : null),
        ...(crop ? { aspectRatio: String(settings.aspectRatio) } : null),
      });

      if (it.thumbEl) {
        Object.assign(it.thumbEl.style, {
          display: "block",
          width: "100%",
          height: crop ? "100%" : "auto",
          objectFit: "cover",
        });
      }
    });

    if (settings.layout === "justified") return justifyRows(container, items, settings);

    if (columnMasonry) {
      // CSS multi-column needs no measurement. The trade-off is reading order:
      // item 2 sits below item 1. `masonryOrder: "row"` measures instead.
      Object.assign(container.style, {
        columnCount: settings.columns === "auto" ? "" : String(settings.columns),
        columnWidth: settings.columns === "auto" ? settings.minColumnWidth + "px" : "",
        columnGap: settings.gap + "px",
      });
      return null;
    }

    if (settings.layout === "masonry") return packRows(container, items, settings);

    Object.assign(container.style, {
      display: "grid",
      gap: settings.gap + "px",
      gridTemplateColumns:
        settings.columns === "auto"
          ? `repeat(auto-fill, minmax(${settings.minColumnWidth}px, 1fr))`
          : `repeat(${settings.columns}, minmax(0, 1fr))`,
    });
    return null;
  }

  /* ---------------------------------------------------------------- *
   * lightbox
   * ---------------------------------------------------------------- */

  const lightboxDefaults = {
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
  function createLightbox(source, options = {}) {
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

  /* ---------------------------------------------------------------- *
   * hash
   * ---------------------------------------------------------------- */

  /**
   * Keep `#key=3` in step with a lightbox. Opening adds a history entry, so the
   * Back button closes the viewer rather than leaving the page.
   * Returns a function that stops syncing.
   */
  function bindHash(lightbox, key) {
    const prefix = `#${encodeURIComponent(key)}=`;
    let entered = false; // open, with the URL already showing it
    let pushed = false; // we added the entry, so closing should go back over it
    let returning = false; // a history.back() of ours has not landed yet

    function indexInUrl() {
      const hash = window.location.hash;
      const n = hash.indexOf(prefix) === 0 ? Number(hash.slice(prefix.length)) : 0;
      return n >= 1 && n % 1 === 0 ? n - 1 : -1;
    }

    // history.state belongs to the page's router: always hand it back unchanged.
    function write(method, hash) {
      const { pathname, search } = window.location;
      window.history[method](window.history.state, "", pathname + search + hash);
    }

    function enter() {
      entered = true;
      if (indexInUrl() === lightbox.index) return;
      write("pushState", prefix + (lightbox.index + 1));
      pushed = true;
    }

    function openFromUrl() {
      const i = indexInUrl();
      if (i >= 0 && i < lightbox.items.length) lightbox.open(i);
    }

    function onPopState() {
      const wasReturning = returning;
      returning = false;
      if (indexInUrl() >= 0) {
        openFromUrl();
      } else if (lightbox.isOpen) {
        pushed = false;
        // Reopened before our own back() landed: put the entry back instead.
        if (wasReturning) enter();
        else lightbox.close();
      }
    }

    const offs = [
      lightbox.on("open", enter),
      lightbox.on("change", ({ index }) => {
        if (entered && indexInUrl() !== index) write("replaceState", prefix + (index + 1));
      }),
      lightbox.on("close", () => {
        entered = false;
        if (indexInUrl() < 0) return;
        if (pushed) {
          returning = true;
          window.history.back();
        } else {
          write("replaceState", "");
        }
        pushed = false;
      }),
    ];
    window.addEventListener("popstate", onPopState);

    // Wait a tick, so galleries sharing a group have all joined it.
    let bound = true;
    Promise.resolve().then(() => {
      if (bound && !lightbox.isOpen) openFromUrl();
    });

    return function unbind() {
      bound = false;
      window.removeEventListener("popstate", onPopState);
      offs.forEach((off) => off());
      if (entered && indexInUrl() >= 0) write("replaceState", "");
    };
  }

  /* ---------------------------------------------------------------- *
   * gallery
   * ---------------------------------------------------------------- */

  const galleryDefaults = {
    /** Which descendants are gallery items. */
    itemSelector: "a, [data-gallery-item]",
    /** Open the lightbox when an item is activated. */
    lightbox: true,
    /** Re-scan the container when its children change. */
    observeMutations: true,
    /** Galleries with the same group name share one viewer. */
    group: null,
    /** Put the open picture in the URL: `true` for #photo=3, or your own key. */
    hash: false,
    /** Show only items in this category (`data-category`). `null` shows all. */
    filter: null,
    /** Element or selector holding [data-gallery-filter="category"] buttons. */
    filterControls: null,
    /** ({ page, gallery }) => items to append, now or as a promise. Empty ends it. */
    loadMore: null,
    /** "scroll" loads near the end of the page, "manual" waits for loadMore(). */
    loadMoreOn: "scroll",
  };

  /** Attributes prepareTriggers() may add, and destroy() has to put back. */
  const TRIGGER_ATTRIBUTES = [
    "data-gallery-index",
    "data-gallery-type",
    "tabindex",
    "role",
    "aria-label",
  ];

  const LAYOUT_ANIMATION_MS = 300;
  /** How far ahead of the end to fetch more, in px and in open pictures. */
  const LOAD_AHEAD_PX = 600;
  const LOAD_AHEAD_ITEMS = 2;

  /** The child of `container` that `el` sits in: its cell in the layout. */
  function cellOf(el, container) {
    let cell = el;
    while (cell.parentElement && cell.parentElement !== container) cell = cell.parentElement;
    return cell;
  }

  /**
   * Read one item out of its trigger element.
   *
   * The full-size source is looked for in the order a marked-up gallery usually
   * provides it: an explicit `data-src`, then the href of a wrapping link, then
   * the thumbnail itself as a last resort.
   */
  function readItem(trigger, container) {
    const data = trigger.dataset;
    const thumbEl = trigger.matches("img") ? trigger : trigger.querySelector("img");
    const thumb = thumbEl ? thumbEl.currentSrc || thumbEl.getAttribute("src") : null;
    const src = data.src || (trigger.tagName === "A" ? trigger.getAttribute("href") : null) || thumb;

    const figure = trigger.closest("figure");
    const figcaption = figure ? figure.querySelector("figcaption") : null;
    const alt = thumbEl ? thumbEl.getAttribute("alt") || "" : "";

    return {
      trigger,
      thumbEl,
      cell: cellOf(trigger, container),
      hidden: false,
      src,
      srcset: data.srcset || "",
      sizes: data.sizes || "",
      type: mediaType(src || "", data.type),
      poster: data.poster || "",
      download: data.download || "",
      categories: (data.category || "").split(/\s+/).filter(Boolean),
      thumb,
      caption: data.caption || (figcaption ? figcaption.textContent.trim() : "") || alt,
      alt,
    };
  }

  /** What loadMore() and add() accept: elements, data, or any list of either. */
  function toNodes(content) {
    if (!content) return [];
    if (content instanceof Node) {
      return content.nodeType === Node.DOCUMENT_FRAGMENT_NODE
        ? Array.from(content.children)
        : [content];
    }
    const list = typeof content === "string" || !("length" in content) ? [content] : content;
    return Array.from(list).map((it) =>
      it instanceof Node ? it : createTrigger(normalizeItem(it))
    );
  }

  function hashKey(hash) {
    return hash === true ? "photo" : String(hash);
  }

  const groups = new Map();

  /**
   * The viewer behind one gallery, or behind every gallery sharing a group name.
   * Its pictures are all the members' visible ones, in page order.
   */
  function joinGroup(name, member) {
    const key = name === null || name === undefined ? null : String(name);
    let group = key === null ? null : groups.get(key);

    if (!group) {
      const members = [];
      let unbindHash = null;

      group = {
        members,
        lightbox: null,
        items() {
          return members.reduce((all, m) => all.concat(m.items()), []);
        },
        /** Position of a member's first picture among the whole group's. */
        offset(of) {
          return members
            .slice(0, members.indexOf(of))
            .reduce((n, m) => n + m.items().length, 0);
        },
        refresh() {
          if (group.lightbox) group.lightbox.setItems(group.items());
        },
        ensureLightbox(settings) {
          if (group.lightbox) return group.lightbox;
          const lightbox = createLightbox(group.items(), settings);
          group.lightbox = lightbox;
          ["open", "close", "closed", "change", "error", "slideshow"].forEach((event) =>
            lightbox.on(event, (payload) => {
              members.slice().forEach((m) => m.emit(event, payload));
            })
          );
          lightbox.on("close", () => {
            // Send focus back to the thumbnail the viewer landed on, not the one
            // it started from — otherwise arrowing through images loses your place.
            const item = lightbox.items[lightbox.index];
            if (item && item.trigger.focus) item.trigger.focus({ preventScroll: true });
          });
          if (settings.hash) unbindHash = bindHash(lightbox, hashKey(settings.hash));
          return lightbox;
        },
        leave(m) {
          members.splice(members.indexOf(m), 1);
          if (members.length) {
            group.refresh();
            return;
          }
          if (key !== null) groups.delete(key);
          if (unbindHash) unbindHash();
          if (group.lightbox) group.lightbox.destroy();
        },
      };
      if (key !== null) groups.set(key, group);
    }

    group.members.push(member);
    group.members.sort((a, b) =>
      a.container.compareDocumentPosition(b.container) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
    );
    return group;
  }

  /**
   * Open the viewer over a list of URLs or { src, caption, … } objects, with no
   * thumbnails on the page. It removes itself once closed.
   */
  function openItems(items, options = {}) {
    const lightbox = createLightbox(items, options);
    const unbindHash = options.hash ? bindHash(lightbox, hashKey(options.hash)) : null;
    lightbox.on("closed", () => {
      if (unbindHash) unbindHash();
      lightbox.destroy();
    });
    if (!lightbox.items.length) lightbox.destroy();
    return lightbox.open(options.index || 0);
  }

  /**
   * Turn `container`'s thumbnails into a gallery.
   * Any gallery already on that container is torn down first.
   */
  function createGallery(container, options = {}) {
    if (!container) throw new TypeError("createGallery: container is required");
    clearGallery(container);

    const settings = { ...galleryDefaults, ...options };
    if (settings.loadMore && typeof settings.loadMore !== "function") {
      throw new TypeError("createGallery: loadMore must be a function");
    }
    const emitter = createEmitter();
    const cleanups = [];

    let all = []; // every item in the container
    let items = []; // the ones the filter lets through
    let filter = settings.filter;
    const savedTriggers = new Map(); // trigger -> its original attribute values
    let gridCleanup = null;
    let observer = null;
    let destroyed = false;

    const member = { container, items: () => items, emit: emitter.emit };
    let group = null;

    ensureStyles();

    function scan() {
      const found = Array.prototype.slice
        .call(container.querySelectorAll(settings.itemSelector))
        // Never treat the lightbox's own chrome as a gallery item.
        .filter((el) => !el.closest("[data-gallery-lightbox]"));
      const read = found.map((el) => readItem(el, container)).filter((it) => it.src);

      // A wrapper holding several triggers is not a cell: lay those out directly.
      const perCell = new Map();
      read.forEach((it) => perCell.set(it.cell, (perCell.get(it.cell) || 0) + 1));
      read.forEach((it) => {
        if (perCell.get(it.cell) > 1) it.cell = it.trigger;
        it.hidden = !passes(it);
      });
      return read;
    }

    function passes(item) {
      if (typeof filter === "function") return !!filter(item);
      return !filter || filter === "*" || item.categories.indexOf(String(filter)) !== -1;
    }

    function restoreTrigger(t) {
      savedTriggers.get(t).forEach((value, n) => {
        restoreAttribute(t, TRIGGER_ATTRIBUTES[n], value);
      });
      savedTriggers.delete(t);
    }

    function prepareTriggers() {
      const live = new Set(items.map((it) => it.trigger));
      Array.from(savedTriggers.keys()).forEach((t) => {
        if (!live.has(t)) restoreTrigger(t);
      });

      items.forEach((it, i) => {
        const t = it.trigger;
        if (!savedTriggers.has(t)) {
          savedTriggers.set(t, TRIGGER_ATTRIBUTES.map((name) => t.getAttribute(name)));
        }
        t.dataset.galleryIndex = String(i);
        // Marks thumbnails that play, for the badge in the stylesheet.
        if (it.type !== "image") t.dataset.galleryType = "video";
        // A non-link trigger still has to be reachable and operable by keyboard.
        if (t.tagName !== "A" && t.tagName !== "BUTTON") {
          if (!t.hasAttribute("tabindex")) t.setAttribute("tabindex", "0");
          if (!t.hasAttribute("role")) t.setAttribute("role", "button");
        }
        if (!t.hasAttribute("aria-label") && it.caption && !it.thumbEl) {
          t.setAttribute("aria-label", it.caption);
        }
      });
    }

    function indexOfEvent(e) {
      const trigger = e.target.closest("[data-gallery-index]");
      if (!trigger || !container.contains(trigger)) return -1;
      return Number(trigger.dataset.galleryIndex);
    }

    function onClick(e) {
      if (!settings.lightbox) return;
      // Ctrl, Cmd or Shift on a link asks for a new tab or window: allow it.
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const i = indexOfEvent(e);
      if (i < 0) return;
      // The href is the fallback for a no-JS visitor; with JS it is ours.
      e.preventDefault();
      controller.open(i);
    }

    function onKeyDown(e) {
      if (!settings.lightbox) return;
      if (e.key !== "Enter" && e.key !== " ") return;
      const i = indexOfEvent(e);
      if (i < 0) return;
      const trigger = e.target.closest("[data-gallery-index]");
      // Links already activate on Enter; only synthesise the missing cases.
      if (trigger.tagName === "A" && e.key === "Enter") return;
      e.preventDefault();
      controller.open(i);
    }

    container.addEventListener("click", onClick);
    container.addEventListener("keydown", onKeyDown);
    cleanups.push(() => container.removeEventListener("click", onClick));
    cleanups.push(() => container.removeEventListener("keydown", onKeyDown));

    function build() {
      if (gridCleanup) {
        gridCleanup();
        gridCleanup = null;
      }
      all = scan();
      items = all.filter((it) => !it.hidden);
      prepareTriggers();
      gridCleanup = applyGrid(container, all, settings);
      if (group) group.refresh();
      if (observer) observer.takeRecords(); // changes already accounted for
      emitter.emit("update", { items });
    }

    build();
    group = joinGroup(settings.group, member);
    group.refresh();
    // The URL may name a picture, now or after Forward, so be ready for it.
    if (settings.hash && settings.lightbox) group.ensureLightbox(settings);

    if (settings.observeMutations && typeof MutationObserver !== "undefined") {
      let queued = false;
      observer = new MutationObserver(() => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
          queued = false;
          if (!destroyed) build();
        });
      });
      observer.observe(container, { childList: true, subtree: true });
      cleanups.push(() => observer.disconnect());
    }

    /* ---- filtering ---- */

    /** Run `change`, then slide every cell from where it was to where it is. */
    function animateLayout(change) {
      const cells = () => items.map((it) => it.cell);
      if (prefersReducedMotion() || settings.speed === 0 || !container.animate) {
        change();
        return;
      }
      const before = new Map(cells().map((cell) => [cell, cell.getBoundingClientRect()]));
      change();
      // Read every position before starting any animation.
      const after = cells().map((cell) => [cell, cell.getBoundingClientRect()]);
      const timing = { duration: LAYOUT_ANIMATION_MS, easing: "ease-out" };
      after.forEach(([cell, to]) => {
        const from = before.get(cell);
        if (!from) {
          cell.animate([{ opacity: 0, transform: "scale(0.9)" }, { opacity: 1, transform: "none" }], timing);
          return;
        }
        const dx = from.left - to.left;
        const dy = from.top - to.top;
        if (!dx && !dy) return;
        cell.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], timing);
      });
    }

    const controls =
      typeof settings.filterControls === "string"
        ? document.querySelector(settings.filterControls)
        : settings.filterControls;

    function filterButtons() {
      return controls ? Array.from(controls.querySelectorAll("[data-gallery-filter]")) : [];
    }

    function syncFilterButtons() {
      filterButtons().forEach((button) => {
        const value = button.dataset.galleryFilter;
        const on = value === "" || value === "*" ? !filter || filter === "*" : value === String(filter);
        button.setAttribute("aria-pressed", String(on));
      });
    }

    if (controls) {
      const saved = filterButtons().map((b) => [b, b.getAttribute("aria-pressed")]);
      const onFilterClick = (e) => {
        const button = e.target.closest("[data-gallery-filter]");
        if (button) controller.filter(button.dataset.galleryFilter);
      };
      controls.addEventListener("click", onFilterClick);
      syncFilterButtons();
      cleanups.push(() => {
        controls.removeEventListener("click", onFilterClick);
        saved.forEach(([button, value]) => restoreAttribute(button, "aria-pressed", value));
      });
    }

    /* ---- loading more ---- */

    let page = 1;
    let loading = null;
    let exhausted = !settings.loadMore;
    let watchEnd = function () {};

    function append(content) {
      const nodes = toNodes(content);
      nodes.forEach((node) => container.appendChild(node));
      if (nodes.length) build();
      return nodes.length;
    }

    function loadMore() {
      if (destroyed || exhausted) return Promise.resolve(false);
      if (loading) return loading;
      container.setAttribute("aria-busy", "true");

      const finish = function () {
        loading = null;
        container.removeAttribute("aria-busy");
      };
      loading = Promise.resolve()
        .then(() => settings.loadMore({ page, gallery: controller }))
        .then(
          (content) => {
            finish();
            if (destroyed) return false;
            const count = append(content);
            if (count) page += 1;
            else exhausted = true;
            emitter.emit("load", { count, done: exhausted });
            if (!exhausted) watchEnd();
            return count > 0;
          },
          (error) => {
            // Not retried on its own: a failing server would be asked forever.
            finish();
            emitter.emit("loaderror", { error });
            return false;
          }
        );
      return loading;
    }

    if (settings.loadMore && settings.loadMoreOn === "scroll") {
      if (typeof IntersectionObserver !== "undefined") {
        const end = document.createElement("div");
        end.setAttribute("data-gallery-end", "");
        container.after(end);
        const endObserver = new IntersectionObserver(
          (entries) => {
            if (entries.some((entry) => entry.isIntersecting)) loadMore();
          },
          { rootMargin: `0px 0px ${LOAD_AHEAD_PX}px 0px` }
        );
        // Observing afresh reports again if the end is still in view.
        watchEnd = function () {
          endObserver.unobserve(end);
          endObserver.observe(end);
        };
        watchEnd();
        cleanups.push(() => {
          endObserver.disconnect();
          end.remove();
        });
      }
      // Browsing in the viewer reaches the end too.
      emitter.on("change", ({ index }) => {
        if (index >= group.lightbox.items.length - 1 - LOAD_AHEAD_ITEMS) loadMore();
      });
    }

    /** Forward a call to the viewer, if there is one. */
    function viewer(method) {
      return function () {
        if (group.lightbox) group.lightbox[method]();
        return controller;
      };
    }

    const controller = {
      container,
      settings,
      get items() {
        return items.slice();
      },
      get length() {
        return items.length;
      },
      get lightbox() {
        return group.lightbox;
      },
      get isOpen() {
        return !!group.lightbox && group.lightbox.isOpen;
      },
      get isPlaying() {
        return !!group.lightbox && group.lightbox.isPlaying;
      },
      /** Among this gallery's own pictures; -1 while a group shows another's. */
      get index() {
        if (!group.lightbox) return -1;
        const i = group.lightbox.index - group.offset(member);
        return i >= 0 && i < items.length ? i : -1;
      },

      open(i) {
        if (!items.length) return controller;
        const at = Math.min(Math.max(i || 0, 0), items.length - 1);
        group.ensureLightbox(settings).open(group.offset(member) + at);
        return controller;
      },
      goTo(i) {
        if (group.lightbox) group.lightbox.goTo(group.offset(member) + i);
        return controller;
      },
      close: viewer("close"),
      next: viewer("next"),
      prev: viewer("prev"),
      play: viewer("play"),
      pause: viewer("pause"),
      zoomIn: viewer("zoomIn"),
      zoomOut: viewer("zoomOut"),

      /** Re-scan the container after adding or removing thumbnails. */
      update() {
        build();
        return controller;
      },

      /** Append URLs, { src, … } objects or elements. */
      add(content) {
        append(content);
        return controller;
      },

      /** Show one category, or whatever a function returns true for. */
      filter(next) {
        filter = next || null;
        animateLayout(build);
        syncFilterButtons();
        return controller;
      },

      /** Fetch the next page now. Resolves to false when there was nothing. */
      loadMore,

      on(name, fn) {
        const off = emitter.on(name, fn);
        cleanups.push(off);
        return off;
      },

      destroy() {
        teardown(container, GALLERY_KEY);
      },
    };

    const cleanup = function () {
      destroyed = true;
      cleanups.forEach((fn) => fn());
      emitter.clear();
      if (gridCleanup) gridCleanup();
      if (loading) container.removeAttribute("aria-busy");
      items = [];
      group.leave(member);
      Array.from(savedTriggers.keys()).forEach(restoreTrigger);
    };

    cleanup.controller = controller;
    container[GALLERY_KEY] = cleanup;
    return controller;
  }

  /** Get the controller for a container, or null if it has no gallery. */
  function getGallery(container) {
    const handle = container && container[GALLERY_KEY];
    return handle ? handle.controller : null;
  }

  /** Tear down the gallery on `container` and restore its original DOM. */
  function clearGallery(container) {
    teardown(container, GALLERY_KEY);
  }

  /* ---------------------------------------------------------------- *
   * autoinit
   * ---------------------------------------------------------------- */

  /** Elements carrying this attribute are picked up by autoInit(). */
  const AUTO_SELECTOR = "[data-gallery]";

  /** Our own markers, which must never be read back as options. */
  const RESERVED = ["gallery", "galleryItem", "galleryIndex", "galleryLightbox", "galleryType", "galleryJustified"];

  /** "3" -> 3, "false" -> false, "" -> true, JSON -> object, "auto" -> "auto". */
  function coerce(raw) {
    if (raw === "") return true; // bare `data-gallery-thumbnails` reads as on
    if (raw === "true") return true;
    if (raw === "false") return false;
    if (raw === "null") return null;

    // Structured values such as breakpoints have to survive a data attribute.
    const trimmed = raw.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return JSON.parse(trimmed);
      } catch (e) {
        throw new SyntaxError(`gallery-js: expected JSON in a data attribute, got ${raw}`);
      }
    }

    const n = Number(raw);
    return trimmed !== "" && !Number.isNaN(n) ? n : raw;
  }

  /** galleryMinColumnWidth -> minColumnWidth */
  function optionName(datasetKey) {
    const rest = datasetKey.slice("gallery".length);
    return rest.charAt(0).toLowerCase() + rest.slice(1);
  }

  /**
   * Read options off an element's data attributes.
   *
   * `data-gallery` may hold a JSON object; individual `data-gallery-*` attributes
   * are merged over it, which is easier to produce from a CMS field than
   * embedded JSON:
   *
   *   <div data-gallery='{"columns":4}' data-gallery-thumbnails>
   *   <div data-gallery data-gallery-columns="3" data-gallery-aspect-ratio="1">
   */
  function readGalleryOptions(el) {
    const options = {};

    const json = el.getAttribute("data-gallery");
    if (json && json.trim() && json.trim() !== "true") {
      try {
        Object.assign(options, JSON.parse(json));
      } catch (e) {
        throw new SyntaxError(
          `gallery-js: data-gallery is not valid JSON on <${el.tagName.toLowerCase()}> — ` +
            `received ${json}`
        );
      }
    }

    Object.keys(el.dataset).forEach((key) => {
      if (!key.startsWith("gallery") || RESERVED.indexOf(key) !== -1) return;
      options[optionName(key)] = coerce(el.dataset[key]);
    });

    return options;
  }

  /** Elements under `root` that want a gallery and do not already have one. */
  function autoTargets(root, hasGallery) {
    const scope = root || document;
    const found = [];
    if (scope.matches && scope.matches(AUTO_SELECTOR)) found.push(scope);
    if (scope.querySelectorAll) {
      Array.prototype.push.apply(
        found,
        Array.prototype.slice.call(scope.querySelectorAll(AUTO_SELECTOR))
      );
    }
    // Skip anything already initialised so autoInit is safe to call repeatedly.
    return found.filter((el) => !hasGallery(el));
  }

  const defaults = Object.assign({}, galleryDefaults);

  function create(container, options) {
    const opts = options || {};
    const settings = Object.assign({}, defaults, opts);
    return createGallery(container, settings);
  }

  function clear(container) {
    clearGallery(container);
  }

  function autoInit(root) {
    return autoTargets(root, getGallery).map(function (el) {
      return create(el, readGalleryOptions(el));
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      autoInit(document);
    });
  } else {
    autoInit(document);
  }

  $.fn.Gallery = function (method, a) {
    return this.each(function () {
      if (method === "create" || method === undefined) {
        create(this, a);
        return;
      }
      if (method === "clear" || method === "destroy") {
        clear(this);
        return;
      }
    });
  };

  $.Gallery = {
    create: create,
    open: openItems,
    clear: clear,
    get: getGallery,
    autoInit: autoInit,
    defaults: defaults,
  };
})(jQuery);
