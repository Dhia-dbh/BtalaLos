// Keeps each tab's application flow, sends confirmed submissions to Btalalos
// and retries them while it is unreachable. config.json ({ appUrl, token }) is
// written next to this file by scripts/tracker/install.mjs.

const ARMED_MS = 10 * 60 * 1000;
const FLOW_MS = 60 * 60 * 1000;
const PAGES = 10;
const HISTORY = 10;

let config;
async function loadConfig() {
  config ??= await (await fetch(chrome.runtime.getURL("config.json"))).json();
  return config;
}

const tabKey = (tabId) => `tab:${tabId}`;
async function tabState(tabId) {
  return (await chrome.storage.session.get(tabKey(tabId)))[tabKey(tabId)] ?? fresh();
}
const saveTab = (tabId, state) => chrome.storage.session.set({ [tabKey(tabId)]: state });

async function addHistory(entry) {
  const { history = [] } = await chrome.storage.local.get("history");
  await chrome.storage.local.set({ history: [entry, ...history].slice(0, HISTORY) });
}

const fresh = () => ({ pages: [], context: null, armedAt: 0 });

function remember(state, url, context) {
  if (!/^https?:/.test(url)) return;
  const now = Date.now();
  state.pages = state.pages.filter((page) => page.url !== url && now - page.at < FLOW_MS).concat({ url, isJob: Boolean(context?.isJob), at: now }).slice(-PAGES);
  if (!state.pages.some((page) => page.isJob && page.url !== url)) state.context = null;
  if (context?.isJob || (!state.context?.isJob && context?.company)) state.context = context;
}

/** The report for a tab: its pages from the last job page (or the form) on, the posting first. */
function report(state, pageUrl, evidence, manual) {
  const job = state.pages.findLastIndex((page) => page.isJob);
  const form = state.pages.findIndex((page) => page.url === state.submit?.url);
  const start = job >= 0 ? job : form >= 0 ? form : state.pages.length;
  const urls = state.pages.slice(start).map((page) => page.url).filter((url) => url !== pageUrl);
  const context = state.context ?? state.submit?.context ?? {};
  return { urls: urls.length ? urls : [pageUrl], pageUrl, title: context.title ?? "", company: context.company ?? "", role: context.role ?? "", evidence, manual };
}

async function enqueue(item) {
  const { queue = [] } = await chrome.storage.local.get("queue");
  await chrome.storage.local.set({ queue: [...queue, item] });
  await flush();
}

let flushing;
function flush() {
  flushing ??= (async () => {
    try {
      const { appUrl, token } = await loadConfig();
      let { queue = [] } = await chrome.storage.local.get("queue");
      while (queue.length) {
        const [item] = queue;
        let response;
        try {
          response = await fetch(`${appUrl}/api/tracker/submissions`, {
            method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(item.report),
          });
        } catch {
          return; // Btalalos is not reachable: the alarm retries.
        }
        if (response.status >= 500) return;
        const body = await response.json().catch(() => ({}));
        const at = new Date().toISOString();
        const { company, role, title, pageUrl } = item.report;
        if (response.ok) {
          await addHistory({ at, company, role, title, pageUrl, status: body.created ? "created" : body.changed ? "updated" : "known", link: `${appUrl}/applications/${body.applicationId}` });
          if (item.tabId !== undefined) chrome.action.setBadgeText({ tabId: item.tabId, text: "✓" }).catch(() => undefined);
        } else {
          await addHistory({ at, company, role, title, pageUrl, status: "rejected", error: body.error ?? `HTTP ${response.status}` });
        }
        queue = queue.slice(1);
        await chrome.storage.local.set({ queue });
      }
    } finally {
      flushing = undefined;
    }
  })();
  return flushing;
}

async function handle(message, sender) {
  const { appUrl } = await loadConfig();
  if (message.type === "history") {
    const { history = [], queue = [] } = await chrome.storage.local.get(["history", "queue"]);
    return { history, pending: queue.length, appUrl };
  }
  if (message.type === "manual") {
    const state = await tabState(message.tabId);
    remember(state, message.url, null);
    const item = report(state, message.url, "", true);
    // The next application in this tab starts its own flow.
    await saveTab(message.tabId, fresh());
    if (!item.title) item.title = message.title ?? "";
    await enqueue({ tabId: message.tabId, report: item });
    return { ok: true };
  }

  const tabId = sender.tab?.id;
  if (tabId === undefined || message.url?.startsWith(appUrl)) return {};
  const state = await tabState(tabId);
  if (message.type === "page") {
    remember(state, message.url, message.context);
    await saveTab(tabId, state);
    return { armed: Date.now() - state.armedAt < ARMED_MS };
  }
  if (message.type === "submit") {
    remember(state, message.url, message.context);
    await saveTab(tabId, { ...state, armedAt: Date.now(), submit: { url: message.url, context: message.context } });
    return {};
  }
  if (message.type === "confirmed" && Date.now() - state.armedAt < ARMED_MS) {
    await saveTab(tabId, fresh());
    await enqueue({ tabId, report: report(state, message.url, message.evidence, false) });
  }
  return {};
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  handle(message, sender).then(reply, (error) => reply({ error: String(error?.message ?? error) }));
  return true;
});
chrome.tabs.onRemoved.addListener((tabId) => { void chrome.storage.session.remove(tabKey(tabId)); });
chrome.alarms.create("flush", { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(() => { void flush(); });
