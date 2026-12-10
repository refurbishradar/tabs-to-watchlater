// Shared helpers: pull YouTube video IDs out of URLs and Sidebery exports.
(function (root) {
  const ID = /^[A-Za-z0-9_-]{11}$/;

  function videoId(url) {
    let u;
    try { u = new URL(url); } catch { return null; }
    const h = u.hostname.replace(/^(www\.|m\.|music\.)/, "");
    let id = null;
    if (h === "youtu.be") id = u.pathname.slice(1).split("/")[0];
    else if (h === "youtube.com") {
      if (u.pathname === "/watch") id = u.searchParams.get("v");
      else {
        const m = u.pathname.match(/^\/(shorts|live|embed)\/([^/?]+)/);
        if (m) id = m[2];
      }
    }
    return id && ID.test(id) ? id : null;
  }

  // Sidebery snapshots nest tabs in arrays (windows > panels > tabs); walk it all.
  function* walkTabs(x) {
    if (Array.isArray(x)) for (const i of x) yield* walkTabs(i);
    else if (x && typeof x === "object" && typeof x.url === "string") yield x;
    else if (x && typeof x === "object") for (const k in x) yield* walkTabs(x[k]);
  }

  // All video IDs in a Sidebery export, repeats included.
  function rawIds(json) {
    const data = typeof json === "string" ? JSON.parse(json) : json;
    const src = data.tabs !== undefined ? data.tabs : data;
    return [...walkTabs(src)].map((t) => videoId(t.url)).filter(Boolean);
  }

  function idsFromSidebery(json) {
    return dedupe(rawIds(json));
  }

  function dedupe(ids) {
    return [...new Set(ids.filter(Boolean))];
  }

  root.WL = { videoId, rawIds, idsFromSidebery, dedupe };
})(typeof self !== "undefined" ? self : globalThis);
