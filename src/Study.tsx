import { friendly } from './lib/net'
import { useEffect, useMemo, useState } from 'react'
import { Icon } from './Icons'
import RichText from './RichText'
import { loadCards, loadQuiz, nextQueue, parseCards, parseQuiz, saveStudy, scoreQuiz, shuffle, shuffleQuiz } from './lib/study'
import type { Card, QuizQ } from './lib/study'
import './study.css'

type Kind = 'quiz' | 'cards'
interface Props {
  sessionId: string
  title: string
  generate: (kind: Kind, count: number) => Promise<string>
  onClose: () => void
}

const store: Storage | null = (() => { try { return window.localStorage } catch { return null } })()
const COUNTS: Record<Kind, number[]> = { quiz: [5, 8, 12], cards: [8, 12, 20] }

// Quiz and flashcards made from the notes of one session.
export default function Study({ sessionId, title, generate, onClose }: Props) {
  const [kind, setKind] = useState<Kind>('quiz')
  const [count, setCount] = useState(8)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const saved = useMemo(() => ({ quiz: loadQuiz(store, sessionId), cards: loadCards(store, sessionId) }), [sessionId])

  // quiz run
  const [qs, setQs] = useState<QuizQ[] | null>(null)
  const [qi, setQi] = useState(0)
  const [picks, setPicks] = useState<(number | null)[]>([])
  const [finished, setFinished] = useState(false)

  // flashcard run
  const [deck, setDeck] = useState<Card[] | null>(null)
  const [queue, setQueue] = useState<number[]>([])
  const [flipped, setFlipped] = useState(false)
  const [gotCount, setGotCount] = useState(0)

  useEffect(() => { setCount(COUNTS[kind][1]) }, [kind])

  function startQuiz(list: QuizQ[]) { setQs(shuffleQuiz(list)); setQi(0); setPicks(list.map(() => null)); setFinished(false) }
  function startCards(list: Card[]) { const d = shuffle(list); setDeck(d); setQueue(d.map((_, i) => i)); setFlipped(false); setGotCount(0) }

  async function make() {
    setBusy(true); setError('')
    try {
      const raw = await generate(kind, count)
      if (kind === 'quiz') {
        const list = parseQuiz(raw)
        if (!list.length) throw new Error('NOVA could not make a quiz from this session yet. Add more notes or try again.')
        saveStudy(store, sessionId, 'quiz', list); startQuiz(list)
      } else {
        const list = parseCards(raw)
        if (!list.length) throw new Error('NOVA could not make flashcards from this session yet. Add more notes or try again.')
        saveStudy(store, sessionId, 'cards', list); startCards(list)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.')
    }
    setBusy(false)
  }

  function leave() { setQs(null); setDeck(null); setFinished(false); setError('') }

  // ---------- quiz ----------
  const quizRunning = kind === 'quiz' && qs
  const q = qs?.[qi]
  const picked = picks[qi] ?? null
  const result = qs && finished ? scoreQuiz(qs, picks) : null

  function pick(i: number) { if (picked === null) setPicks(p => p.map((v, k) => (k === qi ? i : v))) }
  function next() { if (!qs) return; if (qi + 1 >= qs.length) setFinished(true); else setQi(qi + 1) }

  // ---------- flashcards ----------
  const cardsRunning = kind === 'cards' && deck
  const card = deck && queue.length ? deck[queue[0]] : null
  function mark(gotIt: boolean) { setQueue(nextQueue(queue, gotIt)); setFlipped(false); if (gotIt) setGotCount(g => g + 1) }

  return (
    <div className="study-overlay" role="dialog" aria-label="Study tools">
      <div className="study-head">
        <h2>Study · {title}</h2>
        <button className="ghost" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
      </div>

      <div className="study-tabs" role="tablist">
        <button role="tab" aria-selected={kind === 'quiz'} className={kind === 'quiz' ? 'on' : ''} onClick={() => { leave(); setKind('quiz') }}>Quiz</button>
        <button role="tab" aria-selected={kind === 'cards'} className={kind === 'cards' ? 'on' : ''} onClick={() => { leave(); setKind('cards') }}>Flashcards</button>
      </div>

      {error && <div className="study-error">{friendly(error)}</div>}

      {/* ----- set-up screen ----- */}
      {!quizRunning && !cardsRunning && (
        <div className="study-box">
          <p>{kind === 'quiz' ? 'NOVA writes multiple-choice questions from this session, then marks your answers and explains them.' : 'NOVA turns this session into flashcards. Flip each one, then mark it as learned or keep it in the pile.'}</p>
          <div className="study-count">
            <span>How many?</span>
            {COUNTS[kind].map(n => <button key={n} className={n === count ? 'on' : ''} onClick={() => setCount(n)}>{n}</button>)}
          </div>
          <button className="study-primary" disabled={busy} onClick={() => void make()}>{busy ? 'Making it…' : kind === 'quiz' ? 'Make a quiz' : 'Make flashcards'}</button>
          {kind === 'quiz' && saved.quiz.length > 0 && <button className="study-secondary" onClick={() => startQuiz(saved.quiz)}>Repeat my saved quiz ({saved.quiz.length} questions)</button>}
          {kind === 'cards' && saved.cards.length > 0 && <button className="study-secondary" onClick={() => startCards(saved.cards)}>Open my saved flashcards ({saved.cards.length})</button>}
        </div>
      )}

      {/* ----- quiz ----- */}
      {quizRunning && !result && q && (
        <div className="study-box">
          <div className="study-progress"><span style={{ width: `${(qi / qs!.length) * 100}%` }} /></div>
          <div className="study-meta">Question {qi + 1} of {qs!.length}</div>
          <div className="study-q"><RichText text={q.q} /></div>
          <div className="study-options">
            {q.options.map((o, i) => {
              const state = picked === null ? '' : i === q.answer ? 'right' : i === picked ? 'wrong' : 'dim'
              return (
                <button key={i} className={`study-option ${state}`} disabled={picked !== null} onClick={() => pick(i)}>
                  <b>{String.fromCharCode(65 + i)}</b><span><RichText text={o} inline /></span>
                  {state === 'right' && <i><Icon name="check" /></i>}{state === 'wrong' && <i><Icon name="close" /></i>}
                </button>
              )
            })}
          </div>
          {picked !== null && (
            <div className="study-why">
              <strong>{picked === q.answer ? 'Correct.' : 'Not quite.'}</strong>
              {q.why && <RichText text={q.why} />}
              <button className="study-primary" onClick={next}>{qi + 1 >= qs!.length ? 'See my score' : 'Next question'}</button>
            </div>
          )}
        </div>
      )}

      {quizRunning && result && (
        <div className="study-box study-result">
          <div className="study-score">{result.right}<small> / {result.total}</small></div>
          <p>{Math.round((result.right / Math.max(1, result.total)) * 100)}% correct. {result.right === result.total ? 'Perfect. Well done.' : 'Review the ones you missed to lock them in.'}</p>
          {result.wrong.length > 0 && <button className="study-primary" onClick={() => startQuiz(result.wrong)}>Retry the {result.wrong.length} I missed</button>}
          <button className="study-secondary" onClick={() => qs && startQuiz(qs)}>Take the whole quiz again</button>
          <button className="study-secondary" onClick={leave}>Back</button>
        </div>
      )}

      {/* ----- flashcards ----- */}
      {cardsRunning && card && (
        <div className="study-box">
          <div className="study-progress"><span style={{ width: `${(gotCount / deck!.length) * 100}%` }} /></div>
          <div className="study-meta">Learned {gotCount} of {deck!.length} · {queue.length} left</div>
          <button className={`study-card ${flipped ? 'flipped' : ''}`} onClick={() => setFlipped(f => !f)} aria-label="Flip the card">
            <small>{flipped ? 'Answer' : 'Question'} · tap to flip</small>
            <RichText text={flipped ? card.back : card.front} />
          </button>
          <div className="study-actions">
            <button className="study-secondary" disabled={!flipped} onClick={() => mark(false)}>Still learning</button>
            <button className="study-primary" disabled={!flipped} onClick={() => mark(true)}>Got it</button>
          </div>
        </div>
      )}

      {cardsRunning && !card && (
        <div className="study-box study-result">
          <div className="study-score">All {deck!.length}<small> learned</small></div>
          <p>You have been through every card. Come back later to keep them fresh.</p>
          <button className="study-primary" onClick={() => deck && startCards(deck)}>Study them again</button>
          <button className="study-secondary" onClick={leave}>Back</button>
        </div>
      )}
    </div>
  )
}
