// Highlight Saver - background service worker

importScripts("llm.js"); // defines self.HSLLM

const MENU_SELECTION = "save-highlight";
const MENU_YT_MOMENT = "save-youtube-moment";
const YT_PATTERNS = ["*://*.youtube.com/*", "*://youtube.com/*"];

chrome.runtime.onInstalled.addListener(() => {
  // Keys now come only from .env: drop any keys an older version stored.
  chrome.storage.local.get("llmSettings", ({ llmSettings }) => {
    if (llmSettings && ("geminiKey" in llmSettings || "groqKey" in llmSettings)) {
      chrome.storage.local.set({ llmSettings: { autoEnrich: llmSettings.autoEnrich !== false } });
    }
  });

  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_SELECTION,
      title: "Save highlight to Highlight Saver",
      contexts: ["selection"]
    });
    // Shown on YouTube when nothing is selected (right-click the page,
    // or right-click the video twice to get Chrome's menu instead of YouTube's).
    chrome.contextMenus.create({
      id: MENU_YT_MOMENT,
      title: "Save this YouTube moment",
      contexts: ["page", "video", "link", "image", "frame"],
      documentUrlPatterns: YT_PATTERNS
    });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === MENU_SELECTION && info.selectionText) {
    await handleSave(tab, info.selectionText);
  } else if (info.menuItemId === MENU_YT_MOMENT) {
    await handleSave(tab, "");
  }
});

// Keyboard shortcut (Alt+Shift+S)
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "save-selection") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) await handleSave(tab, null);
});

// ---------- helpers ----------

function isYouTube(url) {
  try { return /(^|\.)youtube\.com$/.test(new URL(url).hostname); } catch { return false; }
}

// Runs inside the page: collects selection and, on YouTube, video state.
function readPageState() {
  const sel = window.getSelection().toString();
  const video = document.querySelector("video.html5-main-video") || document.querySelector("video");
  const caption = [...document.querySelectorAll(".ytp-caption-segment")]
    .map(e => e.textContent).join(" ").replace(/\s+/g, " ").trim();
  const ytTitle =
    document.querySelector("h1.ytd-watch-metadata")?.textContent?.trim() ||
    document.querySelector("#title h1")?.textContent?.trim() || "";
  return {
    selection: sel,
    time: video && !isNaN(video.currentTime) ? Math.floor(video.currentTime) : null,
    caption,
    title: ytTitle || document.title.replace(/ - YouTube$/, ""),
    url: location.href
  };
}

async function getPageState(tab) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: readPageState
    });
    return result;
  } catch {
    return null; // e.g. chrome:// pages, Web Store
  }
}

function youTubeVideoId(url) {
  try {
    const u = new URL(url);
    if (u.searchParams.get("v")) return u.searchParams.get("v");
    const m = u.pathname.match(/^\/(shorts|live|embed)\/([\w-]{6,})/);
    return m ? m[2] : null;
  } catch { return null; }
}

function youTubeTimeUrl(url, seconds) {
  const id = youTubeVideoId(url);
  if (!id) return url;
  return `https://www.youtube.com/watch?v=${id}` + (seconds != null ? `&t=${seconds}s` : "");
}

function formatTime(s) {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return (h ? h + ":" : "") + mm + ":" + String(sec).padStart(2, "0");
}

// Link that scrolls to and highlights the text when opened (#:~:text=...).
function buildTextFragmentUrl(pageUrl, text) {
  try {
    const url = new URL(pageUrl);
    url.hash = "";
    const words = text.replace(/\s+/g, " ").trim().split(" ");
    const enc = s => encodeURIComponent(s).replace(/-/g, "%2D");
    const fragment = words.length > 10
      ? `${enc(words.slice(0, 5).join(" "))},${enc(words.slice(-5).join(" "))}`
      : enc(words.join(" "));
    return `${url.toString()}#:~:text=${fragment}`;
  } catch {
    return pageUrl;
  }
}

// ---------- save ----------

// selectionText: string from the context menu, "" for "save moment",
// or null when we should read the selection from the page (shortcut).
async function handleSave(tab, selectionText) {
  if (!tab || !tab.id) return;
  const tabUrl = tab.url || "";
  const needsPage = selectionText === null || isYouTube(tabUrl);
  const state = needsPage ? await getPageState(tab) : null;

  let text = selectionText ?? (state?.selection || "");
  text = text.trim();
  const pageUrl = state?.url || tabUrl;
  const yt = isYouTube(pageUrl) && youTubeVideoId(pageUrl);
  const time = yt ? state?.time ?? null : null;

  if (!text) {
    if (!yt) return notify("Nothing selected", "Highlight some text first.");
    // YouTube moment with no selection: use the on-screen caption if any.
    text = state?.caption || "";
  }

  const entry = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    text,
    url: yt ? youTubeTimeUrl(pageUrl, null) : pageUrl,
    jumpUrl: yt ? youTubeTimeUrl(pageUrl, time) : buildTextFragmentUrl(pageUrl, text),
    title: (yt && state?.title) || tab.title || pageUrl,
    favicon: tab.favIconUrl || "",
    source: yt ? "youtube" : "web",
    timestamp: time,
    timestampLabel: time != null ? formatTime(time) : "",
    note: "",
    savedAt: new Date().toISOString()
  };

  await updateHighlights(list => { list.unshift(entry); });

  chrome.action.setBadgeBackgroundColor({ color: "#2f6f4f" });
  chrome.action.setBadgeText({ text: "✓" });
  setTimeout(() => chrome.action.setBadgeText({ text: "" }), 1500);

  const label = entry.timestampLabel ? `[${entry.timestampLabel}] ` : "";
  const body = entry.text || `Video moment: ${entry.title}`;
  notify(yt ? "YouTube moment saved" : "Highlight saved",
    label + (body.length > 120 ? body.slice(0, 117) + "..." : body));

  await enrichHighlight(entry.id, { onlyIfAuto: true });
}

// ---------- storage ----------

// Serialises read-modify-write of the highlights array inside the worker.
let storageQueue = Promise.resolve();
function updateHighlights(mutate) {
  const run = storageQueue.then(async () => {
    const { highlights = [] } = await chrome.storage.local.get("highlights");
    const result = mutate(highlights);
    await chrome.storage.local.set({ highlights });
    return result;
  });
  storageQueue = run.catch(() => {});
  return run;
}

function patchHighlight(id, patch) {
  return updateHighlights(list => {
    const h = list.find(x => x.id === id);
    if (h) Object.assign(h, patch);
    return h;
  });
}

// ---------- AI summary + tags ----------

// Adds a one-line summary and tags to a saved highlight. Skips quietly when no
// API key is set (or, for new saves, when auto-summary is turned off).
async function enrichHighlight(id, { onlyIfAuto = false } = {}) {
  const settings = await HSLLM.loadSettings();
  const cfg = HSLLM.activeConfig(settings);
  if (!cfg || (onlyIfAuto && !settings.autoEnrich)) return;

  const { highlights = [] } = await chrome.storage.local.get("highlights");
  const h = highlights.find(x => x.id === id);
  if (!h) return;

  await patchHighlight(id, { aiStatus: "pending", aiError: "" });
  try {
    const { summary, tags } = await HSLLM.enrich(cfg, h);
    await patchHighlight(id, { summary, tags, aiStatus: "done", aiError: "" });
  } catch (err) {
    await patchHighlight(id, { aiStatus: "error", aiError: String(err.message || err).slice(0, 300) });
  }
}

// The popup asks for a summary of an older highlight, or a retry after an error.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender.id !== chrome.runtime.id) return;
  if (msg?.type === "enrich" && typeof msg.id === "string") enrichHighlight(msg.id);
});

function notify(title, message) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title,
    message
  });
}
