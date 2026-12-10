let ids = [];
let dupes = 0; // duplicates dropped while building the current queue
let source = "";
const $ = (s) => document.querySelector(s);

function show(newIds, label) {
  const before = ids.length;
  ids = WL.dedupe([...ids, ...newIds]);
  dupes += newIds.length - (ids.length - before);
  source = label;
  $("#list").textContent = ids.length ? ids.map((i) => "youtu.be/" + i).join("\n") : "No YouTube videos found.";
  $("#status").textContent = `${label}: ${newIds.length} found, ${ids.length} queued, ${dupes} duplicates dropped.`;
  $("#go").disabled = !ids.length;
}

$("#live").onclick = async () => show(await browser.runtime.sendMessage({ type: "live-ids" }), "Open tabs");

$("#file").onclick = () => $("#picker").click();
$("#picker").onchange = async (e) => {
  let found = [];
  for (const f of e.target.files) {
    try {
      found = found.concat(WL.rawIds(await f.text()));
    } catch {
      $("#status").textContent = `Could not parse ${f.name}`;
      return;
    }
  }
  show(found, "Sidebery file");
};

$("#go").onclick = async () => {
  $("#go").disabled = true;
  $("#status").textContent = `Adding ${ids.length} videos…`;
  try {
    const res = await browser.runtime.sendMessage({ type: "add", ids, dupes, source, checkList: $("#chk").checked, closeTabs: $("#close").checked });
    const ok = res.filter((r) => r.ok && !r.skipped).length;
    const skipped = res.filter((r) => r.skipped).length;
    const bad = res.filter((r) => !r.ok);
    $("#status").textContent = `Added ${ok}, skipped ${skipped} already added, ${res.filter((r) => !r.ok).length} failed.` + (bad.length ? ` Failed: ${bad[0].error}` : "");
    // keep only failures queued so a retry resumes
    ids = bad.map((r) => r.id);
    $("#list").textContent = ids.map((i) => "youtu.be/" + i).join("\n") || "Queue empty.";
    $("#go").disabled = !ids.length;
    dupes = 0;
    $("#bar").hidden = true;
    renderHistory();
  } catch (e) {
    $("#status").textContent = "Error: " + e.message;
    $("#go").disabled = false;
  }
};

async function renderHistory() {
  const { added = {}, runs = [] } = await browser.runtime.sendMessage({ type: "history" });
  const sum = (k) => runs.reduce((n, r) => n + (r[k] || 0), 0);
  $("#stats").textContent =
    `All time: ${Object.keys(added).length} videos added over ${runs.length} runs. ` +
    `${sum("alreadyAdded")} skipped as already added, ${sum("dupesRemoved")} duplicates dropped, ${sum("failed")} failures.`;
  $("#runs").textContent = runs
    .slice(-20)
    .reverse()
    .map((r) => `${new Date(r.t).toLocaleString()}  +${r.added}  skip ${r.alreadyAdded}  dup ${r.dupesRemoved}  fail ${r.failed}  [${r.source}]${r.firstError ? " " + r.firstError : ""}`)
    .join("\n");
}

$("#export").onclick = async () => {
  const data = await browser.runtime.sendMessage({ type: "history" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  a.download = "watchlater-history.json";
  a.click();
};

$("#reset").onclick = async () => {
  if (!confirm("Forget all added videos and run history? Already-added videos would be sent again.")) return;
  await browser.runtime.sendMessage({ type: "clear-added" });
  renderHistory();
};

renderHistory();

$("#exportwl").onclick = async () => {
  $("#status").textContent = "Reading your Watch Later list…";
  try {
    const r = await browser.runtime.sendMessage({ type: "export-wl" });
    if (r.error) throw new Error(r.error);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(r.items, null, 2)], { type: "application/json" }));
    a.download = "watchlater.json";
    a.click();
    $("#status").textContent = `Exported ${r.items.length} videos from Watch Later.`;
  } catch (e) {
    $("#status").textContent = "Export failed: " + e.message;
  }
};

browser.runtime.onMessage.addListener((m) => {
  if (m.type !== "progress") return;
  $("#bar").hidden = false;
  $("#bar").max = m.total;
  $("#bar").value = m.done;
  $("#status").textContent = `Adding ${m.done + 1}/${m.total}: youtu.be/${m.id}`;
});
