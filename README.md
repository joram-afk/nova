# NOVA / JC AI

NOVA is a web-first AI assistant built with React, Vite, Supabase, and Vercel serverless functions. The user-facing app is named **JC AI**.

The live web app is available at [nova-copilot.vercel.app](https://nova-copilot.vercel.app).

## Features

- Email/password and Google sign-in
- Persistent chats, notes, transcripts, and AI answers
- Live speech recognition, microphone capture, and read-aloud
- Screen sharing, screen capture, image capture, and region screenshots
- File and image attachments, with browser-side text extraction
- Web search with Tavily, Gemini Search, Google News, and Wikipedia fallbacks
- Long-document section reading and document-grounded answers
- Quizzes and flashcards generated from chat material
- Charts, diagrams, runnable HTML, JavaScript calculations, CSV, Word, and PDF export
- Custom instructions, memories, themes, and answer preferences
- Installable PWA support for Android and desktop browsers
- Optional Electron shell for Windows with desktop hotkeys and a floating overlay

## Stack

| Area | Technology |
| --- | --- |
| Web UI | React 19, TypeScript, Vite |
| Styling | Plain CSS with theme variables |
| Accounts and data | Supabase Auth, Postgres, Row Level Security, and Storage |
| AI API | Vercel serverless function using Gemini and optional fallback providers |
| Deployment | Vercel |
| Desktop | Electron 33 |
| Tests | Vitest and Node test runner |

## Project structure

| Path | Purpose |
| --- | --- |
| `src/App.tsx` | Main chat experience and session behavior |
| `src/Auth.tsx`, `src/GoogleButton.tsx` | Email, Google, and password authentication |
| `src/Dock.tsx` | Session controls |
| `src/Files.tsx`, `src/lib/files.ts` | Attachment handling and text extraction |
| `src/Study.tsx`, `src/lib/study.ts` | Quizzes and flashcards |
| `src/Settings.tsx`, `src/lib/settings.ts` | Preferences and personalization |
| `src/lib/assist.ts` | Authenticated client for the AI API |
| `src/lib/screen.ts`, `src/lib/audio.ts` | Screen and audio capture helpers |
| `src/lib/exporter.ts` | Word, PDF, and text export |
| `api/assist.ts` | AI, transcription, web-search, and grounding handler |
| `api/delete-account.ts` | Authenticated permanent account deletion |
| `schema.sql` | Supabase sessions and notes tables with RLS policies |
| `desktop/` | Windows Electron shell and floating overlay |
| `.github/workflows/` | Web/Desktop CI and Windows release builds |

## Local setup

### 1. Create a Supabase project

Create a Supabase project, then run `schema.sql` in the Supabase SQL Editor.

Create a private Supabase Storage bucket named `attachments`. The app expects attachments under a folder matching the signed-in user's ID.

Configure authentication:

- Add `http://localhost:5173` and your deployed site URL to Supabase redirect URLs.
- Enable email/password sign-in.
- For Google sign-in, enable the Google provider and configure a Google OAuth 2.0 Web Client ID.

### 2. Configure environment variables

Copy the example file:

```bash
cp .env.example .env.local
```

Required for the web app:

| Variable | Where it is used |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Public Supabase anon key |
| `GEMINI_API_KEY` | Gemini AI requests; server-only |

Optional:

| Variable | Purpose |
| --- | --- |
| `VITE_GOOGLE_CLIENT_ID` | Google sign-in button |
| `SUPABASE_SERVICE_ROLE_KEY` | Permanent account deletion through `/api/delete-account` |
| `TAVILY_API_KEY` | Primary web search provider |
| `NOVA_REGION` | Two-letter region for news search; defaults to `KE` |
| `NOVA_DIAG_TOKEN` | Protects the deeper web-search diagnostics endpoint |
| `GEMINI_MODEL` | Override the default Gemini model |
| `GEMINI_SEARCH_MODEL` | Gemini model used for Google Search |
| `GEMINI_CODE_MODEL` | Model used for code-oriented requests |
| `GROQ_API_KEY` | Cloud microphone transcription and fallback transcription |
| `GROQ_STT_MODELS` | Comma-separated Groq transcription models |
| `NOVA_HEDGE_MS` | AI fallback timing in milliseconds |

Additional AI fallback providers supported by `api/assist.ts` may require provider keys defined in that file.

Never expose `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or provider fallback keys with a `VITE_` prefix.

### 3. Run the web app

```bash
npm install
npm run dev
```

The UI runs with Vite on `http://localhost:5173`. To test the serverless APIs locally:

```bash
npx vercel dev
```

Set server-side variables in `.env.local` before starting `vercel dev`.

## Checks

Run the web type-check and test suite:

```bash
npm run check
```

Run a production build:

```bash
npm run build
```

Run the Windows desktop shell tests:

```bash
cd desktop
npm install
npm test
```

The `Check` GitHub Actions workflow runs the web type-check, Vitest suite, production build, and desktop tests on pushes to non-main branches and pull requests.

## Deploy

1. Push the repository to GitHub.
2. Import the repository in Vercel.
3. Add the environment variables used by the Supabase and AI integrations.
4. Use the Vite build settings detected from `package.json`.
5. Add the deployed URL to Supabase Authentication redirect URLs.
6. Configure the private `attachments` bucket and the required storage policies.

The production branch is `main`. The web app is configured as an installable PWA and updates automatically.

## Windows desktop shell

The Electron project in `desktop/` loads the deployed NOVA web app by default. It can be started with:

```bash
cd desktop
npm install
npm start
```

Set `NOVA_URL` or create `%APPDATA%/nova-desktop/config.json` with:

```json
{ "url": "https://nova-copilot.vercel.app" }
```

Desktop shortcuts:

| Shortcut | Action |
| --- | --- |
| `Ctrl+Shift+Space` | Toggle the floating overlay |
| `Ctrl+Shift+A` | Ask |
| `Ctrl+Shift+S` | Read/share a screen |
| `Ctrl+Shift+L` | Start listening |
| `Ctrl+Alt+R` | Snip a shared screen region |

The desktop release workflow builds a Windows installer when run manually or from a `v*` tag.

## Security and privacy

- Supabase RLS is intended to restrict chats and notes to the owning user.
- The public Supabase anon key is safe for client use.
- AI and account-deletion API keys stay in server environment variables.
- User text, audio, images, files, and web-search queries may be sent to configured AI and search providers.
- Permanent account deletion removes the user's stored files and Supabase account; see `api/delete-account.ts` for the implementation.
