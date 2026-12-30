/*!
 * gallery-js — type definitions
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */

export type Layout = "grid" | "masonry" | "justified" | "none";

export type MediaType = "image" | "video" | "embed";

/** An item given as data rather than read from the page. */
export interface ItemData {
  src: string;
  /** Guessed from `src` when left out. */
  type?: MediaType;
  thumb?: string | null;
  caption?: string;
  alt?: string;
  srcset?: string;
  sizes?: string;
  /** Still shown before a video plays. */
  poster?: string;
  /** File for the download button, when it is not `src`. */
  download?: string;
  /** For filtering. Separate several with spaces, or pass an array. */
  category?: string | string[];
  /** Thumbnail size, so the layout is right before it loads. */
  width?: number;
  height?: number;
  /** Subtitles for a video file. */
  tracks?: Array<{
    src: string;
    kind?: string;
    srclang?: string;
    label?: string;
    default?: boolean;
  }>;
  [extra: string]: unknown;
}

/** What add() and loadMore() accept. */
export type ItemContent =
  | string
  | ItemData
  | Element
  | DocumentFragment
  | ArrayLike<string | ItemData | Element>
  | null
  | undefined
  | false;

export interface GalleryItem {
  /** The element that opens this image. */
  trigger: HTMLElement;
  /** The thumbnail `<img>`, if there is one. */
  thumbEl: HTMLImageElement | null;
  /** Full-size source. */
  src: string;
  /** Thumbnail source. */
  thumb: string | null;
  caption: string;
  alt: string;
  type: MediaType;
  srcset: string;
  sizes: string;
  poster: string;
  download: string;
  categories: string[];
  /** The container's child holding the trigger. */
  cell: HTMLElement;
  /** Filtered out. Always false in a controller's `items`. */
  hidden: boolean;
}

/** An item inside the viewer: from the page, or from data. */
export type LightboxItem = Partial<Omit<GalleryItem, "trigger" | "src" | "type">> & {
  trigger: HTMLElement | null;
  src: string;
  type: MediaType;
  [extra: string]: unknown;
};

export interface ToolbarButton {
  /** Adds the class `gallery-{name}`. */
  name?: string;
  /** Accessible name; also the text when there is no icon. */
  label: string;
  /** Text, or an element such as an SVG. */
  icon?: string | Node;
  onClick(context: {
    event: MouseEvent;
    index: number;
    item: LightboxItem;
    lightbox: LightboxController;
  }): void;
  /** Return false to hide the button for an item. */
  visible?(item: LightboxItem): boolean;
}

type LabelTemplate = string | ((values: { index: number; total: number }) => string);

export interface Labels {
  dialog: string;
  close: string;
  prev: string;
  next: string;
  zoomIn: string;
  zoomOut: string;
  play: string;
  pause: string;
  fullscreen: string;
  exitFullscreen: string;
  download: string;
  share: string;
  copied: string;
  /** Name of the thumbnail strip. */
  thumbnails: string;
  /** These three may use {index} and {total}, or be functions. */
  thumbnail: LabelTemplate;
  counter: LabelTemplate;
  position: LabelTemplate;
  error: string;
}

export interface GalleryOptions {
  /** Which descendants are gallery items. Default "a, [data-gallery-item]". */
  itemSelector?: string;
  /** Open the lightbox when an item is activated. Default true. */
  lightbox?: boolean;
  /** Re-scan when the container's children change. Default true. */
  observeMutations?: boolean;
  /** Galleries with the same group name share one viewer. */
  group?: string | null;
  /** Put the open picture in the URL: `true` for #photo=3, or your own key. */
  hash?: boolean | string;
  /** Show only this `data-category`. Default null, for all. */
  filter?: string | ((item: GalleryItem) => boolean) | null;
  /** Element or selector holding [data-gallery-filter] buttons. */
  filterControls?: Element | string | null;
  /** Return the next items to append; an empty result ends it. */
  loadMore?:
    | ((context: {
        page: number;
        gallery: GalleryController;
      }) => ItemContent | Promise<ItemContent>)
    | null;
  /** Default "scroll". */
  loadMoreOn?: "scroll" | "manual";
}

export interface GridOptions {
  /** Default "grid". */
  layout?: Layout;
  /** Column count, or "auto" to fit as many as `minColumnWidth` allows. */
  columns?: number | "auto";
  /** Narrowest a column may get, in px. Default 200. */
  minColumnWidth?: number;
  /** Px between thumbnails. Default 12. */
  gap?: number;
  /** Crop thumbnails to this width/height ratio. `null` keeps them natural. */
  aspectRatio?: number | null;
  /** Thumbnail corner radius, in px. Default 6. */
  radius?: number;
  /** Masonry reading order. Default "column". */
  masonryOrder?: "column" | "row";
  /** Row height a justified layout aims for, in px. Default 220. */
  rowHeight?: number;
}

export interface LightboxOptions {
  /** Wrap past the ends. Default true. */
  loop?: boolean;
  /** Show the "3 / 12" counter. Default true. */
  counter?: boolean;
  /** Show the caption strip. Default true. */
  captions?: boolean;
  /** Show the prev/next arrows. Default true. */
  arrows?: boolean;
  /** Show the thumbnail strip. Default false. */
  thumbnails?: boolean;
  /** Close on backdrop click. Default true. */
  closeOnBackdrop?: boolean;
  /** Fade duration in ms. Default 200. */
  speed?: number;
  /** Backdrop colour. Default null: use the --gallery-backdrop variable. */
  backdrop?: string | null;
  /** Allow zooming. Default true. */
  zoom?: boolean;
  /** Show the zoom buttons. Default true. */
  zoomButtons?: boolean;
  /** Click and double-click zoom level. Default 2.5. */
  zoomScale?: number;
  /** Ceiling for wheel and pinch zoom. Default 6. */
  maxZoom?: number;
  /** Images either side to fetch ahead. Default 1. */
  preload?: number;
  /** "zoom" grows the image out of its thumbnail. Default "fade". */
  transition?: "fade" | "zoom";
  /** Ms per picture, or true for 5000. Default false. */
  slideshow?: boolean | number;
  /** Start the slideshow on open. Default false. */
  autoplay?: boolean;
  /** Default false. */
  fullscreen?: boolean;
  /** Default false. */
  download?: boolean;
  /** Default false. */
  share?: boolean;
  /** Your own toolbar buttons. */
  buttons?: ToolbarButton[];
  /** Default "auto": follow the page. */
  direction?: "auto" | "ltr" | "rtl";
  /** Every piece of text the viewer uses. */
  labels?: Partial<Labels>;
}

export type Options = GalleryOptions & GridOptions & LightboxOptions;

/** Events of the viewer itself. */
export type LightboxEvent = "open" | "close" | "closed" | "change" | "error" | "slideshow";
export type GalleryEvent = LightboxEvent | "update" | "load" | "loaderror";

export interface LightboxController {
  readonly root: HTMLElement;
  readonly index: number;
  readonly isOpen: boolean;
  readonly items: LightboxItem[];
  readonly scale: number;
  readonly isPlaying: boolean;
  setItems(items: ArrayLike<string | ItemData | GalleryItem>): LightboxController;
  open(index?: number): LightboxController;
  close(): LightboxController;
  goTo(index: number): LightboxController;
  next(): LightboxController;
  prev(): LightboxController;
  zoomIn(): LightboxController;
  zoomOut(): LightboxController;
  /** Needs the `slideshow` option. */
  play(): LightboxController;
  pause(): LightboxController;
  toggleZoom(e?: { clientX?: number; clientY?: number }): LightboxController;
  on(event: LightboxEvent, fn: (payload: any) => void): () => void;
  destroy(): void;
}

export interface GalleryController {
  readonly container: HTMLElement;
  readonly settings: Required<Options>;
  readonly items: GalleryItem[];
  readonly length: number;
  /** Created lazily on first open; null until then. */
  readonly lightbox: LightboxController | null;
  readonly isOpen: boolean;
  readonly isPlaying: boolean;
  /** Among this gallery's own pictures; -1 before the viewer's first opening. */
  readonly index: number;

  open(index?: number): GalleryController;
  close(): GalleryController;
  next(): GalleryController;
  prev(): GalleryController;
  goTo(index: number): GalleryController;
  play(): GalleryController;
  pause(): GalleryController;
  zoomIn(): GalleryController;
  zoomOut(): GalleryController;
  /** Re-scan after adding or removing thumbnails. */
  update(): GalleryController;
  /** Append items. */
  add(content: ItemContent): GalleryController;
  /** Show one category, or what a function returns true for; nothing for all. */
  filter(next?: string | ((item: GalleryItem) => boolean) | null): GalleryController;
  /** Fetch the next page now. False when there was nothing to add. */
  loadMore(): Promise<boolean>;
  on(event: GalleryEvent, fn: (payload: any) => void): () => void;
  destroy(): void;
}

export declare const galleryDefaults: Required<GalleryOptions>;
export declare const gridDefaults: Required<GridOptions>;
export declare const lightboxDefaults: Required<LightboxOptions>;
export declare const defaults: Required<Options>;

export declare function create(
  container: HTMLElement,
  options?: Options
): GalleryController;
/** Open the viewer over data, with no thumbnails on the page. */
export declare function open(
  items: ArrayLike<string | ItemData>,
  options?: LightboxOptions & { index?: number; hash?: boolean | string }
): LightboxController;
export declare function clear(container: HTMLElement): void;

export declare function createGallery(
  container: HTMLElement,
  options?: GalleryOptions & GridOptions & LightboxOptions
): GalleryController;
export declare function clearGallery(container: HTMLElement): void;
export declare function getGallery(
  container: HTMLElement
): GalleryController | null;

export declare function createLightbox(
  items: ArrayLike<string | ItemData | GalleryItem>,
  options?: LightboxOptions
): LightboxController;
export declare function applyGrid(
  container: HTMLElement,
  items: Array<Pick<GalleryItem, "trigger" | "thumbEl"> & Partial<GalleryItem>>,
  options?: GridOptions
): () => void;

export declare function prefersReducedMotion(): boolean;
export declare const AUTO_SELECTOR: string;
export declare function readGalleryOptions(el: Element): Options;
export declare function autoInit(root?: ParentNode): GalleryController[];

declare const Gallery: {
  create: typeof create;
  open: typeof open;
  clear: typeof clear;
  get: typeof getGallery;
  autoInit: typeof autoInit;
  defaults: Required<Options>;
  createGallery: typeof createGallery;
  clearGallery: typeof clearGallery;
  createLightbox: typeof createLightbox;
  applyGrid: typeof applyGrid;
  prefersReducedMotion: typeof prefersReducedMotion;
  readGalleryOptions: typeof readGalleryOptions;
};

export default Gallery;
