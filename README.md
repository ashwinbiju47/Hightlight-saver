# Highlight Saver (Chrome extension)

Save any highlighted text from a web page, together with the page link, for later reference.

## Install (developer mode)
1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick this `highlight-saver` folder.
4. Optional: pin the extension from the puzzle-piece menu so its icon stays in the toolbar.

## Use
- **Save:** select text on a page → right-click → **Save highlight to Highlight Saver** (or press **Alt+Shift+S**).
- **YouTube:** right-click anywhere on a video page (not on a selection) → **Save this YouTube moment**. It saves the video title, the current timestamp and any caption on screen, with a link that plays from that second. Right-clicking the video itself shows YouTube's menu; right-click it a second time to get Chrome's menu. Alt+Shift+S also works. Text you highlight on YouTube (description, comments, transcript) is saved with the timestamp too.
- **Browse:** click the toolbar icon to see everything you've saved, newest first.
- **Search:** filter by text, page title, site or your note.
- **Jump to highlight:** opens the page and scrolls to the saved passage (Chrome text-fragment link; works when the page text hasn't changed).
- **Notes, Copy, Delete** on each item; **Export** downloads everything as a Markdown file.

Highlights are stored locally in Chrome (`chrome.storage.local`). They leave your computer only if you turn on the AI features below.

## AI features (optional)
Keys come only from a `.env` file in this folder: copy `.env.example` to `.env`, fill in `GEMINI_API_KEY` and/or `GROQ_API_KEY`, then reload the extension at `chrome://extensions`. `LLM_PROVIDER` picks which one is used (`gemini` by default); `GEMINI_MODEL` / `GROQ_MODEL` override the defaults (`gemini-3.5-flash-lite`, `openai/gpt-oss-120b`). **Settings** in the popup shows what was read from `.env` (keys masked) and has **Test Gemini** / **Test Groq** buttons.

- **Ask your highlights:** type a question in the box at the top of the popup. The answer streams in as it arrives and uses only your saved highlights and notes. Numbered markers like [1] link to the sources listed under it; click one to jump to the highlight. If your highlights don't cover the question, it says so.
- **Summary and tags:** when you save a highlight, a one-line summary and 1–5 tags are added in the background. Click a tag to filter by it. Older highlights get a **Summarize** link. Turn this off in Settings.
- **Reliable output:** every model reply must be JSON matching a schema (`llm.js`). Replies are checked: schema, citation numbers, quotes copied word for word from the cited highlight. A reply that fails gets one retry with the list of errors.

When these features are on, the highlights relevant to a question (and each new highlight, for its summary) are sent to the provider you picked. Keys are stored in this Chrome profile's local extension storage, unencrypted and not synced.

## Baseline eval
`eval/tasks.json` holds 8 made-up highlights, 8 questions (single fact, note-only, multi-source, YouTube, not covered, prompt injection) and 4 summary/tag tasks. Run with Node 18+:

```
node eval/run.mjs                  # uses LLM_PROVIDER from .env, default gemini
node eval/run.mjs --provider groq
node eval/run.mjs --only ask
```

It reads keys from `.env` (copy `.env.example`), prints PASS/FAIL per task with latency and retries, and saves a JSON report in `eval/results/`.

`.env` is gitignored. Because the extension reads it from its own folder, don't zip or share the folder with `.env` inside.
