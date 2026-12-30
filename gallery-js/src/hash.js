/*!
 * gallery-js/hash — one shareable URL per picture
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */

/**
 * Keep `#key=3` in step with a lightbox. Opening adds a history entry, so the
 * Back button closes the viewer rather than leaving the page.
 * Returns a function that stops syncing.
 */
export function bindHash(lightbox, key) {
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
