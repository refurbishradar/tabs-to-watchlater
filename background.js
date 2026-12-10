// Collects video IDs (live tabs incl. discarded ones, or an imported Sidebery file)
// and hands them to a youtube.com content script to add to Watch Later.

async function idsFromLiveTabs() {
  // tabs.query returns unloaded/discarded tabs too, with their URLs intact.
  const tabs = await browser.tabs.query({});
  return {
    ids: WL.dedupe(tabs.map((t) => WL.videoId(t.url))),
    tabIds: tabs.filter((t) => WL.videoId(t.url)).map((t) => ({ id: t.id, vid: WL.videoId(t.url) })),
  };
}

async function ytTab() {
  const [existing] = await browser.tabs.query({ url: "https://www.youtube.com/*" });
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

async function addAll(ids, { closeTabs }) {
  const added = await getAdded();
  const todo = ids.filter((id) => !added[id]);
  const skipped = ids.filter((id) => added[id]);
  let results = [];
  if (todo.length) {
    const { tab, created } = await ytTab();
    try {
      results = await browser.tabs.sendMessage(tab.id, { type: "wl-add", ids: todo });
    } finally {
      if (created) browser.tabs.remove(tab.id);
    }
    const now = Date.now();
    for (const r of results) if (r.ok) added[r.id] = now;
    await browser.storage.local.set({ added });
  }
  results = results.concat(skipped.map((id) => ({ id, ok: true, skipped: true })));
  if (closeTabs) {
    const okIds = new Set(results.filter((r) => r.ok).map((r) => r.id));
    const { tabIds } = await idsFromLiveTabs();
    const toClose = tabIds.filter((t) => okIds.has(t.vid)).map((t) => t.id);
    if (toClose.length) await browser.tabs.remove(toClose);
  }
  return results;
}

browser.runtime.onMessage.addListener((msg) => {
  if (msg.type === "live-ids") return idsFromLiveTabs().then((r) => r.ids);
  if (msg.type === "clear-added") return browser.storage.local.remove("added");
  if (msg.type === "add") return addAll(msg.ids, { closeTabs: !!msg.closeTabs });
});
