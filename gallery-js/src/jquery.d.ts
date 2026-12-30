/*!
 * gallery-js/jquery — type definitions
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */
import type { GalleryController, GalleryItem, ItemContent, Options } from "./index.js";

declare global {
  interface JQuery {
    Gallery(method: "create", options?: Options): JQuery;
    Gallery(method: "clear" | "destroy" | "close" | "next" | "prev" | "update"): JQuery;
    Gallery(method: "play" | "pause" | "zoomIn" | "zoomOut" | "loadMore"): JQuery;
    Gallery(method: "filter", filter?: string | ((item: GalleryItem) => boolean) | null): JQuery;
    Gallery(method: "add", content: ItemContent): JQuery;
    Gallery(method: "open" | "goTo", index?: number): JQuery;
    Gallery(method: "get"): GalleryController | null;
    Gallery(method: "index" | "length"): number;
    Gallery(method: "isOpen" | "isPlaying"): boolean;
  }
}

export declare function registerGalleryPlugin<T>($: T): T;
export default registerGalleryPlugin;
