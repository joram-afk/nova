# Web search in NOVA

NOVA can search the web, so it can answer questions about news, prices, scores, weather and anything else that changes.

## How it works

- **Web switch** (next to Auto in the chat bar): when it is on, NOVA searches the web for every question. When it is off, NOVA still searches by itself when a question looks like it needs current facts. Timeless questions never search.
- The search results are given to the AI together with your question, so it works with every AI NOVA uses, not only Gemini. Each answer ends with links to the sites it used.
- Where the results come from, in order:
  1. **Tavily**, if `TAVILY_API_KEY` is set in Vercel (free plan: 1,000 searches a month, no card). Get a key at app.tavily.com.
  2. **Google Search through Gemini**, when your Gemini key allows it.
  3. **Google News and Wikipedia**, which need no key. Good for headlines and general facts.
- If every source fails, NOVA says plainly that live search is not available right now instead of guessing.

## Checking that it works (no guessing)

Open this address in a browser (use your own domain):

    https://joecopilot.vercel.app/api/assist?diag=search

It shows, from the real server, whether Google News and Wikipedia answer right now, and whether a Tavily key is set. Each source shows `ok: true` when it works.

To also test Tavily and Gemini's Google Search (these use a little quota), add a secret in Vercel (Settings, Environment Variables): `NOVA_DIAG_TOKEN` with any long random text. Then open:

    https://joecopilot.vercel.app/api/assist?diag=search&token=THE_SAME_TEXT

## Settings (all optional, in Vercel Environment Variables)

| Name | What it does |
|---|---|
| `TAVILY_API_KEY` | Turns on Tavily search |
| `NOVA_REGION` | Two letters, which country's news to prefer. Default `KE` |
| `NOVA_DIAG_TOKEN` | Allows the deeper check above |
| `GEMINI_SEARCH_MODEL` | Model used for Gemini's own Google Search. Default `gemini-2.5-flash` |
