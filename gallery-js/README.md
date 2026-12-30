# @modracx/gallery-js

Image gallery for the web: a responsive thumbnail grid (or masonry), and an
accessible lightbox with zoom, pan, swipe, keyboard control and proper focus
trapping. Zero dependencies, no build step.

```bash
npm install @modracx/gallery-js
```

```js
import Gallery from "@modracx/gallery-js";

Gallery.create(document.querySelector("#photos"), {
  columns: "auto",
  minColumnWidth: 200,
  aspectRatio: 1,
  gap: 12,
});
```

It reads ordinary markup — a link wrapping a thumbnail is all it needs, and
that markup keeps working with JavaScript off:

```html
<div id="photos">
  <a href="beach-full.jpg" data-caption="Low tide, October">
    <img src="beach-thumb.jpg" alt="A wide empty beach" />
  </a>
</div>
```

---

## Contents

- [Where the data comes from](#where-the-data-comes-from)
- [Options](#options)
- [The controller](#the-controller)
- [Events](#events)
- [Layout](#layout)
- [The lightbox](#the-lightbox)
- [Videos](#videos)
- [Opening from data](#opening-from-data)
- [Filtering](#filtering)
- [Loading more](#loading-more)
- [Groups and shareable links](#groups-and-shareable-links)
- [Theming](#theming)
- [Translation](#translation)
- [Declarative setup](#declarative-setup)
- [jQuery](#jquery)
- [Granular API](#granular-api)
- [Accessibility](#accessibility)
- [Browser support](#browser-support)

---

## Where the data comes from

Each item is read from its trigger element, in this order:

| Field | Looked for in |
| --- | --- |
| **Full-size src** | `data-src`, then the `href` of a wrapping `<a>`, then the thumbnail's own `src` |
| **Thumbnail** | the trigger's `<img>` (`currentSrc`, so responsive `srcset` is respected) |
| **Caption** | `data-caption`, then an enclosing `<figure>`'s `<figcaption>`, then the image's `alt` |
| **Alt text** | the thumbnail's `alt` |
| **Responsive source** | `data-srcset` and `data-sizes`, for the full-size image |
| **Type** | `data-type` (`image`, `video`, `embed`), else guessed from the URL |
| **Video still** | `data-poster` |
| **Categories** | `data-category`, separated by spaces |
| **Proportions** | `data-ratio`, else the thumbnail's own (justified layout) |
| **Download file** | `data-download`, else the full-size src |

Items with no resolvable source are skipped rather than rendered as a broken
frame. The `href` fallback is deliberate: it means the gallery degrades to
plain links when JavaScript does not run, and `create()` calls
`preventDefault()` only once it is in charge.

---

## Options

### Gallery

| Option | Type | Default | Notes |
| --- | --- | --- | --- |
| `itemSelector` | string | `"a, [data-gallery-item]"` | Which descendants are items. |
| `lightbox` | boolean | `true` | Off means layout only — your own click handling. |
| `observeMutations` | boolean | `true` | `MutationObserver` re-scans when thumbnails are added or removed. |
| `group` | string | `null` | Galleries with the same name share one viewer. |
| `hash` | boolean \| string | `false` | Put the open picture in the URL. |
| `filter` | string \| function | `null` | Category to start with. |
| `filterControls` | element \| selector | `null` | Holds the filter buttons. |
| `loadMore` | function | `null` | Supplies further pages. |
| `loadMoreOn` | `"scroll"` \| `"manual"` | `"scroll"` | |

### Layout

| Option | Type | Default | Notes |
| --- | --- | --- | --- |
| `layout` | `"grid"` \| `"masonry"` \| `"justified"` \| `"none"` | `"grid"` | `"none"` leaves your CSS alone. |
| `columns` | number \| `"auto"` | `"auto"` | `"auto"` fits as many as `minColumnWidth` allows. |
| `minColumnWidth` | number | `200` | Px, for `columns: "auto"`. |
| `gap` | number | `12` | Px. |
| `aspectRatio` | number \| `null` | `null` | `1` crops to squares, `16/9` to widescreen. `null` keeps natural proportions. |
| `radius` | number | `6` | Thumbnail corner radius in px. |
| `masonryOrder` | `"column"` \| `"row"` | `"column"` | `"row"` reads across instead of down. |
| `rowHeight` | number | `220` | Px a justified row aims for. |

### Lightbox

| Option | Type | Default | Notes |
| --- | --- | --- | --- |
| `loop` | boolean | `true` | Wrap past the ends. |
| `counter` | boolean | `true` | The "3 / 12" readout. |
| `captions` | boolean | `true` | |
| `arrows` | boolean | `true` | |
| `thumbnails` | boolean | `false` | Strip along the bottom. |
| `closeOnBackdrop` | boolean | `true` | |
| `speed` | number | `200` | Fade ms. |
| `backdrop` | string | `null` | Any CSS colour. Default is `--gallery-backdrop`, near-black. |
| `zoom` | boolean | `true` | |
| `zoomButtons` | boolean | `true` | |
| `zoomScale` | number | `2.5` | Click and double-click zoom level. |
| `maxZoom` | number | `6` | Ceiling for wheel and pinch. |
| `preload` | number | `1` | Images either side to fetch ahead. |
| `transition` | `"fade"` \| `"zoom"` | `"fade"` | `"zoom"` grows the image out of its thumbnail. |
| `slideshow` | number \| boolean | `false` | Ms per picture (`true` is 5000). Adds a play button. |
| `autoplay` | boolean | `false` | Start the slideshow on open. Ignored under reduced motion. |
| `fullscreen` | boolean | `false` | Button, where the browser supports it. |
| `download` | boolean | `false` | Button. |
| `share` | boolean | `false` | Button: the system share sheet, or copy the link. |
| `buttons` | array | `[]` | [Your own buttons](#your-own-buttons). |
| `direction` | `"auto"` \| `"ltr"` \| `"rtl"` | `"auto"` | Follows the page. |
| `labels` | object | — | [All text](#translation). |

---

## The controller

```js
const g = Gallery.create(el);

g.open(2);        // open at an index
g.close();
g.next();
g.prev();
g.goTo(0);
g.play();         // slideshow, with the `slideshow` option
g.pause();
g.zoomIn();
g.zoomOut();
g.filter("sea");  // one category; g.filter() for all
g.add(items);     // append URLs, { src, … } objects or elements
g.loadMore();     // promise of true, or false when there is no more
g.update();       // re-scan after changing thumbnails
g.destroy();      // restores the original DOM exactly

g.items;          // [{ trigger, thumbEl, src, type, caption, alt, … }, …]
g.length;
g.isOpen;
g.isPlaying;
g.index;          // the picture showing, or shown last; -1 before that
g.lightbox;       // the viewer, created lazily on first open
```

---

## Events

```js
const off = g.on("change", ({ index, item }) => console.log(item.caption));
off();
```

| Event | Fires when |
| --- | --- |
| `open` / `close` | The viewer opened or closed. |
| `closed` | The closing animation has finished. |
| `change` | A different image became active. |
| `error` | An image or video failed to load. |
| `slideshow` | It started or stopped: `{ playing }`. |
| `update` | The container was re-scanned. |
| `load` | `loadMore` finished: `{ count, done }`. |
| `loaderror` | `loadMore` failed: `{ error }`. |

---

## Layout

`"grid"` uses CSS grid — `repeat(auto-fill, minmax(minColumnWidth, 1fr))` for
`columns: "auto"`, or a fixed count. With `aspectRatio` set, thumbnails are
cropped with `object-fit: cover`.

`"masonry"` uses CSS multi-column, which needs no measurement and no reflow
loop. The trade-off is **reading order**: columns fill top-to-bottom, so item 2
sits below item 1 rather than beside it. With `masonryOrder: "row"` each
thumbnail joins the shortest column instead, so the order reads across; this
measures the thumbnails and follows them with a `ResizeObserver`.

`"justified"` fills every row edge to edge at an equal height, without cropping.
Give thumbnails `width` and `height` attributes (or `data-ratio`) so the rows
are right before the images load.

`"none"` applies no layout at all — useful when you only want the lightbox:

```js
Gallery.create(el, { layout: "none" });
```

---

## The lightbox

The viewer is built on first open and then **kept in the DOM, hidden**, rather
than rebuilt each time — rebuilding it would drop the browser's decoded-image
cache along with it.

| Input | Does |
| --- | --- |
| `←` `→` | Previous / next |
| `Home` `End` | First / last |
| `Escape` | Close |
| `+` `-` `0` | Zoom in / out / reset |
| Click, double-click, wheel | Zoom (toward the pointer) |
| Drag while zoomed | Pan, clamped to the image |
| Two-finger pinch | Zoom |
| Swipe left/right | Previous / next |
| Swipe down | Dismiss |
| Click the backdrop | Close |

`preload` fetches the neighbouring images so a left/right press shows something
immediately. A failed image reports an `error` event and shows a message rather
than an empty frame. In right-to-left pages the arrows and swipes are mirrored.

### Your own buttons

```js
Gallery.create(el, {
  buttons: [{
    name: "buy",                 // adds the class gallery-buy
    label: "Buy a print",        // accessible name
    icon: "€",                   // text, or an element such as an SVG
    onClick: ({ item, index }) => order(item.src),
    visible: (item) => item.type === "image",
  }],
});
```

---

## Videos

Link to a video file, or to a YouTube or Vimeo page, as you would to an image:

```html
<a href="tide.mp4" data-caption="High tide"><img src="tide.jpg" alt="Waves" /></a>
<a href="https://youtu.be/VIDEO_ID"><img src="talk.jpg" alt="Talk" /></a>
```

Files play in a native `<video>`. YouTube (through youtube-nocookie.com) and
Vimeo load their own player, and only once that item is opened. For any other
page, add `data-type="embed"`. A slideshow waits for a video file to end.

---

## Opening from data

```js
Gallery.open(
  ["1.jpg", { src: "2.jpg", caption: "Dusk", srcset: "2-800.jpg 800w, 2.jpg 2000w" }],
  { index: 1, thumbnails: true }
);
```

No markup needed. It takes the lightbox options, returns the viewer, and
removes itself once closed.

---

## Filtering

```html
<div id="filters">
  <button data-gallery-filter="">All</button>
  <button data-gallery-filter="sea">Sea</button>
</div>
<div id="photos">
  <a href="1.jpg" data-category="sea dusk"><img src="1-thumb.jpg" alt="" /></a>
</div>
```

```js
const g = Gallery.create(photos, { filterControls: "#filters" });
g.filter((item) => item.type === "video"); // or decide in code
```

Hidden pictures leave the viewer too. The buttons get `aria-pressed`.

---

## Loading more

```js
Gallery.create(el, {
  loadMore: async ({ page }) => {
    const res = await fetch(`/photos?page=${page + 1}`);
    return res.json(); // [{ src, thumb, caption, width, height }, …]
  },
});
```

`page` counts from 1. Return items or elements; an empty result ends it. It
runs near the end of the page and of the viewer. After a failure it stops until
you call `g.loadMore()`. Endless scrolling can put a footer out of reach: use
`loadMoreOn: "manual"` with your own button there.

---

## Groups and shareable links

`group: "trip"` on several galleries joins them into one viewer, in page order.
`g.open()`, `g.goTo()` and `g.index` count within their own gallery; the `index`
in events counts across the group. The first gallery opened sets the viewer's
options.

`hash: true` puts the open picture in the URL as `#photo=3`. Following such a
link opens it, and the Back button closes the viewer. With several galleries on
a page, give each its own key: `hash: "beach"`.

---

## Theming

Set any of these on `:root` or `.gallery-lightbox`:

```css
:root {
  --gallery-backdrop: rgba(255, 255, 255, 0.96);
  --gallery-color: #111;
  --gallery-accent: #c2321f;            /* focus, active thumbnail, spinner */
  --gallery-font: 15px/1.5 Georgia, serif;
  --gallery-spacing: 12px;
  --gallery-button-size: 44px;
  --gallery-button-radius: 50%;
  --gallery-button-background: rgba(255, 255, 255, 0.8);
  --gallery-button-border: rgba(0, 0, 0, 0.2);
  --gallery-caption-background: none;
  --gallery-thumbs-background: rgba(0, 0, 0, 0.05);
  --gallery-thumb-width: 56px;
  --gallery-thumb-height: 42px;
  --gallery-z-index: 1000;
}
```

For anything else, every part has a class: `.gallery-toolbar`, `.gallery-button`,
`.gallery-close`, `.gallery-prev`, `.gallery-caption`, `.gallery-counter`,
`.gallery-thumb`. Start your selector with `body .gallery-lightbox` so it wins.

---

## Translation

```js
Gallery.create(el, {
  labels: {
    dialog: "Galerie", close: "Fermer", prev: "Précédente", next: "Suivante",
    zoomIn: "Agrandir", zoomOut: "Réduire", play: "Lancer le diaporama",
    pause: "Arrêter le diaporama", fullscreen: "Plein écran",
    exitFullscreen: "Quitter le plein écran", download: "Télécharger",
    share: "Partager", copied: "Lien copié", thumbnails: "Choisir une image",
    thumbnail: "Image {index}", counter: "{index} / {total}",
    position: "Image {index} sur {total}", error: "Chargement impossible",
  },
});
```

Anything left out stays in English. `thumbnail`, `counter` and `position` may
also be functions of `{ index, total }`.

---

## Declarative setup

The standalone `vanilla/` and `jquery/` builds call `autoInit(document)` on
`DOMContentLoaded`:

```html
<div data-gallery data-gallery-columns="4" data-gallery-aspect-ratio="1">
  <a href="1-full.jpg"><img src="1-thumb.jpg" alt="First" /></a>
</div>
```

Attribute names are option names in kebab-case, values are coerced, and a
valueless attribute reads as `true`. `data-gallery` may hold a JSON object,
and any `data-gallery-*` value starting with `{` or `[` is parsed as JSON too.

The npm package does not auto-run on import — call `Gallery.autoInit()`.

---

## jQuery

```js
import "@modracx/gallery-js/jquery";

$(".photos").Gallery("create", { columns: 3, aspectRatio: 1 });
$(".photos").Gallery("open", 2);
$(".photos").Gallery("close");
$(".photos").Gallery("destroy");

$(".photos").Gallery("get");     // controller from the first element
$(".photos").Gallery("length");  // number
$(".photos").Gallery("isOpen");  // boolean
```

With a bundled jQuery that is not on `window`:

```js
import registerGalleryPlugin from "@modracx/gallery-js/jquery";
registerGalleryPlugin($);
```

---

## Granular API

```js
import { createGallery, createLightbox, applyGrid } from "@modracx/gallery-js";
```

`applyGrid(container, items, options)` lays thumbnails out and returns a
cleanup. `createLightbox(items, options)` is the viewer on its own — hand it
any array of URLs or `{ src, thumb, caption, alt }` and it works without a
gallery container at all. Unlike `open()`, it stays until you `destroy()` it.

---

## Accessibility

- **The viewer is a real modal.** `role="dialog"`, `aria-modal="true"`, focus
  moved to the close button on open, Tab cycled inside it, and focus handed
  back on close — to the thumbnail you **landed on**, not the one you started
  from, so arrowing through images does not lose your place.
- **Page scroll is locked** while it is open, with the scrollbar's width
  compensated so the layout behind does not jump.
- **A polite live region** announces "Image 3 of 12" plus the caption, since
  swapping an `<img>` source is otherwise silent.
- **Non-link triggers** get `tabindex="0"` and `role="button"`, and respond to
  Enter and Space. Links are left alone — they already work.
- **Every control is a real `<button>`** with an accessible name.
- **Reduced motion** removes the fades, zoom and layout transitions, and keeps
  `autoplay` from starting; everything still functions.

---

## Browser support

Chrome / Edge 88+, Firefox 78+, Safari 14+.

| Feature | If missing |
| --- | --- |
| `MutationObserver` | Auto re-scan is skipped; call `update()` yourself. |
| `ResizeObserver` | Row masonry re-measures on window resize and image load. |
| `IntersectionObserver` | Call `loadMore()` yourself. |
| `matchMedia` | Reduced motion is treated as "not requested". |
| Pointer events | Swipe, pan and pinch are unavailable; buttons and keys still work. |

---

## License

MIT © [Kenneth D'silva (Modracx)](https://modracx.com/)
