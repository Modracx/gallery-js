/*!
 * gallery-js — thumbnail collection and lightbox wiring
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */
import {
  GALLERY_KEY,
  createEmitter,
  ensureStyles,
  prefersReducedMotion,
  restoreAttribute,
  teardown,
} from "./core.js";
import { applyGrid } from "./grid.js";
import { bindHash } from "./hash.js";
import { createLightbox } from "./lightbox.js";
import { createTrigger, mediaType, normalizeItem } from "./media.js";

export const galleryDefaults = {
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
export function openItems(items, options = {}) {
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
export function createGallery(container, options = {}) {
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
export function getGallery(container) {
  const handle = container && container[GALLERY_KEY];
  return handle ? handle.controller : null;
}

/** Tear down the gallery on `container` and restore its original DOM. */
export function clearGallery(container) {
  teardown(container, GALLERY_KEY);
}
