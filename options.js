// Shows what the extension read from .env (keys masked) and lets you test each provider.

const mask = key => key ? `set (…${key.slice(-4)})` : "not set";

async function render() {
  const s = await HSLLM.loadSettings();
  const errEl = document.getElementById("env-error");
  errEl.hidden = !s.envError;
  errEl.textContent = s.envError ? s.envError + " Create highlight-saver/.env from .env.example and reload the extension." : "";

  const active = HSLLM.PROVIDERS[s.provider] ? s.provider : "gemini";
  const rows = [
    ["Provider used", `${HSLLM.PROVIDERS[active].label}${s.provider !== active ? ` (unknown LLM_PROVIDER "${s.provider}")` : ""}`],
    ["GEMINI_API_KEY", mask(s.geminiKey)],
    ["Gemini model", s.geminiModel || `${HSLLM.PROVIDERS.gemini.defaultModel} (default)`],
    ["GROQ_API_KEY", mask(s.groqKey)],
    ["Groq model", s.groqModel || `${HSLLM.PROVIDERS.groq.defaultModel} (default)`]
  ];
  const tbody = document.getElementById("env-rows");
  tbody.textContent = "";
  for (const [k, v] of rows) {
    const tr = document.createElement("tr");
    const th = document.createElement("th");
    const td = document.createElement("td");
    th.textContent = k;
    td.textContent = v;
    tr.append(th, td);
    tbody.appendChild(tr);
  }
  document.getElementById("autoEnrich").checked = s.autoEnrich;
  return s;
}

document.getElementById("autoEnrich").addEventListener("change", e =>
  HSLLM.savePrefs({ autoEnrich: e.target.checked }));

for (const provider of ["gemini", "groq"]) {
  const btn = document.getElementById(`test-${provider}`);
  const out = document.getElementById(`status-${provider}`);
  btn.addEventListener("click", async () => {
    const cfg = HSLLM.activeConfig(await HSLLM.loadSettings(), provider);
    const label = HSLLM.PROVIDERS[provider].label;
    if (!cfg || cfg.provider !== provider) {
      out.className = "status err";
      out.textContent = `${label}: no key in .env.`;
      return;
    }
    btn.disabled = true;
    out.className = "status";
    out.textContent = `${label} (${cfg.model}): testing…`;
    const started = Date.now();
    try {
      const r = await HSLLM.enrich(cfg, {
        title: "Test",
        text: "Spaced repetition schedules reviews at growing intervals so memories are refreshed just before they fade."
      });
      out.className = "status ok";
      out.textContent = `${label} (${cfg.model}): works in ${Date.now() - started} ms. “${r.summary}” · ${r.tags.join(", ")}` +
        (r.attempts > 1 ? " (needed a retry)" : "");
    } catch (err) {
      out.className = "status err";
      out.textContent = `${label} (${cfg.model}): failed. ${err.message}`;
    } finally {
      btn.disabled = false;
    }
  });
}

render();
