// Collects video IDs (live tabs incl. discarded ones, or an imported Sidebery file)
// and hands them to a youtube.com content script to add to Watch Later.

async function idsFromLiveTabs() {
  // tabs.query returns unloaded/discarded tabs too, with their URLs intact.
  const tabs = await browser.tabs.query({});
  return {
    raw: tabs.map((t) => WL.videoId(t.url)).filter(Boolean),
    ids: WL.dedupe(tabs.map((t) => WL.videoId(t.url))),
    tabIds: tabs.filter((t) => WL.videoId(t.url)).map((t) => ({ id: t.id, vid: WL.videoId(t.url) })),
  };
}

async function ytTab() {
  const [existing] = await browser.tabs.query({ url: "https://www.youtube.com/*", discarded: false });
  if (existing) return { tab: existing, created: false };
  const tab = await browser.tabs.create({ url: "https://www.youtube.com/", active: false });
  await new Promise((resolve) => {
    const on = (id, info) => {
      if (id === tab.id && info.status === "complete") {
        browser.tabs.onUpdated.removeListener(on);
        resolve();
      }
    };
    browser.tabs.onUpdated.addListener(on);
  });
  await new Promise((r) => setTimeout(r, 1500)); // let content script attach
  return { tab, created: true };
}

// Persistent record of videos we've already added: { [videoId]: timestamp }.
async function getAdded() {
  return (await browser.storage.local.get("added")).added || {};
}

async function withYtTab(fn) {
  const { tab, created } = await ytTab();
  try {
    // Tabs opened before the add-on loaded have no content script; inject it.
    try {
      await browser.tabs.sendMessage(tab.id, { type: "ping" });
    } catch {
      await browser.tabs.executeScript(tab.id, { file: "content.js" });
    }
    return await fn(tab.id);
  } finally {
    if (created) browser.tabs.remove(tab.id);
  }
}

async function addAll(ids, { closeTabs, dupes = 0, source = "", checkList = true }) {
  const added = await getAdded();
  let skipped = ids.filter((id) => added[id]);
  let todo = ids.filter((id) => !added[id]);
  let results = [];
  let note = "";
  if (todo.length) {
    await withYtTab(async (tabId) => {
      if (checkList) {
        // Skip anything already in Watch Later, however it got there.
        const r = await browser.tabs.sendMessage(tabId, { type: "wl-list" });
        if (r.items) {
          const inWL = new Set(r.items.map((i) => i.id));
          const now = Date.now();
          for (const id of todo) if (inWL.has(id)) { added[id] = now; skipped.push(id); }
          todo = todo.filter((id) => !inWL.has(id));
        } else note = "list check failed: " + r.error;
      }
      if (todo.length) results = await browser.tabs.sendMessage(tabId, { type: "wl-add", ids: todo });
    });
    const now = Date.now();
    for (const r of results) if (r.ok) added[r.id] = now;
    await browser.storage.local.set({ added });
  }
  results = results.concat(skipped.map((id) => ({ id, ok: true, skipped: true })));
  const failed = results.filter((r) => !r.ok);
  const { runs = [] } = await browser.storage.local.get("runs");
  runs.push({
    t: Date.now(),
    source,
    queued: ids.length,
    added: results.filter((r) => r.ok && !r.skipped).length,
    alreadyAdded: skipped.length,
    dupesRemoved: dupes,
    failed: failed.length,
    firstError: failed.length ? failed[0].error || "" : note,
  });
  await browser.storage.local.set({ runs: runs.slice(-200) });
  if (closeTabs) {
    const okIds = new Set(results.filter((r) => r.ok).map((r) => r.id));
    const { tabIds } = await idsFromLiveTabs();
    const toClose = tabIds.filter((t) => okIds.has(t.vid)).map((t) => t.id);
    if (toClose.length) await browser.tabs.remove(toClose);
  }
  return results;
}

browser.runtime.onMessage.addListener((msg) => {
  if (msg.type === "live-ids") return idsFromLiveTabs().then((r) => r.raw);
  if (msg.type === "export-wl")
    return withYtTab((tabId) => browser.tabs.sendMessage(tabId, { type: "wl-list" })).catch((e) => ({
      error: "background: " + String((e && e.message) || e),
    }));
  if (msg.type === "history") return browser.storage.local.get(["added", "runs"]);
  if (msg.type === "clear-added") return browser.storage.local.remove(["added", "runs"]);
  if (msg.type === "add") return addAll(msg.ids, { closeTabs: !!msg.closeTabs, dupes: msg.dupes || 0, checkList: msg.checkList !== false, source: msg.source || "" }).catch((e) =>
    msg.ids.map((id) => ({ id, ok: false, error: "background: " + String((e && e.message) || e) }))
  );
});

// Toolbar click opens the UI in a tab (a popup closes when the file picker opens).
browser.browserAction.onClicked.addListener(async () => {
  const url = browser.runtime.getURL("popup.html");
  const [existing] = await browser.tabs.query({ url });
  if (existing) {
    await browser.tabs.update(existing.id, { active: true });
    await browser.windows.update(existing.windowId, { focused: true });
  } else {
    await browser.tabs.create({ url });
  }
});
