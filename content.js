// Runs on youtube.com using the user's logged-in session.
// Uses YouTube's unofficial InnerTube edit_playlist endpoint (may change without notice).
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sha1(s) {
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function cookie(name) {
  const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
  return m ? m[1] : null;
}

let cfgCache = null;
async function getCfg() {
  if (cfgCache) return cfgCache;
  const html = await (await fetch("https://www.youtube.com/", { credentials: "include" })).text();
  const key = (html.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1];
  const ver = (html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/) || [])[1];
  const loggedIn = /"LOGGED_IN":true/.test(html);
  if (!key || !ver) throw new Error("Could not read YouTube config");
  if (!loggedIn) throw new Error("Not logged in to YouTube");
  cfgCache = { key, ver };
  return cfgCache;
}

async function authHeader() {
  const sid = cookie("SAPISID") || cookie("__Secure-3PAPISID");
  if (!sid) throw new Error("No SAPISID cookie (are you logged in?)");
  const ts = Math.floor(Date.now() / 1000);
  const origin = "https://www.youtube.com";
  return `SAPISIDHASH ${ts}_${await sha1(`${ts} ${sid} ${origin}`)}`;
}

async function addToWatchLater(videoId) {
  const { key, ver } = await getCfg();
  const res = await fetch(`https://www.youtube.com/youtubei/v1/browse/edit_playlist?key=${key}&prettyPrint=false`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      Authorization: await authHeader(),
      "X-Origin": "https://www.youtube.com",
    },
    body: JSON.stringify({
      context: { client: { clientName: "WEB", clientVersion: ver, hl: "en" } },
      playlistId: "WL",
      actions: [{ action: "ACTION_ADD_VIDEO", addedVideoId: videoId }],
    }),
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const j = await res.json();
  if (j.status && j.status !== "STATUS_SUCCEEDED") throw new Error(j.status);
}

async function innertube(path, body) {
  const { key, ver } = await getCfg();
  const res = await fetch(`https://www.youtube.com/youtubei/v1/${path}?key=${key}&prettyPrint=false`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      Authorization: await authHeader(),
      "X-Origin": "https://www.youtube.com",
    },
    body: JSON.stringify({ context: { client: { clientName: "WEB", clientVersion: ver, hl: "en" } }, ...body }),
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

function* walkAll(x) {
  if (Array.isArray(x)) for (const i of x) yield* walkAll(i);
  else if (x && typeof x === "object") {
    yield x;
    for (const k in x) yield* walkAll(x[k]);
  }
}

// Reads the whole Watch Later playlist (read-only), following continuation pages.
async function listWatchLater() {
  const items = new Map();
  let body = { browseId: "VLWL" };
  const seenTokens = new Set();
  for (let page = 0; page < 500; page++) {
    const j = await innertube("browse", body);
    let token = null;
    for (const o of walkAll(j)) {
      const r = o.playlistVideoRenderer;
      if (r && r.videoId) {
        items.set(r.videoId, {
          id: r.videoId,
          title: (r.title && ((r.title.runs && r.title.runs[0] && r.title.runs[0].text) || r.title.simpleText)) || "",
          channel: (r.shortBylineText && r.shortBylineText.runs && r.shortBylineText.runs[0].text) || "",
          duration: (r.lengthText && r.lengthText.simpleText) || "",
        });
      }
      const l = o.lockupViewModel; // newer layout
      if (l && l.contentId && /VIDEO/.test(l.contentType || "")) {
        let channel = "";
        try {
          channel = l.metadata.lockupMetadataViewModel.metadata.contentMetadataViewModel.metadataRows[0].metadataParts[0].text.content;
        } catch {}
        items.set(l.contentId, {
          id: l.contentId,
          title: (l.metadata && l.metadata.lockupMetadataViewModel && l.metadata.lockupMetadataViewModel.title.content) || "",
          channel,
          duration: "",
        });
      }
      const c = o.continuationItemRenderer;
      if (c && !token) {
        const t = c.continuationEndpoint && c.continuationEndpoint.continuationCommand && c.continuationEndpoint.continuationCommand.token;
        if (t) token = t;
      }
    }
    if (!token || seenTokens.has(token)) break;
    seenTokens.add(token);
    body = { continuation: token };
    await sleep(300);
  }
  return [...items.values()].map((v) => ({ ...v, url: "https://www.youtube.com/watch?v=" + v.id }));
}

browser.runtime.onMessage.addListener((msg) => {
  if (msg.type === "wl-list") return listWatchLater().then((items) => ({ items }), (e) => ({ error: String(e.message || e) }));
  if (msg.type !== "wl-add") return;
  return (async () => {
    const results = [];
    for (const id of msg.ids) {
      browser.runtime.sendMessage({ type: "progress", done: results.length, total: msg.ids.length, id }).catch(() => {});
      try {
        await addToWatchLater(id);
        results.push({ id, ok: true });
      } catch (e) {
        results.push({ id, ok: false, error: String(e.message || e) });
        if (/Not logged in|SAPISID/.test(String(e.message))) break; // no point continuing
      }
      await sleep(400 + Math.random() * 400); // be gentle
    }
    return results;
  })();
});
