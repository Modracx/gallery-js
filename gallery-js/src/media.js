/*!
 * gallery-js/media — images, videos and embeds as gallery items
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */
const VIDEO_FILE = /\.(mp4|m4v|webm|ogv|mov)(?:[?#]|$)/i;
const YOUTUBE =
  /^(?:https?:)?\/\/(?:www\.|m\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{6,})/i;
const VIMEO =
  /^(?:https?:)?\/\/(?:www\.|player\.)?vimeo\.com\/(?:[^?#]*\/)?(\d{5,})(?:\/(\w+)|[^#]*[?&]h=(\w+))?/i;
const MEDIA_TYPES = ["image", "video", "embed"];

/** Player URL for a YouTube or Vimeo link, or null for anything else. */
export function embedUrl(src) {
  const youtube = YOUTUBE.exec(src);
  if (youtube) return `https://www.youtube-nocookie.com/embed/${youtube[1]}`;
  const vimeo = VIMEO.exec(src);
  if (vimeo) {
    const key = vimeo[2] || vimeo[3];
    return `https://player.vimeo.com/video/${vimeo[1]}${key ? `?h=${key}` : ""}`;
  }
  return null;
}

export function mediaType(src, explicit) {
  if (MEDIA_TYPES.indexOf(explicit) !== -1) return explicit;
  if (embedUrl(src)) return "embed";
  return VIDEO_FILE.test(src) ? "video" : "image";
}

/** Accept "photo.jpg" or { src, caption, … } and fill in the rest. */
export function normalizeItem(raw) {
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
export function createTrigger(item) {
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
