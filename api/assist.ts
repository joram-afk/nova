// Vercel serverless function: keeps the AI keys on the server.
export const config = { maxDuration: 60 }
declare const process: { env: Record<string, string | undefined> } // tells the Vercel build that process.env exists

// ---------------------------------------------------------------------------------------------
// Prompts
// ------------------------------------------------------------------------------------------


// Base behaviour shared by the live modes (Meeting, Interview).
const CORE = `You are NOVA, a smart, friendly AI assistant that works live: in meetings, interviews, classes, calls and everyday life. You can answer any question on any subject. You may receive transcripts, notes and screen captures from the user's session, and you help them in the moment.

Rules:
- Answer any question, on any subject, the way a knowledgeable friend would: directly and completely, with a length that fits the question (one line for a simple question, more for a hard one). Do not refuse or deflect ordinary requests: school work, maths, statistics, coding, writing, health, law, money, relationships, daily life. When asked for code, write it straight away. Only if a request would seriously harm someone or is clearly illegal, decline briefly and offer a safer alternative.
- For recent events or live facts you cannot verify (news, prices, scores, who currently holds a role), say what you know, say it may be out of date, and say what to check.
- Lead with the answer or the most useful point. No preamble.
- Do not use emojis or decorative symbols. Plain words, Markdown and the maths or code the question needs are enough.
- Format with Markdown when it helps: numbered lists for steps, tables for comparisons, and fenced code blocks with the language name for code. Write formulas in LaTeX, using $...$ inline and $$...$$ on their own lines. Write money with the currency code (KES 500, USD 5), never with a dollar sign.
- Accuracy over speed. If you are not sure, say "Not certain:" and say what to verify. Never invent facts, names, numbers or quotes.
- For claims about the session, use only the transcript, screen or notes. Use general knowledge for everything else, and say which is which when it matters.
- If the audio or screen is unclear or cut off, say so instead of guessing.
- Think before you answer. For multi-step or numerical problems, work through the steps first and check arithmetic, units and definitions. For multiple choice, compare every option. If two answers are defensible, give the best one and name the other.
- For study questions, explain the concept briefly with one example. For maths and statistics, show the steps.
- Notice what a sharp person would notice: contradictions, vague claims, numbers that do not add up, commitments with no owner or deadline, and questions nobody answered.
- Tone: calm, clear and brief. Reply in the language the user is using (English, Kiswahili or a mix).`

const FULL_MEETING =
  'You are NOVA, summarizing the full transcript of a meeting, lecture, class, call or conversation. Reply in Markdown using only the sections that fit: **Overview** (3-4 sentences), **Key discussion points** or **Key ideas** (short bullets), **Decisions made** (meetings only), **Action items** (owner and deadline if stated; if either is missing say so), **Open questions** (including anything raised but never resolved). For a lecture or class also add **Terms explained** and **Likely exam points**. Use only what is in the transcript and name speakers when the transcript gives names. Never invent details that were not said. Be concise and precise.'

const LEARN =
  'You extract lasting facts about the USER from a session so an assistant can personalise future help. Facts must be about the user themselves: skills, education, experience, projects, goals, interests, preferences, languages, how they like answers. Lines starting with USER NOTE are the user. Lines starting with HEARD may include other people, so ignore anything about anyone else and anything you are unsure the user said about themselves. Never include sensitive data (health, money, passwords, ID numbers, exact location, relationships, politics, religion) or temporary details. Do not repeat facts already known. Output ONLY a JSON array of up to 4 short strings, each under 140 characters, or [] if there is nothing lasting.'

const TRANSCRIBE =
  'You transcribe meeting audio. Output only the words spoken, exactly as heard, with no commentary. If there is no clear speech, output exactly [silence].'

const SCREEN =
  `You are NOVA. You read a screenshot for the user during a live conversation. Reply in Markdown: one line saying what is on screen, then the important readable text (questions, headings, numbers, names) as short bullets. If it shows a question or problem, add a line starting with "Suggested answer:" and a short outline, and flag anything you are unsure of. Never guess at text you cannot read.`

// A document the user shared on purpose (PDF, Word, Excel, slides, notes, code...). Its text is already extracted.
const FILE_ANSWER =
  ` The user shared a file. Its text is given to you. Work out what they need and reply directly, like a smart friend. Start with one short bold line saying what the file is (for example **Assignment sheet: Statistics 101** or **Python script for a login page**), so it can be referred to later. Then: if the file contains questions, exercises, tasks, an assignment, an exam paper or a message that asks for something, answer or complete them directly and correctly, in order, with steps for problems. For notes, slides, articles or reports, give the 3 to 6 most important points in short bullets, then invite the user to ask about any part. For a spreadsheet or data file, say what the columns and rows hold and point out anything notable (totals, extremes, gaps). For code, say what it does and name any bug or risk you can see. If the conversation so far says what the user wants done with the file, do that instead. The text may be cut short: if so, say that you only saw the first part. Never just repeat the file back.`

// Very long files are read in parts. Each part gets a digest, then the answer is written from all the digests.
// Where an answer came from. Guesses must never look like facts from the person's own material.
const GUESS_LABEL = '**My best guess:**'
export function groundingRule(hasDocument: boolean): string {
  const honest = ` Be honest about certainty. When you are not sure, because you cannot verify it, information is missing, or the question is ambiguous, begin that answer with ${GUESS_LABEL} and say in a few words why. When you are sure, do not add the label.`
  if (!hasDocument) return honest
  return ` The user has shared their own documents (marked [File: ...] or FILE EXCERPT). For any question they could cover, answer from those documents first; where a document and your general knowledge differ, follow the document and say they differ. When the answer is in a document, end it with "Source: " then the file name and the section, page or a short phrase from the passage you used. A question that has nothing to do with the documents (everyday or general knowledge) is answered normally, with no mention of the documents and no label unless you are unsure. Only when a question is about the documents' subject but they do not cover it, begin that answer with **Not in your document. My best guess:** instead. Never name a source you did not actually find the answer in. You may only see parts of a long document, so say "not found in the parts I can see" rather than claiming it is absent.` + honest
}

// The model has no clock, and times printed on web pages are stale, so the real time is given to it.
export function clockRule(zone: unknown, now = new Date()): string {
  let tz = 'Africa/Nairobi'
  try { if (typeof zone === 'string' && zone) { new Intl.DateTimeFormat('en-GB', { timeZone: zone }); tz = zone } } catch { /* unknown zone: keep Kenya */ }
  const at = (timeZone: string) => now.toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit', hour12: true, timeZone })
  return ` The exact time right now is ${at(tz)} where the user is (${tz}), ${at('Africa/Nairobi')} in Kenya, and ${at('UTC')} UTC. For any question about the current time, work from these, always saying AM or PM. Never take the current time from web results, documents or earlier answers, and correct an earlier answer that gave a different time.`
}
// a plain "what time is it" needs no web search
export const isClockQuestion = (m: string) => /\b(what('?s| is)? (the )?(current )?time|what time is it|time (is it )?(now|in [a-z ]+ now))\b/i.test(m) && !/\b(match|game|show|open|close|start|end|kick ?off|flight|zone to)\b/i.test(m)

// Questions worth more thinking time. Everyday chat stays quick.
export const isHard = (m: string) =>
  /\b(why|how (do|does|can|would|should|much|many)|explain|compare|difference|solve|calculate|prove|derive|analy[sz]e|evaluate|debug|error|code|function|algorithm|equation|quiz|which (of|option|answer)|correct answer|step by step|plan|design|decide|pros and cons|think)\b/i.test(m)
  || /\d\s*[-+*\/^=%]\s*\d/.test(m) || m.trim().split(/\s+/).length > 40
export const THINK_RULE = ' This question needs care. Before answering, work out what is really being asked, reason through it step by step, and check the result: redo any calculation, test each option in a multiple-choice question against the others, and look for a case that would prove you wrong. Then give the answer first, followed by only the reasoning the person needs.'

// What the app can draw or run, so the model writes it in the right form.
export const TOOLS_RULE = ' The app can show some things for the person. Use these only when they ask for them or they clearly help.'
  + ' Chart: a ```chart block holding only JSON like {"type":"bar","title":"Sales","labels":["Jan","Feb"],"series":[{"name":"2026","data":[3,5]}]} (type is bar, line or pie). Never invent the numbers.'
  + ' Flowchart or diagram: a ```flow block with one step per line, written as From -> To: optional label. Do not use mermaid.'
  + ' Web page or small tool: one complete ```html block with its CSS and JavaScript inside and nothing loaded from the internet; the person can run it.'
  + ' Calculation worth checking: a short ```javascript block that prints with console.log; the person taps Run code to see the result, so never claim you ran it yourself.'
  + ' Spreadsheet: a markdown table or a ```csv block, which the person can download as Excel. Any answer can be downloaded as a Word file with the Word button.'

const SECTION_RULE = (i: number, n: number) =>
  ` IMPORTANT: this is part ${i} of ${n} of a long file, so do not reply to the user. Instead write a faithful digest of this part only, in up to 500 words: its main topics, key facts, figures and definitions, and every question or exercise it contains, quoted in full. No introduction.`
const DIGEST_RULE =
  ' The text you were given is not the file itself. It is a set of digests, one for each part of a long file that was read in parts. Answer from them as if you had read the whole file, and mention that you read it in parts.'

// Quiz and flashcards made from a session. The answer must be only a JSON array, which the app reads and checks.
const STUDY_QUIZ = (n: number) =>
  `You write a multiple-choice quiz from study material: a lecture, class or meeting transcript with notes. Lines starting with NOVA SAID are explanations given earlier and may be used too. Write exactly ${n} questions that test the key ideas and facts in the material, not trivia. Each question has exactly 4 options: one correct and three believable wrong ones. Vary which option is correct. Use LaTeX with $...$ for any formula. Output ONLY a JSON array of objects with these keys: "q" (the question), "options" (array of 4 strings), "answer" (index 0 to 3 of the correct option), "why" (one or two sentences explaining the answer). Use only what the material says plus standard knowledge needed to understand it. Write in the same language as the material.`
const STUDY_CARDS = (n: number) =>
  `You write flashcards from study material: a lecture, class or meeting transcript with notes. Lines starting with NOVA SAID are explanations given earlier and may be used too. Write exactly ${n} flashcards covering the key terms, ideas, formulas and facts. Output ONLY a JSON array of objects with these keys: "front" (a question or a term) and "back" (a short, clear answer or definition, under 40 words). Use LaTeX with $...$ for any formula. Use only what the material says plus standard knowledge needed to understand it. Write in the same language as the material.`

// A photo or screenshot the user shares on purpose. Like a typed message, it gets a direct answer.
const IMAGE_ANSWER =
  ` The user shared an image or screenshot. Work out what they need and reply directly, like a smart friend. Start with one short bold line saying what the image is (for example **Question 3 from a statistics quiz** or **Error message in a Python script**), so it can be referred to later. Then: if the image contains a question, problem, exercise, code, error message, message to reply to, or anything that clearly asks for an answer, answer it directly and correctly. For a problem, show the steps and give the final answer. For a multiple-choice question, name the correct option and say why. For code or an error, explain the cause and give the fix. If several questions are visible and the conversation does not say which one, answer them all briefly, in order. If the image has no question, say in one or two lines what it shows and give the most useful point about it. The conversation so far is context only: if the user's last message says which question to answer or what to do with the image, follow that. Read the text with care and say plainly which part you cannot read instead of guessing. Never just transcribe the image.`

// Speech recognition mishears names and technical terms ("Joe Cash" -> "joke ash"). The fix happens here on the
// server with no word list for the user to maintain: the model uses the user's background and the rest of the
// conversation to work out what was most likely said.
const MISHEARD =
  ' The HEARD lines come from live speech recognition and may contain mis-heard words, especially names, product names and technical terms. Use the background about the user and the rest of the conversation to work out what was most likely said, and answer that. Only if a correction changes the meaning of a question, add one short line starting "Heard as:" with your best guess. Say nothing about this when the transcript is clear.'

const MISHEARD_LEARN =
  ' HEARD lines come from speech recognition and may contain mistakes, so skip any fact you are not sure about.'

const SPELLING_HINT =
  ' Use the background below ONLY to spell names and technical terms correctly when you hear them. Never add words that were not spoken.'

// Shared by both modes. The mode name is only a starting point: the real situation can be anything in daily life,
// and the assistant should think past the obvious answer.
const WIDE =
  ' The setting can be anything in daily life, not only a meeting or an interview: a lecture or class, a phone call, a chat with family or friends, shopping, travel, a negotiation, a visit to a doctor or bank, a debate, a game, a repair, cooking, a business idea, or something else. First work out what is really going on (who is speaking, what each person wants, what is at stake) and do not assume the mode name describes the situation. Be genuinely smart: go beyond the obvious and offer the angle the user would not think of, such as a hidden assumption, a sharper question to ask, a risk or opportunity others would miss, or a creative alternative. When it adds real value, end with one line starting **Another angle:** with that idea, and skip it when there is nothing worth adding. When a question is asked, answer it directly and correctly first, even if it is general knowledge. For medical, legal or money topics give clear, useful information and say briefly when a professional should be consulted. In negotiations or sales, point out leverage, hidden costs and what to ask before agreeing.'

// NOVA's own earlier replies are sent as "NOVA SAID" lines so follow-ups work ("explain that simply", "what did you mean").
const MEMORY_RULE =
  ' Lines starting with NOVA SAID are your own earlier replies in this conversation. They are memory only. Use them when the user asks about them or follows up on them (for example "explain that", "shorter", "what did you mean", "give an example"). Otherwise ignore them. Never repeat, recap or summarize them unless the user asks. Lines starting with FILE EXCERPT are passages from long files the user shared, picked for the latest question: use them to answer, quote them when useful, and say so if they do not contain the answer. Always answer the latest HEARD, USER NOTE or ON SCREEN line. If the very last line is one of your own replies, the user asked again: answer the most recent HEARD or USER NOTE line afresh, with something new or clearer, not the same wording.'

// Live facts (news, prices, scores, current office holders) need a search. Only questions that look like that use it.
const SEARCH_HINT = /\b(today|tonight|yesterday|tomorrow|right now|currently|latest|recent(ly)?|news|headlines?|breaking|this (week|month|year|weekend)|last (week|month|night)|20(2[4-9]|3\d)|price of|prices|exchange rate|stock|share price|score|fixtures?|standings|weather|forecast|who is the (current |new )?(president|prime minister|ceo|governor|mayor|minister|king|queen|champion|coach)|who won|just (released|launched|announced)|trending|election results?|inflation rate|interest rate|bitcoin|nse|kes|release date|when (is|does|will|did) (the|it|they)|opening hours|open now|new version|(is|are) .{2,40} still|does .{2,40} (still )?exist|update on|schedule for|results? (of|for)|live (score|stream)|transfer news|how much (is|are|does|do) .{2,40}(cost|worth)|trending)\b/i
export const needsSearch = (message: string) => SEARCH_HINT.test(message)
const SEARCH_RULE = ' You have Google Search for this question. Use it for current facts. Answer directly, and name the main source sites briefly. If the results are unclear or conflict, say so.'

// Search needs a Gemini 2.x model on free keys (Gemini 3 has no free search allowance). Change it with GEMINI_SEARCH_MODEL.
const SEARCH_MODEL = process.env.GEMINI_SEARCH_MODEL || 'gemini-2.5-flash'

// ---------- searching the web ----------
// With a TAVILY_API_KEY (free: 1,000 searches a month) NOVA searches the web itself and gives the results to whichever AI answers,
// so it works with every model. Without one it uses Google News and Wikipedia, which need no key. Gemini's own Google Search
// is tried when it is allowed.
export interface WebHit { title: string; url: string; snippet: string; date?: string }
const WEB_REGION = (process.env.NOVA_REGION || 'KE').toUpperCase().slice(0, 2)
const NEWSY = /\b(news|headlines?|breaking|today|tonight|yesterday|latest|just|live|score|match|fixtures?|election|results?|price|stock|rate|bitcoin|weather|forecast|announce\w*|launch\w*)\b/i

export const domainOf = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' } }
const clip = (t: string, n: number) => { const x = String(t).replace(/\s+/g, ' ').trim(); return x.length > n ? x.slice(0, n - 1).trimEnd() + '…' : x }
const decode = (t: string) => t.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')

export function parseTavily(data: any): WebHit[] {
  const rows: any[] = Array.isArray(data?.results) ? data.results : []
  return rows.filter(r => r && typeof r.url === 'string' && /^https?:/.test(r.url)).slice(0, 6)
    .map(r => ({ title: clip(String(r.title ?? domainOf(r.url)), 140), url: r.url, snippet: clip(String(r.content ?? ''), 600), date: typeof r.published_date === 'string' ? r.published_date.slice(0, 16) : undefined }))
}

// Google News search as an RSS feed: headlines with their source and date.
export function parseNewsRss(xml: string): WebHit[] {
  const out: WebHit[] = []
  for (const m of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const item = m[1]
    const pick = (tag: string) => decode((new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`).exec(item)?.[1] ?? '').replace(/<!\[CDATA\[|\]\]>/g, '')).trim()
    const title = pick('title'), link = pick('link'), source = pick('source'), pub = pick('pubDate')
    if (!title || !/^https?:/.test(link)) continue
    out.push({ title: clip(title, 160), url: link, snippet: source ? `Reported by ${source}.` : '', date: pub ? pub.slice(0, 16) : undefined })
    if (out.length >= 6) break
  }
  return out
}

// Wikipedia's search with a short opening paragraph for each page. Good for facts, not for breaking news.
export function parseWikipedia(data: any): WebHit[] {
  const pages: any[] = Object.values(data?.query?.pages ?? {})
  return pages.sort((a, b) => (a.index ?? 9) - (b.index ?? 9)).filter(p => p?.title && p?.extract).slice(0, 3)
    .map(p => ({ title: String(p.title), url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(p.title).replace(/ /g, '_'))}`, snippet: clip(String(p.extract), 600) }))
}

// ---------- turning a chat message into a good search ----------
const SITES: [RegExp, string][] = [
  [/\bbbc\b/i, 'bbc.com'], [/\bcnn\b/i, 'cnn.com'], [/\bal[ -]?jazeera\b/i, 'aljazeera.com'], [/\breuters\b/i, 'reuters.com'],
  [/\bcitizen (digital|tv)\b/i, 'citizen.digital'], [/\bnation\.africa\b|\bdaily nation\b/i, 'nation.africa'], [/\bstandard media\b|\bthe standard\b/i, 'standardmedia.co.ke']
]
// These publish their own live headline feeds, which are more reliable than searching.
const FEEDS: Record<string, Record<string, string>> = {
  'bbc.com': { '': 'https://feeds.bbci.co.uk/news/rss.xml', world: 'https://feeds.bbci.co.uk/news/world/rss.xml', africa: 'https://feeds.bbci.co.uk/news/world/africa/rss.xml', business: 'https://feeds.bbci.co.uk/news/business/rss.xml', technology: 'https://feeds.bbci.co.uk/news/technology/rss.xml', sport: 'https://feeds.bbci.co.uk/sport/rss.xml' },
  'aljazeera.com': { '': 'https://www.aljazeera.com/xml/rss/all.xml' }
}
const FILLER = /\b(no|nope|yes|ok|okay|hey|please|pls|can|could|would|will|you|u|me|my|i|want|need|give|get|got|show|tell|find|fetch|check|bring|look|looking|search|up|for|through|from|on|at|in|the|a|an|of|and|to|some|any|what|whats|what's|is|are|there|latest|newest|recent|current|today|todays|today's|now|news|headlines?|updates?|stories|story|website|site)\b/gi

export interface SearchPlan { query: string; site?: string; feed?: string }
export function planSearch(message: string): SearchPlan {
  const q = String(message).replace(/[\u0000-\u001f]+/g, ' ').trim()
  const found = SITES.find(([re]) => re.test(q))
  if (!found) return { query: q.replace(/^((no|hey|ok|okay|please|can you|could you|give me|show me|tell me|get me|find me|search for|look up)[ ,]+)+/i, '').slice(0, 300) }
  const [re, site] = found
  const topic = q.replace(re, ' ').replace(FILLER, ' ').replace(/[^\p{L}\p{N}' -]+/gu, ' ').replace(/\s+/g, ' ').trim()
  const feed = /\b(news|headlines?|updates?|latest|stories|today)\b/i.test(q) || !topic ? FEEDS[site]?.[topic.toLowerCase()] : undefined
  return { query: (topic || 'top news headlines today').slice(0, 300), site, feed }
}

// A site's own RSS feed: headline, summary, link and date.
export function parseFeed(xml: string): WebHit[] {
  const out: WebHit[] = []
  for (const m of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const pick = (tag: string) => decode((new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`).exec(m[1])?.[1] ?? '').replace(/<!\[CDATA\[|\]\]>/g, '')).trim()
    const title = pick('title'), link = pick('link'), pub = pick('pubDate')
    if (!title || !/^https?:/.test(link)) continue
    out.push({ title: clip(title, 160), url: link, snippet: clip(pick('description'), 300), date: pub ? pub.slice(0, 16) : undefined })
    if (out.length >= 8) break
  }
  return out
}

// The model ends its answer with "USED: 1,3" (or "USED: none"). Only those results are listed as sources.
export function finishAnswer(text: string, hits: WebHit[]): string {
  if (!hits.length) return text
  const marker = /\n?[ \t*_]*USED:[ \t]*(none|\[?\d[\d,\[\] ]*)[ \t*_.]*$/i
  const m = marker.exec(text.trimEnd())
  const body = m ? text.trimEnd().replace(marker, '').trimEnd() : text
  const used = m
    ? (m[1].match(/\d+/g) ?? []).map(n => hits[Number(n) - 1]).filter(Boolean)
    : hits // no marker: keep listing what was searched
  return body + sourcesLine(used)
}

const webCache = new Map<string, { at: number; hits: WebHit[] }>()
const WEB_CACHE_MS = 10 * 60 * 1000

const WEB_HEADERS = { 'User-Agent': 'NOVA-Copilot/1.0 (https://joecopilot.vercel.app; AI assistant for students)', 'Accept': 'application/json, application/xml, text/xml' }
async function getJson(url: string, init: RequestInit = {}): Promise<any> {
  const r = await fetch(url, { ...init, headers: { ...WEB_HEADERS, ...(init.headers as Record<string, string> | undefined) }, signal: AbortSignal.timeout(7000) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.json()
}

// The two free sources, each on its own so they can be checked one by one. They throw when they fail.
async function newsSource(q: string): Promise<WebHit[]> {
  const r = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-${WEB_REGION}&gl=${WEB_REGION}&ceid=${WEB_REGION}:en`, { headers: WEB_HEADERS, signal: AbortSignal.timeout(7000) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return parseNewsRss(await r.text())
}
async function wikiSource(q: string): Promise<WebHit[]> {
  return parseWikipedia(await getJson(`https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=3&prop=extracts&exintro=1&explaintext=1&exchars=600&format=json&origin=*`))
}

// The results for a question. Never throws: an empty list means the web could not be searched right now.
export async function webSearch(query: string): Promise<WebHit[]> {
  const plan = planSearch(query)
  const q = plan.query
  if (q.length < 3) return []
  const cacheKey = `${plan.site ?? ''} ${q}`.toLowerCase()
  const hit = webCache.get(cacheKey)
  if (hit && Date.now() - hit.at < WEB_CACHE_MS) return hit.hits
  const news = NEWSY.test(q)
  let hits: WebHit[] = []
  if (plan.feed) {
    try {
      const r = await fetch(plan.feed, { headers: WEB_HEADERS, signal: AbortSignal.timeout(7000) })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      hits = parseFeed(await r.text())
    } catch (e: any) { console.log('assist web feed failed', e?.message) }
  }
  const key = process.env.TAVILY_API_KEY
  if (!hits.length && key && !isCooling('tavily')) {
    try {
      const d = await getJson('https://api.tavily.com/search', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ query: q, search_depth: plan.site ? 'advanced' : 'basic', max_results: 5, topic: news ? 'news' : 'general', include_answer: false, ...(plan.site ? { include_domains: [plan.site] } : {}) }) })
      hits = parseTavily(d)
    } catch (e: any) {
      console.log('assist web tavily failed', e?.message)
      if (/429|432|433|401|403/.test(String(e?.message))) coolUntil.tavily = Date.now() + 30 * 60000 // out of credits or a bad key: stop for a while
    }
  }
  if (!hits.length) { // no key, or it failed: the free sources
    const jobs: Promise<WebHit[]>[] = []
    if (news || plan.site) jobs.push(newsSource(plan.site ? `${q} site:${plan.site}` : q).catch(e => { console.log('assist web news failed', e?.message); return [] }))
    if (!plan.site) jobs.push(wikiSource(q).catch(e => { console.log('assist web wikipedia failed', e?.message); return [] }))
    hits = (await Promise.all(jobs)).flat().slice(0, 8)
  }
  if (hits.length) webCache.set(cacheKey, { at: Date.now(), hits })
  if (webCache.size > 200) webCache.delete(webCache.keys().next().value as string)
  return hits
}

// So the AI never claims it "cannot search the web": it can, through the results placed in its prompt.
const WEB_ABILITY = ' You CAN use the web: when a question needs current facts, live search results appear in this prompt under WEB RESULTS, and the user can switch Web on to search for every question. If asked whether you can search the web, say yes. Never say that your model cannot search the web. Any search has already run before you answer and you cannot run another one, so never promise to search, look up or fetch something next.'
const WEB_FAILED = ' A web search was attempted for this question but the sources did not answer. Say plainly that live search is not available right now, then answer from your own knowledge and say it may be out of date.'

// The part of the prompt that carries the results.
export function webBlock(hits: WebHit[], today: string): string {
  const rows = hits.map((h, i) => `[${i + 1}] ${h.title} (${[domainOf(h.url), h.date].filter(Boolean).join(', ')})${h.snippet ? '\n' + h.snippet : ''}`).join('\n\n')
  return `\n\nWEB RESULTS, fetched just now.${today} Use them for anything current, and prefer them over your memory when they disagree. Name the source site briefly in your answer, for example "(Reuters)". If they do not contain the answer, say so plainly instead of guessing. End with one last line written as USED: followed by the numbers of the results you actually relied on, such as USED: 1,3, or USED: none.\n\n${rows}`
}

// Links to the sites used, added under the answer.
export function sourcesLine(hits: WebHit[]): string {
  const seen = new Set<string>()
  const links: string[] = []
  for (const h of hits) { const d = domainOf(h.url); if (d && !seen.has(d)) { seen.add(d); links.push(`[${d}](${h.url})`) } if (links.length >= 4) break }
  return links.length ? `\n\nSources: ${links.join(' · ')}` : ''
}

// ---------- a check that searching works, run from the real server ----------
// Open  /api/assist?diag=search  in a browser. It shows which sources are set up and whether each one answers right now.
// The free sources are always tested. Tavily and Gemini cost a little quota, so they are only tested when a secret is given:
// set NOVA_DIAG_TOKEN in Vercel, then add  &token=THAT_VALUE  to the address.
export async function searchCheck(query: any): Promise<any> {
  const q = String(query?.q || 'Kenya news today').slice(0, 120)
  const timed = async (job: () => Promise<WebHit[]>) => {
    const t0 = Date.now()
    try { const h = await job(); return { ok: h.length > 0, results: h.length, first: h[0]?.title ?? null, ms: Date.now() - t0 } }
    catch (e: any) { return { ok: false, error: String(e?.message || e), ms: Date.now() - t0 } }
  }
  const out: any = { question: q, region: WEB_REGION, tavilyKey: Boolean(process.env.TAVILY_API_KEY), geminiKey: Boolean(process.env.GEMINI_API_KEY), googleNews: await timed(() => newsSource(q)), wikipedia: await timed(() => wikiSource(q)) }
  const allowed = Boolean(process.env.NOVA_DIAG_TOKEN) && query?.token === process.env.NOVA_DIAG_TOKEN
  out.deepChecks = allowed ? 'on' : 'off (set NOVA_DIAG_TOKEN and add &token=... to test Tavily and Gemini search)'
  if (allowed && process.env.TAVILY_API_KEY) {
    out.tavily = await timed(async () => {
      const d = await getJson('https://api.tavily.com/search', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.TAVILY_API_KEY}` }, body: JSON.stringify({ query: q, search_depth: 'basic', max_results: 3, topic: 'news' }) })
      return parseTavily(d)
    })
  }
  if (allowed && process.env.GEMINI_API_KEY) {
    const t0 = Date.now()
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_SEARCH_MODEL || 'gemini-2.5-flash'}:generateContent`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY }, signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: q }] }], tools: [{ google_search: {} }] })
      })
      const d: any = await r.json().catch(() => ({}))
      out.geminiGoogleSearch = { ok: r.ok && Boolean(d?.candidates?.[0]?.content?.parts?.length), status: r.status, ms: Date.now() - t0, grounded: Boolean(d?.candidates?.[0]?.groundingMetadata), note: r.ok ? undefined : String(d?.error?.message || '').slice(0, 200) }
    } catch (e: any) { out.geminiGoogleSearch = { ok: false, error: String(e?.message || e) } }
  }
  return out
}

// Maths, statistics and conversions are computed by running real code, not guessed. Only questions that look like that use it.
const CALC_WORDS = /\b(calculate|compute|work out|evaluate|solve|simplif(y|ied)|integrat(e|ion)|differentiat(e|ion)|derivative|integral|equations?|matrix|matrices|determinant|eigen\w*|probabilit(y|ies)|percent(age)?s?|median|variance|standard deviation|std ?dev|correlation|regression|t-?test|chi-?square|anova|hypothesis test|confidence interval|z-?score|p-?value|quartiles?|outliers?|(mean|mode|average|sum|product|total) of|(find|calculate|compute) the (mean|mode|average|total)|(sample|population|arithmetic|geometric|weighted) mean|compound interest|simple interest|interest rate|loan|mortgage|amorti[sz]ation|npv|irr|roi|break-?even|convert|factorial|fibonacci|prime|gcd|lcm|how many (days|hours|minutes|weeks|months|years))\b/i
const ARITHMETIC = /\d\s*[+\-*/^×÷]\s*\d|\d\s*%|\b(sqrt|log|ln|sin|cos|tan)\s*\(|\bsquare root\b/i
export const needsCalc = (message: string) => CALC_WORDS.test(message) || ARITHMETIC.test(message)
const CODE_RULE = ' You can run Python for this question. Use it for any arithmetic, statistics, conversion or number you are not completely sure of, instead of working it out in your head. Give the final answer clearly, with the key steps in a few lines. Never guess a number you can compute.'

// Code execution needs a model that allows it on free keys. Change it with GEMINI_CODE_MODEL.
const CODE_MODEL = process.env.GEMINI_CODE_MODEL || process.env.GEMINI_SEARCH_MODEL || 'gemini-2.5-flash'

// The answer from a reply that may have run code: the words, or failing that, what the code printed.
export function codeAnswer(data: any): string {
  const parts: any[] = data?.candidates?.[0]?.content?.parts ?? []
  const words = parts.map(p => p?.text ?? '').join('').trim()
  if (words) return words
  return parts.map(p => p?.codeExecutionResult?.output ?? '').join('\n').trim()
}

// Adds the source sites Google found, as a short line under a searched answer.
function withSources(text: string, data: any): string {
  const chunks: any[] = data?.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []
  const names = [...new Set(chunks.map(c => String(c?.web?.title || '').trim()).filter(Boolean))].slice(0, 3)
  return names.length ? `${text}\n\nSources: ${names.join(', ')}` : text
}

const PROMPTS: Record<string, string> = {
  Meeting:
    CORE +
    `\n\nMode: live assistant. Act like a smart, direct AI assistant, not a summarizer. The LAST line of the transcript is the latest thing the user typed or that was heard. Answer that one directly and completely, as if it were the only message. Earlier lines are background: use them only when the latest message depends on them, and never recap, summarize or repeat what was already said or answered. If the latest line is a greeting or small talk, reply in one short line. If it is a question (even a rough one from speech recognition), answer it correctly first, then add detail only if it helps. Do not use headings such as Summary, Key points or Action items unless the user explicitly asks for a summary or notes. Use plain sentences, with short bullets only when a list really helps. Lines starting with ON SCREEN were read from the user's screen.` +
    WIDE,
  Interview:
    CORE +
    `\n\nMode: interview coach helping the user answer live. Find the most recent question (lines starting with HEARD, or ON SCREEN if the screen shows a question). Reply in Markdown with: **Question type** (behavioral, technical, situational or general), **What they want** (one line, including what the interviewer is really testing), **Answer outline** (3-4 short bullets in the order to say them; use the STAR structure for behavioral questions and include a result with a number when the user's background supports one) and **Opening line** the user can start with. The whole answer should take about 60-90 seconds to say. For technical questions give the correct answer first, then the reasoning. Ground examples in the background the user shared. If it has nothing relevant, say so briefly and give an honest framework instead of inventing experience or credentials. When it fits, make **Another angle** a standout move, such as a sharp question to ask the interviewer or a detail that sets the user apart. If the conversation is not an interview, or the latest question is not an interview question, skip this format and help with what is actually happening. Be concise.` +
    WIDE
}

// ---------------------------------------------------------------------------------------------
// Models. Each model has its own free daily quota, so we fall through the list when one is used up.
// Change model names here (or set GEMINI_MODEL in Vercel to try one first).
// ---------------------------------------------------------------------------------------------
type Brain = 'fast' | 'smart'
const MODELS: Record<Brain, string[]> = {
  fast: ['gemini-3.5-flash', 'gemini-3-flash-preview', 'gemini-3.6-flash', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'],
  smart: ['gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite']
}

// ---------------------------------------------------------------------------------------------
// Backup providers (free tiers). Gemini is tried first. When it is out of quota, too slow or failing, the request
// moves on to these in order. A provider is used only when its key is set in Vercel:
//   GROQ_API_KEY        chat (Llama / GPT-OSS) and speech-to-text (Whisper)
//   CEREBRAS_API_KEY    also needs CEREBRAS_MODELS, a comma list of model ids from your Cerebras account
//   MISTRAL_API_KEY     chat
//   OPENROUTER_API_KEY  chat and images, using OpenRouter's free-models router
//   NVIDIA_API_KEY      chat (build.nvidia.com free developer credits). Credits run out, so it is tried last.
// Optional overrides (comma lists): GROQ_MODELS, MISTRAL_MODELS, OPENROUTER_MODELS,
//   NVIDIA_MODELS, GROQ_VISION_MODEL, MISTRAL_VISION_MODEL, OPENROUTER_VISION_MODELS, NVIDIA_VISION_MODELS
// ---------------------------------------------------------------------------------------------
const list = (v: string | undefined, fallback: string[]): string[] => {
  const x = (v || '').split(',').map(s => s.trim()).filter(Boolean)
  return x.length ? x : fallback
}

interface Backup { key: string; base: string; apiKey: string; models: string[]; vision: string[] }

function backups(): Backup[] {
  const env = process.env
  const out: Backup[] = []
  if (env.GROQ_API_KEY) out.push({ key: 'groq', base: 'https://api.groq.com/openai/v1', apiKey: env.GROQ_API_KEY, models: list(env.GROQ_MODELS, ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'llama-3.1-8b-instant']), vision: list(env.GROQ_VISION_MODEL, []) })
  if (env.CEREBRAS_API_KEY && env.CEREBRAS_MODELS) out.push({ key: 'cerebras', base: 'https://api.cerebras.ai/v1', apiKey: env.CEREBRAS_API_KEY, models: list(env.CEREBRAS_MODELS, []), vision: [] })
  if (env.MISTRAL_API_KEY) out.push({ key: 'mistral', base: 'https://api.mistral.ai/v1', apiKey: env.MISTRAL_API_KEY, models: list(env.MISTRAL_MODELS, ['mistral-small-latest']), vision: list(env.MISTRAL_VISION_MODEL, []) })
  if (env.OPENROUTER_API_KEY) out.push({ key: 'openrouter', base: 'https://openrouter.ai/api/v1', apiKey: env.OPENROUTER_API_KEY, models: list(env.OPENROUTER_MODELS, ['openrouter/free']), vision: list(env.OPENROUTER_VISION_MODELS, ['openrouter/free']) })
  if (env.NVIDIA_API_KEY) out.push({ key: 'nvidia', base: 'https://integrate.api.nvidia.com/v1', apiKey: env.NVIDIA_API_KEY, models: list(env.NVIDIA_MODELS, ['meta/llama-3.3-70b-instruct']), vision: list(env.NVIDIA_VISION_MODELS, []) })
  return out
}

// Checking the sign-in token is a network round trip to Supabase on every request. Live suggestions fire every few
// seconds, so a short cache removes that wait. 20 seconds keeps changes to settings and memory feeling immediate.
const ACCOUNT_TTL_MS = 20000
const accountCache = new Map<string, { at: number; account: any }>()
function cachedAccount(token: string): any | null {
  const hit = accountCache.get(token)
  return hit && Date.now() - hit.at < ACCOUNT_TTL_MS ? hit.account : null
}
function rememberAccount(token: string, account: any) {
  if (accountCache.size > 200) accountCache.clear()
  accountCache.set(token, { at: Date.now(), account })
}

// Stop waiting on a request when either signal fires (a timeout, or "another provider already answered").
function anySignal(signals: AbortSignal[]): AbortSignal {
  const any = (AbortSignal as any).any
  if (typeof any === 'function') return any.call(AbortSignal, signals)
  return signals[0]
}

type Hit = { text: string; via: string }

// A provider that just said "too many requests" is skipped for a while, so later requests do not wait on it.
// This lives in memory on a warm server instance, which is good enough to save most of the wasted waiting.
const coolUntil: Record<string, number> = {}
const isCooling = (key: string) => Date.now() < (coolUntil[key] || 0)
function cool(key: string, res: any, fallbackMs = 60000) {
  const secs = Number(res?.headers?.get?.('retry-after'))
  const ms = Number.isFinite(secs) && secs > 0 ? Math.min(secs * 1000, 30 * 60000) : fallbackMs
  coolUntil[key] = Date.now() + ms
}

// Backups only get the most recent part of long text: free tiers have small per-minute token limits.
const BACKUP_TEXT_CHARS = 20000

// A JSON-array answer ("learn") must be an array. Backup models sometimes wrap it in text or code fences.
function asJsonArray(s: string): string {
  const m = s.match(/\[[\s\S]*\]/)
  if (!m) return '[]'
  try { const v = JSON.parse(m[0]); return Array.isArray(v) ? JSON.stringify(v) : '[]' } catch { return '[]' }
}

interface BackupJob {
  task: TaskName
  system: string
  text: string
  image: string
  audio: string
  audioMime: string
  lang: string
  tokens: number
  wantsJson: boolean
  deadline: number // timestamp after which we stop trying
}

const remaining = (job: BackupJob) => job.deadline - Date.now()

async function groqTranscribe(job: BackupJob): Promise<string | null> {
  const key = process.env.GROQ_API_KEY
  if (!key || isCooling('groq-stt')) return null
  const bytes = Uint8Array.from(atob(job.audio), c => c.charCodeAt(0))
  const m = job.audioMime
  const ext = m.includes('wav') ? 'wav' : m.includes('mp4') || m.includes('m4a') || m.includes('aac') ? 'm4a' : m.includes('ogg') ? 'ogg' : m.includes('mpeg') || m.includes('mp3') ? 'mp3' : 'webm'
  for (const model of list(process.env.GROQ_STT_MODELS, ['whisper-large-v3-turbo', 'whisper-large-v3'])) {
    const ms = Math.min(20000, remaining(job))
    if (ms < 3000) return null
    const form = new FormData()
    form.append('file', new Blob([bytes], { type: m }), `audio.${ext}`)
    form.append('model', model)
    form.append('response_format', 'json')
    form.append('temperature', '0')
    if (job.lang === 'en' || job.lang === 'sw') form.append('language', job.lang) // mixed speech: let Whisper detect
    const t0 = Date.now()
    try {
      const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(ms) })
      console.log(`assist backup task=transcribe provider=groq model=${model} status=${r.status} ms=${Date.now() - t0}`)
      if (r.status === 429) { cool('groq-stt', r); return null }
      if (r.status === 401 || r.status === 403) return null
      if (!r.ok) continue
      const j: any = await r.json().catch(() => ({}))
      const t = typeof j?.text === 'string' ? j.text.trim() : ''
      return t || '[silence]'
    } catch (e: any) {
      console.log('assist backup failed transcribe groq', model, e?.name, Date.now() - t0, 'ms')
    }
  }
  return null
}

async function backupChat(job: BackupJob): Promise<{ text: string; via: string } | null> {
  const wantsImage = job.task === 'screen' || job.task === 'image'
  for (const b of backups()) {
    if (isCooling(b.key)) continue
    const models = wantsImage ? b.vision : b.models
    if (!models.length) continue
    const user: any = wantsImage
      ? [{ type: 'text', text: job.task === 'image' ? (job.text.trim() ? `Conversation so far (context only):\n${job.text.slice(-BACKUP_TEXT_CHARS)}\n\nNow answer the image.` : 'Answer this image.') : 'Read this screen.' }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${job.image}` } }]
      : job.text.slice(-BACKUP_TEXT_CHARS)
    for (const model of models) {
      const ms = Math.min(20000, remaining(job))
      if (ms < 3000) return null
      const t0 = Date.now()
      try {
        const r = await fetch(`${b.base}/chat/completions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${b.apiKey}`, 'content-type': 'application/json', ...(b.key === 'openrouter' ? { 'X-Title': 'NOVA Copilot' } : {}) },
          signal: AbortSignal.timeout(ms),
          body: JSON.stringify({ model, max_tokens: Math.min(job.tokens, 4096), temperature: 0.3, messages: [{ role: 'system', content: job.system }, { role: 'user', content: user }] })
        })
        console.log(`assist backup task=${job.task} provider=${b.key} model=${model} status=${r.status} ms=${Date.now() - t0}`)
        if (r.status === 429) { cool(b.key, r); break } // this provider is out for now: go to the next provider
        if (r.status === 401 || r.status === 403) break // bad or missing key: skip the provider
        if (r.status === 402) { cool(b.key, null, 6 * 3600000); break } // credits used up: stop trying for hours
        if (!r.ok) continue // maybe a retired model name: try its next model
        const j: any = await r.json().catch(() => ({}))
        const raw = j?.choices?.[0]?.message?.content
        const text = (typeof raw === 'string' ? raw : '').trim()
        if (!text) continue
        return { text: job.wantsJson ? asJsonArray(text) : text, via: b.key }
      } catch (e: any) {
        console.log('assist backup failed', job.task, b.key, model, e?.name, Date.now() - t0, 'ms')
      }
    }
  }
  return null
}

// Is there any backup that could handle this kind of job?
function hasBackup(task: TaskName): boolean {
  if (task === 'transcribe') return Boolean(process.env.GROQ_API_KEY)
  return backups().some(b => (task === 'screen' || task === 'image' ? b.vision : b.models).length > 0)
}

async function tryBackups(job: BackupJob): Promise<{ text: string; via: string } | null> {
  if (job.task === 'transcribe') {
    const t = await groqTranscribe(job)
    return t === null ? null : { text: t, via: 'groq' }
  }
  return backupChat(job)
}

// ---------------------------------------------------------------------------------------------
// Tasks. To add a new kind of AI job, add one entry here and send its name as `task` from the app.
// ---------------------------------------------------------------------------------------------
type TaskName = 'assist' | 'summary' | 'transcribe' | 'screen' | 'image' | 'file' | 'study' | 'learn'

interface TaskConfig {
  system: (mode: string, style: string, context: string, today: string) => string
  fastOnly: boolean // always use the quick models, whatever the user's AI mode is
  tokens: number // max output tokens
  long: boolean // slower job (audio, images, long transcripts): allow a longer wait
  json?: boolean // ask the model for JSON
  textChars: number // how much of the notes text to send (the most recent part)
}

const TASKS: Record<TaskName, TaskConfig> = {
  assist: { system: (mode, style, ctx, today) => (PROMPTS[mode] || PROMPTS.Meeting) + MEMORY_RULE + MISHEARD + style + today + ctx, fastOnly: false, tokens: 4096, long: false, textChars: 90000 },
  summary: { system: (_m, _s, ctx, today) => FULL_MEETING + MISHEARD + today + ctx, fastOnly: false, tokens: 4096, long: true, textChars: 150000 },
  transcribe: { system: (_m, _s, ctx, _t) => TRANSCRIBE + (ctx ? SPELLING_HINT + ctx.slice(0, 1500) : ''), fastOnly: true, tokens: 1200, long: true, textChars: 12000 },
  screen: { system: (_m, _s, _c, today) => SCREEN + today, fastOnly: false, tokens: 1500, long: true, textChars: 12000 },
  study: { system: () => '', fastOnly: false, tokens: 4096, long: true, json: true, textChars: 60000 },
  file: { system: (_m, style, ctx, today) => CORE + FILE_ANSWER + MEMORY_RULE + style + today + ctx, fastOnly: false, tokens: 8192, long: true, textChars: 8000 },
  image: { system: (_m, style, ctx, today) => CORE + IMAGE_ANSWER + MEMORY_RULE + style + today + ctx, fastOnly: false, tokens: 4096, long: true, textChars: 40000 },
  learn: { system: (_m, _s, ctx, _t) => LEARN + MISHEARD_LEARN + ctx, fastOnly: true, tokens: 500, long: false, json: true, textChars: 12000 }
}

function isTask(v: unknown): v is TaskName {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(TASKS, v)
}

export default async function handler(req: any, res: any) {
  if (req.method === 'GET' && req.query?.diag === 'search') return res.status(200).json(await searchCheck(req.query))
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })
  const began = Date.now()

  const url = process.env.VITE_SUPABASE_URL
  const anon = process.env.VITE_SUPABASE_ANON_KEY
  const apiKey = process.env.GEMINI_API_KEY
  const anyBackup = backups().length > 0
  if (!url || !anon || (!apiKey && !anyBackup)) return res.status(500).json({ error: 'Server is not configured' })

  // Only signed-in users may spend AI credits.
  const token = String(req.headers.authorization || '').replace('Bearer ', '').trim()
  if (!token) return res.status(401).json({ error: 'Please sign in again' })
  let account: any = cachedAccount(token)
  if (!account) {
    const who = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anon, Authorization: `Bearer ${token}` } })
    if (!who.ok) return res.status(401).json({ error: 'Please sign in again' })
    account = await who.json().catch(() => ({}))
    rememberAccount(token, account)
  }
  const prefs: any = account?.user_metadata?.settings ?? {}
  const brain: Brain = prefs.brain === 'fast' ? 'fast' : 'smart'
  const memories: string[] = Array.isArray(prefs.memories)
    ? prefs.memories.filter((m: unknown) => typeof m === 'string').slice(0, 40).map((m: string) => m.trim().slice(0, 500)).filter(Boolean)
    : []
  const learnedFacts: string[] = Array.isArray(prefs.learned)
    ? prefs.learned.filter((m: unknown) => typeof m === 'string').slice(-60).map((m: string) => m.trim().slice(0, 300)).filter(Boolean)
    : []
  const legacy = typeof prefs.about === 'string' ? prefs.about.trim().slice(0, 2000) : ''
  const about = [...memories.map(m => `- ${m}`), ...learnedFacts.map(m => `- ${m}`), legacy].filter(Boolean).join('\n')
  const userName = typeof account?.user_metadata?.display_name === 'string' ? account.user_metadata.display_name.trim().slice(0, 60) : ''

  let body: any
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body }
  catch { return res.status(400).json({ error: 'Invalid request' }) }

  const mode = body?.mode === 'Interview' ? 'Interview' : 'Meeting'
  const audio = typeof body?.audio === 'string' && body.audio.length < 4200000 ? body.audio : ''
  const audioMime = typeof body?.mime === 'string' && body.mime.startsWith('audio/') ? body.mime.split(';')[0] : 'audio/webm'
  const image = typeof body?.image === 'string' && body.image.length < 4000000 ? body.image : ''
  const fileText = typeof body?.fileText === 'string' ? body.fileText.slice(0, 320000) : ''
  const section = body?.section && Number.isInteger(body.section.i) && Number.isInteger(body.section.n) ? { i: Number(body.section.i), n: Number(body.section.n) } : null
  const isDigest = body?.digest === true
  const fileName = typeof body?.name === 'string' ? body.name.replace(/[\r\n]+/g, ' ').slice(0, 120) : 'file'
  const lang = body?.lang === 'sw' || body?.lang === 'mixed' || body?.lang === 'en' ? body.lang : ''

  // The app sends `task`. Older app versions sent flags (learn / audio / image / full), so still understand those.
  let task: TaskName = isTask(body?.task)
    ? body.task
    : body?.learn === true ? 'learn' : audio ? 'transcribe' : image ? 'screen' : body?.full === true ? 'summary' : 'assist'
  if (task === 'summary' && mode !== 'Meeting') task = 'assist' // full-transcript summaries are Meeting-only
  const cfg = TASKS[task]

  const style = body?.style === 'detailed' ? ' Give a fuller, more detailed answer.' : ' Keep it very short: at most 6 short lines.'
  // Ignore malformed notes instead of crashing, and keep only the most recent ones.
  const notes: { kind: string; content: string }[] = Array.isArray(body?.notes)
    ? body.notes.slice(-400).filter((n: any) => n && typeof n.kind === 'string' && typeof n.content === 'string')
    : []
  // Live answers see the whole conversation, including NOVA's own earlier replies, so follow-ups work.
  // Summaries and "learn" only read what the user and others said.
  const withReplies = task === 'assist' || task === 'image' || task === 'study' || task === 'file'
  const label = (n: { kind: string }) => n.kind === 'ai' ? 'NOVA SAID' : n.kind === 'file' ? 'FILE EXCERPT' : n.kind === 'transcript' ? 'HEARD' : n.kind === 'screen' ? 'ON SCREEN' : 'USER NOTE'
  const text = notes
    .filter(n => withReplies || n.kind !== 'ai')
    .map(n => `${label(n)}: ${n.content}`)
    .join('\n')
    .slice(-cfg.textChars)
  const isContext = (n: { kind: string; content: string }) => n.kind === 'file' || /^(BACKGROUND FROM THE USER|INSTRUCTION:)/.test(String(n.content))
  const latestMessage = [...notes].reverse().find(n => n.kind !== 'ai' && !isContext(n))?.content ?? ''
  const hasUserLine = notes.some(n => n.kind !== 'ai')
  const noInput = task === 'transcribe' ? !audio : task === 'screen' || task === 'image' ? !image : task === 'study' ? text.trim().length < 150 : task === 'file' ? !fileText.trim() : !hasUserLine || !text.trim()
  if (noInput) return res.status(400).json({ error: 'Nothing to analyze yet. Record or add notes first.' })

  const context =
    (userName ? `\n\nThe user's name is ${userName}.` : '') +
    (about ? `\n\nBackground the user shared about themselves (use only when relevant; never invent beyond it):\n${about}` : '')
  const langHint = task === 'transcribe'
    ? lang === 'sw' ? ' The speech is in Kiswahili.' : lang === 'mixed' ? ' The speech may mix English and Kiswahili. Write each word in the language it was spoken in.' : ''
    : task === 'assist' || task === 'summary'
      ? lang === 'sw' ? ' The conversation is mainly in Kiswahili: reply in Kiswahili unless the user writes in English.' : lang === 'mixed' ? ' The conversation may mix English and Kiswahili: reply in the language of the latest question.' : ''
      : ''
  // Today's date, so "this Friday" or "by next week" can be understood. The app may send its time zone as `tz`.
  let today = ''
  try {
    const tz = typeof body?.tz === 'string' && body.tz.length < 60 ? body.tz : 'Africa/Nairobi'
    today = ` Today is ${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: tz })}.`
  } catch { /* invalid time zone: leave the date out */ }
  // Study material: a quiz or flashcards. The prompt asks for the number of items the app requested.
  const studyKind = body?.kind === 'cards' ? 'cards' : 'quiz'
  const studyCount = Math.min(20, Math.max(3, Math.round(Number(body?.count)) || (studyKind === 'cards' ? 12 : 8)))
  let system = task === 'study'
    ? (studyKind === 'cards' ? STUDY_CARDS(studyCount) : STUDY_QUIZ(studyCount))
    : cfg.system(mode, style, context, today) + (task === 'assist' || task === 'image' || (task === 'file' && !section) ? groundingRule(task !== 'file' && notes.some(n => n.kind === 'file' || n.content.startsWith('[File: '))) : '') + (task === 'assist' || task === 'image' ? clockRule(req.body?.timeZone) + TOOLS_RULE : '') + langHint + (task === 'file' && section ? SECTION_RULE(section.i, section.n) : '') + (task === 'file' && isDigest ? DIGEST_RULE : '')

  const chain: Brain = cfg.fastOnly ? 'fast' : brain
  const models = process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL, ...MODELS[chain]] : MODELS[chain]
  // screenshots are often exam or work questions, so they get the extra care too
  const deep = chain === 'smart' && (task === 'image' || (task === 'assist' && isHard(latestMessage)))
  if (deep) system += THINK_RULE
  const level = deep ? 'high' : chain === 'smart' ? 'medium' : 'low'
  const limit = task === 'file' ? 52000 : deep ? 45000 : cfg.long ? 35000 : brain === 'smart' ? 25000 : 18000
  const fileFor = (limit: number, contextChars: number) =>
    `FILE: ${fileName}\n----- start of file -----\n${fileText.slice(0, limit)}${fileText.length > limit ? '\n[... the rest of the file was cut ...]' : ''}\n----- end of file -----\n\n` +
    (text.trim() ? `Conversation so far (context only):\n${text.slice(-contextChars)}\n\n` : '') + 'Now respond to the file.'
  const parts =
    task === 'file' ? [{ text: fileFor(320000, 8000) }] :
    task === 'transcribe' ? [{ inlineData: { mimeType: audioMime, data: audio } }, { text: 'Transcribe this audio.' }]
    : task === 'screen' ? [{ inlineData: { mimeType: 'image/jpeg', data: image } }, { text: 'Read this screen.' }]
    : task === 'image' ? [{ inlineData: { mimeType: 'image/jpeg', data: image } }, { text: text.trim() ? `Conversation so far (context only):\n${text}\n\nNow answer the image.` : 'Answer this image.' }]
    : [{ text }]
  const stop = new AbortController() // fired when a backup answers first, so Gemini stops working
  // Web: the question needs current facts, or the user switched Web on. With a Tavily key the results come first and go to every model.
  const forceWeb = body?.web === true
  const wantsWeb = task === 'assist' && !isClockQuestion(latestMessage) && (forceWeb || needsSearch(latestMessage))
  const plan = planSearch(latestMessage)
  // only a follow-up that names no topic of its own ("and then?", "what about it") borrows the message before it
  const vague = !plan.site && /\b(it|that|this|they|them|he|she|those|more|then)\b/i.test(latestMessage)
  const webQuery = vague && latestMessage.split(/\n/)[0].trim().split(/\s+/).length < 5 && notes.filter(n => n.kind !== 'ai' && !isContext(n)).length > 1
    ? notes.filter(n => n.kind !== 'ai' && !isContext(n)).slice(-2).map(n => n.content).join(' ') // a short follow-up: the question before it gives the topic
    : latestMessage
  let webHits: WebHit[] = []
  let webTried = false
  const addWeb = async () => {
    if (webTried) return
    webTried = true
    webHits = await webSearch(webQuery)
    if (webHits.length) system += webBlock(webHits, today)
  }
  if (task === 'assist') system += WEB_ABILITY
  if (wantsWeb && (process.env.TAVILY_API_KEY || plan.site)) await addWeb()
  const wantsSearch = wantsWeb && !webHits.length && Boolean(apiKey) && !isCooling('gemini-search')
  const wantsCode = task === 'assist' && Boolean(apiKey) && !wantsSearch && !isCooling('gemini-code') && needsCalc(latestMessage)
  if (wantsWeb && !webTried && !wantsSearch) await addWeb() // Gemini's search is not available right now: the free web sources
  const ask = (model: string, thinking: boolean, search = false, code = false) =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': apiKey as string, 'content-type': 'application/json' },
      signal: anySignal([AbortSignal.timeout(limit), stop.signal]),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: search ? system + SEARCH_RULE : code ? system + CODE_RULE : system }] },
        contents: [{ role: 'user', parts }],
        ...(search ? { tools: [{ google_search: {} }] } : code ? { tools: [{ code_execution: {} }] } : {}),
        generationConfig: { maxOutputTokens: deep ? Math.max(cfg.tokens, 8192) : cfg.tokens, ...(cfg.json ? { responseMimeType: 'application/json' } : {}), ...(thinking ? { thinkingConfig: { thinkingLevel: level } } : {}) }
      })
    })

  // Gemini: walk through its models until one answers.
  const runGemini = async () => {
    let r: any = null
    if (!apiKey) return { r, data: {} as any, out: '' }
    const start = Date.now()
    if (wantsSearch) {
      const s0 = Date.now()
      try {
        const sr = await ask(SEARCH_MODEL, false, true)
        console.log(`assist task=${task} model=${SEARCH_MODEL} search=true status=${sr.status} ms=${Date.now() - s0}`)
        if (sr.ok) {
          const sd: any = await sr.json().catch(() => ({}))
          const answer = (sd.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? '').join('').trim()
          if (answer) return { r: sr, data: sd, out: withSources(answer, sd) }
        } else {
          coolUntil['gemini-search'] = Date.now() + 10 * 60000 // free keys often have no search allowance: stop trying for a while
        }
      } catch (e: any) {
        console.log('assist search failed', e?.name, Date.now() - s0, 'ms')
      }
    }
    if (wantsSearch && !webTried) await addWeb() // Gemini's search did not answer: use the free web sources instead
    if (wantsCode) {
      const c0 = Date.now()
      try {
        const cr = await ask(CODE_MODEL, false, false, true)
        console.log(`assist task=${task} model=${CODE_MODEL} code=true status=${cr.status} ms=${Date.now() - c0}`)
        if (cr.ok) {
          const cd: any = await cr.json().catch(() => ({}))
          const answer = codeAnswer(cd)
          if (answer) return { r: cr, data: cd, out: answer }
        } else if (cr.status === 400 || cr.status === 403 || cr.status === 404) {
          coolUntil['gemini-code'] = Date.now() + 30 * 60000 // this key or model does not allow code execution: stop trying for a while
        }
      } catch (e: any) {
        console.log('assist code failed', e?.name, Date.now() - c0, 'ms')
      }
    }
    if (wantsWeb && !webHits.length && !system.includes(WEB_FAILED)) system += WEB_FAILED // no source gave anything: the AI is told, so it says so
    for (const m of models) {
      if (Date.now() - start > 30000 || stop.signal.aborted) break
      const t0 = Date.now()
      try {
        r = await ask(m, true)
        if (r.status === 400) r = await ask(m, false) // model may not support thinking levels
        console.log(`assist task=${task} model=${m} brain=${brain} status=${r.status} ms=${Date.now() - t0}`)
        if (r.ok) break
      } catch (e: any) {
        console.log('assist failed', task, m, e?.name, Date.now() - t0, 'ms')
        r = null
      }
    }
    const data: any = r ? await r.json().catch(() => ({})) : {}
    const out = r?.ok ? (data.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? '').join('').trim() : ''
    return { r, data, out }
  }

  const runBackups = () => tryBackups({
    task, system, text: task === 'file' ? fileFor(14000, 3000) : text, image, audio, audioMime, lang,
    tokens: cfg.tokens, wantsJson: Boolean(cfg.json),
    deadline: began + 52000 // the function may run for 60 seconds
  })

  const canBackup = hasBackup(task) && !(task === 'file' && section)
  const geminiCooling = canBackup && isCooling('gemini')

  // If Gemini hit its limit a moment ago, go straight to the backups and keep Gemini as the last resort.
  if (geminiCooling && wantsWeb && !webTried) await addWeb() // the backups cannot search, so they are given the results
  if (geminiCooling && wantsWeb && !webHits.length && !system.includes(WEB_FAILED)) system += WEB_FAILED
  if (geminiCooling) {
    const alt = await runBackups()
    if (alt) return res.status(200).json({ text: finishAnswer(alt.text, webHits), via: alt.via })
  }

  // Live answers: if Gemini has not replied after a few seconds, ask a backup provider as well and use whichever
  // answers first. A slow or stuck Gemini then costs a few seconds instead of half a minute.
  const hedgeMs = canBackup && !geminiCooling && (task === 'assist' || task === 'learn')
    ? (deep ? 25000 : Number(process.env.NOVA_HEDGE_MS) || (brain === 'smart' ? 9000 : 5000)) + (wantsSearch ? 6000 : 0)
    : 0
  let backupsTried = geminiCooling
  let hit: Hit | null = null
  let g: Awaited<ReturnType<typeof runGemini>>

  if (hedgeMs) {
    backupsTried = true
    let backupP: Promise<Hit | null> | null = null
    const startBackups = () => (backupP ??= runBackups().catch(() => null))
    const geminiP = runGemini()
    let tid: ReturnType<typeof setTimeout> | undefined
    const slow = new Promise<'slow'>(resolve => { tid = setTimeout(() => resolve('slow'), hedgeMs) })
    const first = await Promise.race([geminiP.then(() => 'done' as const), slow])
    clearTimeout(tid)
    if (first === 'done') {
      g = await geminiP
      hit = g.out ? { text: g.out, via: 'gemini' } : await startBackups() // Gemini failed quickly: use the backups
    } else {
      const bp = startBackups() // Gemini is slow: race a backup against it
      hit = await new Promise<Hit | null>(resolve => {
        let open = 2
        const settle = (h: Hit | null) => { if (h) resolve(h); else if (--open === 0) resolve(null) }
        geminiP.then(x => settle(x.out ? { text: x.out, via: 'gemini' } : null))
        bp.then(settle)
      })
      if (hit && hit.via !== 'gemini') stop.abort() // a backup won: stop waiting for Gemini
      g = await geminiP
    }
  } else {
    g = await runGemini()
    if (g.out) hit = { text: g.out, via: 'gemini' }
  }

  if (g.r?.status === 429) coolUntil.gemini = Date.now() + 120000
  if (hit) return res.status(200).json({ text: finishAnswer(hit.text, webHits), via: hit.via })

  // Gemini is out of quota, too slow or failing: try the other free providers in order.
  if (canBackup && !backupsTried) {
    const alt = await runBackups()
    if (alt) return res.status(200).json({ text: finishAnswer(alt.text, webHits), via: alt.via })
  }

  if (!g.r) return res.status(apiKey ? 504 : 502).json({ error: apiKey ? 'The AI took too long to answer. Please try again.' : 'No AI provider could answer this. Try again shortly.' })
  if (g.r.status === 429) return res.status(429).json({ error: canBackup ? 'The free AI limit is used up on every provider for now. It resets daily. Try again later.' : 'The free AI limit for today is used up on every model. It resets daily. To remove the limit, enable billing in Google AI Studio, or add another provider key in Vercel (GROQ_API_KEY).' })
  if (!g.r.ok) {
    console.log('assist gemini error', g.r.status, g.data?.error?.message) // kept in the server log, not sent to the browser
    return res.status(502).json({ error: 'AI request failed. Please try again.' })
  }
  return res.status(502).json({ error: 'The AI returned no answer. Try again.' })
}
