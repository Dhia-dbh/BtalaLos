const LABELS = { created: "New application, marked Sent", updated: "Marked Sent", known: "Already recorded", rejected: "Not recorded" };

async function render() {
  const { history, pending, appUrl, error } = await chrome.runtime.sendMessage({ type: "history" });
  const status = document.getElementById("status");
  if (error) { status.textContent = `Not configured: ${error}`; return; }
  status.textContent = pending ? `${pending} waiting for Btalalos at ${appUrl}.` : `Connected to ${appUrl}.`;
  const list = document.getElementById("history");
  list.replaceChildren(...history.map((entry) => {
    const item = document.createElement("li");
    const name = document.createElement(entry.link ? "a" : "strong");
    name.textContent = [entry.role, entry.company].filter(Boolean).join(" · ") || entry.title || entry.pageUrl;
    if (entry.link) { name.href = entry.link; name.target = "_blank"; }
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.textContent = `${LABELS[entry.status] ?? entry.status}${entry.error ? `: ${entry.error}` : ""} · ${new Date(entry.at).toLocaleString()}`;
    item.append(name, meta);
    return item;
  }));
}

document.getElementById("record").addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) return;
  await chrome.runtime.sendMessage({ type: "manual", tabId: tab.id, url: tab.url, title: tab.title });
  await render();
});

void render();
