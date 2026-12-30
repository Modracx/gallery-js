/*!
 * gallery-js/grid — thumbnail layout
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */
import { ensureStyles, restoreAttribute } from "./core.js";

export const gridDefaults = {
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
export function applyGrid(container, items, options = {}) {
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
