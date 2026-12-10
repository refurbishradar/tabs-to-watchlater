let ids = [];
const $ = (s) => document.querySelector(s);

function show(newIds, label) {
  ids = WL.dedupe([...ids, ...newIds]);
  $("#list").textContent = ids.length ? ids.map((i) => "youtu.be/" + i).join("\n") : "No YouTube videos found.";
  $("#status").textContent = `${label}: ${newIds.length} found, ${ids.length} total queued.`;
  $("#go").disabled = !ids.length;
}

$("#live").onclick = async () => show(await browser.runtime.sendMessage({ type: "live-ids" }), "Open tabs");

$("#file").onclick = () => $("#picker").click();
$("#picker").onchange = async (e) => {
  let found = [];
  for (const f of e.target.files) {
    try {
      found = found.concat(WL.idsFromSidebery(await f.text()));
    } catch {
      $("#status").textContent = `Could not parse ${f.name}`;
      return;
    }
  }
  show(WL.dedupe(found), "Sidebery file");
};

$("#go").onclick = async () => {
  $("#go").disabled = true;
  $("#status").textContent = `Adding ${ids.length} videos…`;
  try {
    const res = await browser.runtime.sendMessage({ type: "add", ids, closeTabs: $("#close").checked });
    const ok = res.filter((r) => r.ok && !r.skipped).length;
    const skipped = res.filter((r) => r.skipped).length;
    const bad = res.filter((r) => !r.ok);
    $("#status").textContent = `Added ${ok}, skipped ${skipped} already added, ${res.filter((r) => !r.ok).length} failed.` + (bad.length ? ` Failed: ${bad[0].error}` : "");
    // keep only failures queued so a retry resumes
    ids = bad.map((r) => r.id);
    $("#list").textContent = ids.map((i) => "youtu.be/" + i).join("\n") || "Queue empty.";
    $("#go").disabled = !ids.length;
  } catch (e) {
    $("#status").textContent = "Error: " + e.message;
    $("#go").disabled = false;
  }
};
