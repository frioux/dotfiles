// ==UserScript==
// @name         Photos to Substack
// @description  Drag a picture from photos.frew.co into the Substack editor as if it were a file.
// @version      1
// @match        https://*.substack.com/*
// @grant        GM_xmlhttpRequest
// @connect      photos.frew.co
// @run-at       document-start
// ==/UserScript==

// A picture dragged out of a browser tab is not a file: the drop carries only its URL, and Substack answers "Please
// only drag files!". This catches such a drop before Substack sees it, fetches the picture (with the photos session
// cookie, which only the userscript manager can send from here) and drops a real file on the same spot.

(() => {
  "use strict";

  const SOURCE = /^https:\/\/photos\.frew\.co\/thumb\/\S+$/;
  const MAX_BYTES = 30 * 1024 * 1024;
  const DEADLINE_MS = 30_000;
  const EXTENSIONS = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

  let ours = false; // true while our own drop is being dispatched, so that we let it through

  const pictureUrl = (dt) => {
    if (!dt || dt.files.length > 0) return null;
    const lines = `${dt.getData("text/uri-list")}\n${dt.getData("text/plain")}`.split(/\s+/);
    return lines.find((line) => SOURCE.test(line)) ?? null;
  };

  const toast = (text) => {
    const el = document.createElement("div");
    el.textContent = text;
    el.style.cssText =
      "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;padding:8px 14px;" +
      "border-radius:8px;background:#222;color:#fff;font:14px system-ui,sans-serif;box-shadow:0 2px 8px #0006";
    document.documentElement.append(el);
    return el;
  };

  const fetchPicture = (url) =>
    new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "GET",
        url,
        responseType: "blob",
        timeout: DEADLINE_MS,
        onprogress: (e) => {
          if (e.loaded > MAX_BYTES) reject(new Error("the picture is too large"));
        },
        onload: (res) => {
          const blob = res.response;
          if (res.status === 401 || res.status === 403) reject(new Error("sign in to photos.frew.co first"));
          else if (res.status !== 200) reject(new Error(`photos.frew.co answered ${res.status}`));
          else if (!blob || !blob.type.startsWith("image/")) reject(new Error("that is not a picture"));
          else if (blob.size > MAX_BYTES) reject(new Error("the picture is too large"));
          else resolve(blob);
        },
        onerror: () => reject(new Error("photos.frew.co could not be reached")),
        ontimeout: () => reject(new Error("photos.frew.co took too long")),
      });
    });

  window.addEventListener(
    "drop",
    async (event) => {
      if (ours) return;
      const url = pictureUrl(event.dataTransfer);
      if (!url) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const { target, clientX, clientY, screenX, screenY } = event;

      const note = toast("Fetching the picture…");
      try {
        const blob = await fetchPicture(url);
        const name = `photo-${Date.now()}.${EXTENSIONS[blob.type] ?? "jpg"}`;
        const data = new DataTransfer();
        data.items.add(new File([blob], name, { type: blob.type }));
        data.dropEffect = "copy";
        const spot = target.isConnected ? target : document.elementFromPoint(clientX, clientY) ?? document.body;
        ours = true;
        try {
          spot.dispatchEvent(
            new DragEvent("drop", { bubbles: true, cancelable: true, composed: true, dataTransfer: data, clientX, clientY, screenX, screenY }),
          );
        } finally {
          ours = false;
        }
        note.remove();
      } catch (err) {
        note.textContent = `Could not add the picture: ${err.message}`;
        setTimeout(() => note.remove(), 5000);
      }
    },
    true,
  );
})();
