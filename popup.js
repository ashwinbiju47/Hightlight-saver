const listEl = document.getElementById("list");
const emptyEl = document.getElementById("empty");
const countEl = document.getElementById("count");
const searchEl = document.getElementById("search");

let highlights = [];
let hasApiKey = false;

async function load() {
  const data = await chrome.storage.local.get("highlights");
  highlights = data.highlights || [];
  hasApiKey = !!HSLLM.activeConfig(await HSLLM.loadSettings());
  render();
}

// Read-modify-write against fresh storage, so summaries the background worker
// adds while the popup is open are not overwritten.
async function mutate(fn) {
  const data = await chrome.storage.local.get("highlights");
  const fresh = data.highlights || [];
  fn(fresh);
  await chrome.storage.local.set({ highlights: fresh });
  highlights = fresh;
}

// Pick up summaries/tags written by the background worker.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (!changes.highlights) return;
  highlights = changes.highlights.newValue || [];
  // Don't rebuild the list while a note is being typed.
  if (document.activeElement?.classList.contains("note")) return;
  render();
});

function hostname(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
}

function formatDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function render() {
  const q = searchEl.value.trim().toLowerCase();
  const items = q
    ? highlights.filter(h =>
        [h.text, h.title, h.url, h.note, h.summary, ...(h.tags || [])].some(f => (f || "").toLowerCase().includes(q)))
    : highlights;

  countEl.textContent = `${highlights.length} saved`;
  listEl.innerHTML = "";
  emptyEl.hidden = highlights.length !== 0;

  if (highlights.length && !items.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "No matches.";
    listEl.appendChild(li);
    return;
  }

  for (const h of items) listEl.appendChild(renderItem(h));
}

function renderItem(h) {
  const li = document.createElement("li");
  li.className = h.source === "youtube" ? "item yt" : "item";

  const text = document.createElement("div");
  text.className = "text";
  if (h.text) {
    text.textContent = h.text;
  } else {
    text.textContent = "Video moment";
    text.classList.add("muted");
  }
  text.title = "Click to expand";
  text.addEventListener("click", () => text.classList.toggle("expanded"));

  const ai = renderAi(h);

  const meta = document.createElement("div");
  meta.className = "meta";
  if (h.favicon && /^https?:/.test(h.favicon)) {
    const img = document.createElement("img");
    img.src = h.favicon;
    img.alt = "";
    img.onerror = () => img.remove();
    meta.appendChild(img);
  }
  const a = document.createElement("a");
  a.href = h.url;
  a.textContent = h.title || hostname(h.url);
  a.title = h.url;
  a.addEventListener("click", e => {
    e.preventDefault();
    chrome.tabs.create({ url: h.url });
  });
  if (h.timestampLabel) {
    const ts = document.createElement("span");
    ts.className = "ts";
    ts.textContent = "▶ " + h.timestampLabel;
    meta.appendChild(ts);
  }
  const time = document.createElement("time");
  time.textContent = formatDate(h.savedAt);
  meta.append(a, time);

  const note = document.createElement("textarea");
  note.className = "note";
  note.placeholder = "Add a note…";
  note.value = h.note || "";
  note.rows = 1;
  note.addEventListener("change", async () => {
    await mutate(list => {
      const x = list.find(y => y.id === h.id);
      if (x) x.note = note.value;
    });
  });

  const actions = document.createElement("div");
  actions.className = "actions";
  actions.append(
    button(h.timestampLabel ? `Play from ${h.timestampLabel}` : "Jump to highlight",
      () => chrome.tabs.create({ url: h.jumpUrl || h.url })),
    button("Copy", async (btn) => {
      const at = h.timestampLabel ? ` @ ${h.timestampLabel}` : "";
      await navigator.clipboard.writeText(`${h.text ? `"${h.text}"\n` : ""}— ${h.title}${at}\n${h.jumpUrl || h.url}`);
      btn.textContent = "Copied!";
      setTimeout(() => (btn.textContent = "Copy"), 1200);
    }),
    button("Delete", async () => {
      await mutate(list => {
        const i = list.findIndex(x => x.id === h.id);
        if (i >= 0) list.splice(i, 1);
      });
      render();
    }, "danger")
  );

  li.append(text);
  if (ai) li.append(ai);
  li.append(meta, note, actions);
  return li;
}

// Summary line + tag chips, or the summary's status.
function renderAi(h) {
  const box = document.createElement("div");
  box.className = "ai";
  if (h.aiStatus === "pending") {
    box.innerHTML = '<span class="ai-muted">Writing summary…</span>';
    return box;
  }
  if (h.summary) {
    const s = document.createElement("div");
    s.className = "summary";
    s.textContent = h.summary;
    box.appendChild(s);
  }
  if (h.tags?.length) {
    const tags = document.createElement("div");
    tags.className = "tags";
    for (const t of h.tags) {
      const chip = document.createElement("button");
      chip.className = "tag";
      chip.textContent = "#" + t;
      chip.title = `Show highlights tagged ${t}`;
      chip.addEventListener("click", () => { searchEl.value = t; render(); });
      tags.appendChild(chip);
    }
    box.appendChild(tags);
  }
  if (h.aiStatus === "error" || (!h.summary && hasApiKey)) {
    const line = document.createElement("div");
    line.className = "ai-muted";
    if (h.aiStatus === "error") {
      line.textContent = "Summary failed. ";
      line.title = h.aiError || "";
    }
    line.appendChild(button(h.aiStatus === "error" ? "Retry" : "Summarize", () =>
      chrome.runtime.sendMessage({ type: "enrich", id: h.id })));
    box.appendChild(line);
  }
  return box.childNodes.length ? box : null;
}

function button(label, onClick, extra = "") {
  const b = document.createElement("button");
  b.className = `link ${extra}`.trim();
  b.textContent = label;
  b.addEventListener("click", () => onClick(b));
  return b;
}

searchEl.addEventListener("input", render);

document.getElementById("settings").addEventListener("click", () => chrome.runtime.openOptionsPage());

document.getElementById("export").addEventListener("click", () => {
  if (!highlights.length) return;
  const md = ["# Saved highlights", ""];
  for (const h of highlights) {
    if (h.text) md.push(`> ${h.text.replace(/\n/g, "\n> ")}`, "");
    const at = h.timestampLabel ? ` @ ${h.timestampLabel}` : "";
    md.push(`— [${h.title || hostname(h.url)}${at}](${h.jumpUrl || h.url}) · ${formatDate(h.savedAt)}`);
    if (h.summary) md.push(`\nSummary: ${h.summary}`);
    if (h.tags?.length) md.push(`\nTags: ${h.tags.map(t => "#" + t).join(" ")}`);
    if (h.note) md.push(`\nNote: ${h.note}`);
    md.push("", "---", "");
  }
  const blob = new Blob([md.join("\n")], { type: "text/markdown" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `highlights-${new Date().toISOString().slice(0, 10)}.md`;
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById("clear").addEventListener("click", async () => {
  if (!highlights.length) return;
  if (!confirm(`Delete all ${highlights.length} highlights? This can't be undone.`)) return;
  highlights = [];
  await chrome.storage.local.set({ highlights });
  render();
});

// ---------- Ask your highlights ----------

const askForm = document.getElementById("ask-form");
const askInput = document.getElementById("ask-input");
const askBtn = document.getElementById("ask-btn");
const askPanel = document.getElementById("ask-panel");
const askStatus = document.getElementById("ask-status");
const askAnswer = document.getElementById("ask-answer");
const askSources = document.getElementById("ask-sources");
let askController = null;

function setAskStatus(text, kind = "") {
  askStatus.textContent = text;
  askStatus.className = kind;
}

function openSource(h) {
  chrome.tabs.create({ url: h.jumpUrl || h.url });
}

// Providers deliver an answer in a few big bursts (Gemini) or in ~70 ms (Groq),
// so writing chunks straight to the page looks like no streaming at all.
// The typewriter reveals received text word by word, paced by elapsed time
// (not frame count, which browsers throttle): at least ~150 chars/s, and
// 2.5x the waiting backlog per second, so a big burst drains in about a second.
function createTypewriter(el) {
  let target = "", shown = 0, frame = null, last = 0, carry = 0, waiters = [];
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  function schedule() {
    if (!frame) { last = performance.now(); frame = setTimeout(tick, 16); }
  }

  function tick() {
    frame = null;
    const now = performance.now();
    const backlog = target.length - shown;
    if (backlog <= 0) {
      el.classList.remove("typing");
      waiters.splice(0).forEach(resolve => resolve());
      return;
    }
    carry += ((now - last) / 1000) * Math.max(150, backlog * 2.5);
    last = now;
    let step = reduceMotion ? backlog : Math.min(backlog, Math.floor(carry));
    if (step >= 1) {
      carry -= step;
      const space = target.indexOf(" ", shown + step); // finish the current word
      if (space !== -1 && space - (shown + step) < 12) step = space - shown + 1;
      shown = Math.min(target.length, shown + step);
      el.textContent = target.slice(0, shown);
    }
    frame = setTimeout(tick, 16);
  }

  return {
    set(text) {
      if (!text.startsWith(target.slice(0, shown))) { shown = 0; carry = 0; } // new attempt after a retry
      target = text;
      el.classList.add("typing");
      schedule();
    },
    // Resolves once everything received so far is on screen.
    finished() {
      return target.length - shown <= 0 && !frame ? Promise.resolve() : new Promise(r => waiters.push(r));
    },
    stop() {
      if (frame) clearTimeout(frame);
      frame = null;
      target = ""; shown = 0; carry = 0;
      el.classList.remove("typing");
      waiters.splice(0).forEach(resolve => resolve());
    }
  };
}

const typewriter = createTypewriter(askAnswer);

// Renders the final answer with [n] markers as clickable source chips.
function renderAnswer(answer, citations) {
  const byN = new Map(citations.map(c => [c.n, c.highlight]));
  askAnswer.textContent = "";
  let last = 0;
  for (const m of answer.matchAll(/\[(\d+(?:\s*[,;]\s*\d+)*)\]/g)) {
    askAnswer.append(answer.slice(last, m.index));
    for (const part of m[1].split(/[,;]/)) {
      const n = Number(part.trim());
      const h = byN.get(n);
      const chip = document.createElement("button");
      chip.className = "cite";
      chip.textContent = n;
      if (h) {
        chip.title = h.title || h.url;
        chip.addEventListener("click", () => openSource(h));
      }
      askAnswer.append(chip);
    }
    last = m.index + m[0].length;
  }
  askAnswer.append(answer.slice(last));

  askSources.textContent = "";
  for (const c of citations) {
    const li = document.createElement("li");
    li.value = c.n;
    const a = document.createElement("a");
    a.href = c.highlight.jumpUrl || c.highlight.url;
    a.textContent = (c.highlight.title || hostname(c.highlight.url)) +
      (c.highlight.timestampLabel ? ` @ ${c.highlight.timestampLabel}` : "");
    a.title = "Open the highlight on its page";
    a.addEventListener("click", e => { e.preventDefault(); openSource(c.highlight); });
    const q = document.createElement("div");
    q.className = "quote";
    q.textContent = `“${c.quote}”`;
    li.append(a, q);
    askSources.appendChild(li);
  }
}

askForm.addEventListener("submit", async e => {
  e.preventDefault();
  if (askController) { askController.abort(); return; } // the button reads "Stop"

  const question = askInput.value.trim();
  if (!question) return;
  askPanel.hidden = false;
  askAnswer.textContent = "";
  askSources.textContent = "";

  const cfg = HSLLM.activeConfig(await HSLLM.loadSettings());
  if (!cfg) {
    const s = await HSLLM.loadSettings();
    setAskStatus(s.envError ? "No .env file in the extension folder. Add one with your API key, then reload the extension." : `No API key for ${s.provider} in .env.`, "err");
    return;
  }

  askController = new AbortController();
  askBtn.textContent = "Stop";
  typewriter.stop();
  setAskStatus("Thinking", "busy");
  try {
    const result = await HSLLM.ask(cfg, highlights, question, {
      signal: askController.signal,
      onAnswerText: text => {
        if (!text) return;
        typewriter.set(text);
        if (askStatus.textContent !== "Answering") setAskStatus("Answering", "busy");
      },
      onRetry: errors => {
        typewriter.stop();
        askAnswer.textContent = "";
        setAskStatus("Reply didn't pass checks, retrying once", "busy");
        console.warn("Highlight Saver: validation failed, retrying", errors);
      }
    });
    // Let the reveal finish before swapping in the version with source links.
    typewriter.set(result.answer);
    await typewriter.finished();
    renderAnswer(result.answer, result.citations);
    setAskStatus(result.found
      ? `From ${result.citations.length} highlight${result.citations.length === 1 ? "" : "s"}` + (result.attempts > 1 ? " · after a retry" : "")
      : "Not found in your highlights", result.found ? "ok" : "");
  } catch (err) {
    typewriter.stop();
    if (err.name === "AbortError") {
      setAskStatus("Stopped.");
    } else {
      askAnswer.textContent = "";
      setAskStatus(err.name === "ValidationFailed"
        ? "Couldn't get a well-formed answer. Try rephrasing."
        : "Error: " + err.message, "err");
      console.error("Highlight Saver ask failed", err);
    }
  } finally {
    askController = null;
    askBtn.textContent = "Ask";
  }
});

document.getElementById("ask-close").addEventListener("click", () => {
  askController?.abort();
  typewriter.stop();
  askPanel.hidden = true;
});

load();
