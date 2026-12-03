import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  TRIVIA_CATEGORY_LABELS,
  TRIVIA_CONFIG,
  TRIVIA_DIFFICULTY_LABELS,
  TRIVIA_GAME_ID,
  guestNameSchema,
  type TriviaAnswerResponse,
  type TriviaDifficulty,
  type TriviaLeaderboard,
  type TriviaPeriod,
  type TriviaQuestionView,
  type TriviaResult,
  type TriviaRunState,
} from '@sd/shared';
import { Api, ApiError, errorMessage } from '../../lib/api.ts';
import { useAuth } from '../../lib/auth.ts';
import { useTitle } from '../../lib/useTitle.ts';
import { PlaySession } from '../../platform/session.ts';
import { Avatar } from '../../components/brand/Avatar.tsx';
import { DgMark } from '../../components/brand/Logo.tsx';
import { AchievementIcon } from '../../components/platform.tsx';
import { Button, buttonClass, IconArrowLeft, IconArrowRight, IconCheck, IconPlay, IconTrophy, IconX, Spinner, cx } from '../../components/ui.tsx';
import { triviaAudio } from './audio.ts';
import { CategoryIcon, TriviaHeroArt } from './art.tsx';

const KEY_RUN = 'dg.qtd.run';
const KEY_BEST = 'dg.qtd.best';
const KEY_NICK = 'dg.qtd.nick';
const LETTERS = ['A', 'B', 'C', 'D'];
const fmt = (n: number) => Math.round(n).toLocaleString('es-DO');

const local = {
  get(key: string, store: Storage | null = safeStorage('local')): string | null {
    try {
      return store?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },
  set(key: string, v: string | null, store: Storage | null = safeStorage('local')) {
    try {
      if (v === null) store?.removeItem(key);
      else store?.setItem(key, v);
    } catch {
      /* private mode: nothing is kept */
    }
  },
};
function safeStorage(kind: 'local' | 'session'): Storage | null {
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}
/** The run in progress survives a reload of this tab (it is resumed from the server). */
const runStore = {
  load(): { runId: string; secret: string } | null {
    const raw = local.get(KEY_RUN, safeStorage('session'));
    if (!raw) return null;
    try {
      const v = JSON.parse(raw) as { runId?: unknown; secret?: unknown };
      return typeof v.runId === 'string' && typeof v.secret === 'string' ? { runId: v.runId, secret: v.secret } : null;
    } catch {
      return null;
    }
  },
  save(r: { runId: string; secret: string } | null) {
    local.set(KEY_RUN, r ? JSON.stringify(r) : null, safeStorage('session'));
  },
};

const DIFF_STYLE: Record<TriviaDifficulty, string> = {
  facil: 'bg-leaf-500/15 text-leaf-500 border-leaf-500/30',
  intermedio: 'bg-gold-400/15 text-gold-300 border-gold-400/30',
  experto: 'bg-dg-red-500/15 text-dg-red-300 border-dg-red-500/30',
};

type Phase = 'intro' | 'starting' | 'question' | 'feedback' | 'result';

const EMPTY: TriviaRunState = { score: 0, correct: 0, streak: 0, bestStreak: 0, lastPoints: 0 };

export default function TriviaScreen() {
  useTitle('Jugar ¿Qué tan dominicano eres?', { noindex: true });
  const user = useAuth((s) => s.user);
  const authReady = useAuth((s) => s.ready);
  const [phase, setPhase] = useState<Phase>('intro');
  const [muted, setMuted] = useState(triviaAudio.muted);
  const [error, setError] = useState('');
  const [state, setState] = useState<TriviaRunState>(EMPTY);
  const [question, setQuestion] = useState<TriviaQuestionView | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [answer, setAnswer] = useState<TriviaAnswerResponse | null>(null);
  const [sending, setSending] = useState(false);
  const [answerError, setAnswerError] = useState('');
  const [result, setResult] = useState<TriviaResult | null>(null);
  const [confirmExit, setConfirmExit] = useState(false);
  const [ranking, setRanking] = useState<TriviaPeriod | null>(null);
  const [preview, setPreview] = useState<TriviaLeaderboard | null>(null);
  const [best, setBest] = useState<number | null>(() => {
    const v = Number(local.get(KEY_BEST));
    return Number.isFinite(v) && v > 0 ? v : null;
  });
  const run = useRef<{ runId: string; secret: string } | null>(null);
  const session = useRef<PlaySession | null>(null);
  const questionRef = useRef<HTMLHeadingElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  const rememberBest = useCallback((score: number) => {
    setBest((b) => {
      const v = Math.max(b ?? 0, score);
      if (v > 0) local.set(KEY_BEST, String(v));
      return v > 0 ? v : b;
    });
  }, []);

  const loadIntro = useCallback(() => {
    Api.triviaLeaderboard('all', 5)
      .then(setPreview)
      .catch(() => setPreview({ period: 'all', entries: [], me: null }));
    if (useAuth.getState().user) Api.triviaMe().then((m) => m.bestScore !== null && rememberBest(m.bestScore)).catch(() => undefined);
  }, [rememberBest]);

  // ───────────── back after a reload: resume the run of this tab ─────────────
  useEffect(() => {
    if (!authReady) return;
    loadIntro();
    const saved = runStore.load();
    if (!saved) return;
    setPhase('starting');
    Api.triviaResume(saved.runId, saved.secret)
      .then((r) => {
        run.current = saved;
        setState(r.state);
        if (r.question) {
          setQuestion(r.question);
          setPhase('question');
        } else if (r.result) {
          showResult(r.result);
        }
      })
      .catch(() => {
        runStore.save(null);
        setPhase('intro');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady]);

  useEffect(() => () => void session.current?.end(), []);

  useEffect(() => {
    if (phase === 'question') questionRef.current?.focus();
    if (phase === 'feedback') nextRef.current?.focus();
  }, [phase, question?.seq]);

  function showResult(r: TriviaResult) {
    setResult(r);
    setPhase('result');
    rememberBest(r.score);
    if (r.newRecord) triviaAudio.record();
    void session.current?.end();
    session.current = null;
    if (!r.needsName) runStore.save(null);
  }

  async function startRun() {
    triviaAudio.unlock();
    triviaAudio.click();
    setError('');
    setPhase('starting');
    try {
      const r = await Api.triviaStart();
      run.current = { runId: r.runId, secret: r.secret };
      runStore.save(run.current);
      setState(r.state);
      setQuestion(r.question);
      setAnswer(null);
      setChosen(null);
      setResult(null);
      setPhase('question');
      if (useAuth.getState().user && !session.current) {
        session.current = new PlaySession(TRIVIA_GAME_ID);
        void session.current.start();
      }
    } catch (e) {
      setError(e instanceof ApiError && e.status === 401 ? 'Inicia sesión para jugar.' : errorMessage(e));
      setPhase('intro');
    }
  }

  async function choose(i: number) {
    if (!run.current || !question || sending || phase !== 'question') return;
    triviaAudio.unlock();
    setChosen(i);
    setSending(true);
    setAnswerError('');
    try {
      const r = await Api.triviaAnswer(run.current.runId, { secret: run.current.secret, seq: question.seq, questionId: question.id, choice: i });
      setAnswer(r);
      setState(r.state);
      setPhase('feedback');
      if (r.correct) (r.bonus > 0 ? triviaAudio.streak() : triviaAudio.correct());
      else triviaAudio.wrong();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && run.current) {
        // the server moved on (answered in another tab, run over): show what it has
        try {
          const r = await Api.triviaResume(run.current.runId, run.current.secret);
          setState(r.state);
          setChosen(null);
          if (r.question) {
            setQuestion(r.question);
            setPhase('question');
          } else if (r.result) showResult(r.result);
          return;
        } catch {
          /* fall through to the error */
        }
      }
      setAnswerError(errorMessage(e));
    } finally {
      setSending(false);
    }
  }

  function goNext() {
    if (!answer) return;
    triviaAudio.click();
    if (answer.result) {
      showResult(answer.result);
      return;
    }
    if (answer.next) {
      setQuestion(answer.next);
      setAnswer(null);
      setChosen(null);
      setPhase('question');
    }
  }

  async function leave() {
    if (!run.current) return;
    setConfirmExit(false);
    setSending(true);
    try {
      const r = await Api.triviaEnd(run.current.runId, run.current.secret);
      setState(r.state);
      if (r.result) showResult(r.result);
    } catch (e) {
      setAnswerError(errorMessage(e));
    } finally {
      setSending(false);
    }
  }

  // keyboard: 1–4 or A–D answer, Enter continues
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || ranking || confirmExit) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (phase === 'question') {
        const k = e.key.toLowerCase();
        const i = ['1', '2', '3', '4'].indexOf(k) >= 0 ? Number(k) - 1 : ['a', 'b', 'c', 'd'].indexOf(k);
        if (i >= 0) {
          e.preventDefault();
          void choose(i);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const toggleMute = () => {
    triviaAudio.unlock();
    triviaAudio.setMuted(!muted);
    setMuted(!muted);
  };

  return (
    <div className="min-h-dvh bg-ink-950 text-ink-100" data-testid="trivia-screen" data-phase={phase}>
      <div aria-hidden className="pointer-events-none fixed inset-0 bg-[radial-gradient(60%_50%_at_20%_0%,rgba(31,79,180,0.25),transparent),radial-gradient(50%_40%_at_90%_10%,rgba(232,54,79,0.18),transparent)]" />
      <header className="relative z-10 mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link to="/juegos/que-tan-dominicano" className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-ink-300 transition hover:bg-white/[0.06] hover:text-white">
          <IconArrowLeft className="size-4" />
          <DgMark className="size-5" />
          <span className="hidden sm:inline">DominicanGames</span>
        </Link>
        <p className="font-brand text-sm font-semibold tracking-wide text-white sm:text-base">¿Qué tan dominicano eres?</p>
        <button type="button" onClick={toggleMute} className="rounded-lg px-3 py-1.5 text-sm text-ink-300 transition hover:bg-white/[0.06] hover:text-white" aria-pressed={muted} aria-label={muted ? 'Activar sonido' : 'Silenciar sonido'}>
          <SoundIcon muted={muted} />
        </button>
      </header>

      <main className="relative z-10 mx-auto max-w-3xl px-4 pb-16 sm:px-6">
        {phase === 'intro' && (
          <Intro error={error} best={best} preview={preview} signedIn={!!user} onPlay={startRun} onRanking={() => setRanking('all')} />
        )}
        {phase === 'starting' && (
          <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-ink-300" role="status">
            <Spinner className="size-8" />
            Preparando tu partida…
          </div>
        )}
        {(phase === 'question' || phase === 'feedback') && question && (
          <section aria-label="Partida en curso" className="pt-2">
            <Hud state={state} difficulty={question.difficulty} />
            <div className="mt-4 rounded-3xl border border-white/[0.08] bg-ink-900/80 p-5 shadow-2xl backdrop-blur sm:p-8">
              <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-ink-200" data-testid="trivia-category">
                  <CategoryIcon category={question.category} className="size-4" />
                  {TRIVIA_CATEGORY_LABELS[question.category]}
                </span>
                <span className={cx('rounded-full border px-3 py-1 font-semibold', DIFF_STYLE[question.difficulty])} data-testid="trivia-difficulty">
                  {TRIVIA_DIFFICULTY_LABELS[question.difficulty]} · {TRIVIA_CONFIG.points[question.difficulty]} pts
                </span>
                <span className="ml-auto text-ink-400">Pregunta {question.seq}</span>
              </div>
              <h1 ref={questionRef} tabIndex={-1} className="text-balance text-xl font-semibold leading-snug text-white outline-none sm:text-2xl" data-testid="trivia-question">
                {question.question}
              </h1>
              <ol className="mt-6 grid gap-3 sm:grid-cols-2" aria-label="Opciones">
                {question.options.map((o, i) => {
                  const isRight = answer && answer.correctIndex === i;
                  const isWrongPick = answer && !answer.correct && chosen === i;
                  return (
                    <li key={i}>
                      <button
                        type="button"
                        onClick={() => void choose(i)}
                        disabled={phase !== 'question' || sending}
                        aria-describedby={answer ? 'trivia-feedback' : undefined}
                        data-testid={`trivia-option-${i}`}
                        className={cx(
                          'flex min-h-14 w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left text-[15px] transition duration-200 motion-reduce:transition-none disabled:cursor-default',
                          !answer && 'border-white/12 bg-white/[0.04] hover:-translate-y-px hover:border-white/30 hover:bg-white/[0.08] focus-visible:border-white/50 motion-reduce:hover:translate-y-0',
                          !answer && chosen === i && 'border-gold-400/60 bg-gold-400/10',
                          isRight && 'border-leaf-500/70 bg-leaf-500/15 text-white',
                          isWrongPick && 'border-coral-500/70 bg-coral-500/15 text-white',
                          answer && !isRight && !isWrongPick && 'border-white/[0.06] bg-white/[0.02] text-ink-400',
                        )}
                      >
                        <span className={cx('grid size-8 shrink-0 place-items-center rounded-lg border text-sm font-bold', isRight ? 'border-leaf-500 bg-leaf-500 text-ink-950' : isWrongPick ? 'border-coral-500 bg-coral-500 text-white' : 'border-white/15 text-ink-300')}>
                          {isRight ? <IconCheck className="size-4" /> : isWrongPick ? <IconX className="size-4" /> : LETTERS[i]}
                        </span>
                        <span className="flex-1">{o}</span>
                        {sending && chosen === i && <Spinner className="size-4" />}
                      </button>
                    </li>
                  );
                })}
              </ol>
              {answerError && (
                <div role="alert" className="mt-4 rounded-2xl border border-coral-500/30 bg-coral-500/10 p-4 text-sm text-ink-100">
                  <p>{answerError}</p>
                  {chosen !== null && phase === 'question' && (
                    <Button size="sm" variant="secondary" className="mt-3" onClick={() => void choose(chosen)} loading={sending}>
                      Reintentar
                    </Button>
                  )}
                </div>
              )}
              <div id="trivia-feedback" aria-live="polite">
                {phase === 'feedback' && answer && <Feedback answer={answer} nextRef={nextRef} onNext={goNext} />}
              </div>
            </div>
            <div className="mt-4 flex justify-center">
              {!confirmExit ? (
                <button type="button" className="rounded-lg px-3 py-2 text-sm text-ink-400 transition hover:text-white" onClick={() => setConfirmExit(true)} disabled={sending || phase !== 'question'}>
                  Terminar partida
                </button>
              ) : (
                <div className="flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-white/10 bg-ink-900 p-3 text-sm" role="alertdialog" aria-label="Terminar partida">
                  <span className="text-ink-200">¿Terminar ahora? Se guardan los puntos que llevas.</span>
                  <Button size="sm" variant="danger" onClick={() => void leave()}>
                    Sí, terminar
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmExit(false)} autoFocus>
                    Seguir jugando
                  </Button>
                </div>
              )}
            </div>
          </section>
        )}
        {phase === 'result' && result && (
          <Result
            result={result}
            signedIn={!!user}
            onRename={(name) => {
              const r = run.current;
              if (!r) return Promise.reject(new Error('Partida no encontrada.'));
              return Api.triviaName(r.runId, r.secret, name).then((res) => {
                local.set(KEY_NICK, name);
                runStore.save(null);
                if (res.result) setResult(res.result);
              });
            }}
            onPlay={startRun}
            onRanking={() => setRanking('all')}
          />
        )}
      </main>

      {ranking && <RankingDialog period={ranking} onPeriod={setRanking} onClose={() => setRanking(null)} />}
    </div>
  );
}

function SoundIcon({ muted }: { muted: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9h4l5-4v14l-5-4H4z" />
      {muted ? <path d="M17 9l4 6M21 9l-4 6" /> : <path d="M17 8.5a5 5 0 0 1 0 7M19.5 6a8.5 8.5 0 0 1 0 12" />}
    </svg>
  );
}

function Intro({ error, best, preview, signedIn, onPlay, onRanking }: { error: string; best: number | null; preview: TriviaLeaderboard | null; signedIn: boolean; onPlay: () => void; onRanking: () => void }) {
  return (
    <section className="pt-2" aria-labelledby="trivia-title">
      <div className="overflow-hidden rounded-3xl border border-white/[0.08] bg-ink-900/70 shadow-2xl">
        <TriviaHeroArt className="block aspect-[16/9] w-full" />
        <div className="p-6 sm:p-8">
          <h1 id="trivia-title" className="font-brand text-3xl font-bold leading-tight text-white sm:text-4xl">
            ¿Qué tan dominicano eres?
          </h1>
          <p className="mt-3 text-pretty text-ink-200">Demuestra cuánto sabes de República Dominicana. Responde correctamente, supera tus propios récords y demuestra que eres un verdadero dominicano.</p>
          <div className="mt-6 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
            <Button size="xl" onClick={onPlay} data-testid="trivia-play" className="w-full sm:w-auto">
              <IconPlay className="size-5" />
              Jugar ahora
            </Button>
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm" data-testid="trivia-best">
              <p className="text-ink-400">{signedIn ? 'Tu récord' : 'Tu récord en este dispositivo'}</p>
              <p className="font-brand text-xl font-semibold text-white">{best ? `${fmt(best)} pts` : '—'}</p>
            </div>
          </div>
          <p className="mt-4 flex items-center gap-2 text-sm font-semibold text-dg-red-300">
            <IconX className="size-4" />
            Una respuesta incorrecta y termina tu partida.
          </p>
          {error && (
            <p role="alert" className="mt-3 rounded-xl border border-coral-500/30 bg-coral-500/10 px-4 py-3 text-sm">
              {error}
            </p>
          )}
          <ul className="mt-6 grid gap-2 text-sm text-ink-300 sm:grid-cols-3">
            {(Object.keys(TRIVIA_CONFIG.points) as TriviaDifficulty[]).map((d) => (
              <li key={d} className={cx('rounded-xl border px-3 py-2', DIFF_STYLE[d])}>
                <span className="font-semibold">{TRIVIA_DIFFICULTY_LABELS[d]}</span> · {TRIVIA_CONFIG.points[d]} pts
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-ink-400">Bonos por racha: 3 aciertos +50 · 5 +100 · 10 +250 · 20 +500 · 30 +1.000. Teclado: 1–4 o A–D para responder.</p>
        </div>
      </div>

      <div className="mt-6 rounded-3xl border border-white/[0.08] bg-ink-900/70 p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 font-semibold text-white">
            <IconTrophy className="size-5 text-gold-400" />
            Ranking
          </h2>
          <button type="button" onClick={onRanking} className="text-sm text-dg-blue-300 hover:text-white">
            Ver ranking completo
          </button>
        </div>
        {!preview ? (
          <div className="mt-4 flex justify-center">
            <Spinner className="size-5" />
          </div>
        ) : preview.entries.length === 0 ? (
          <p className="mt-3 text-sm text-ink-300">Todavía no hay récords. ¡Juega y sé el primero en la tabla!</p>
        ) : (
          <Board entries={preview.entries} />
        )}
      </div>
    </section>
  );
}

function Hud({ state, difficulty }: { state: TriviaRunState; difficulty: TriviaDifficulty }) {
  const items: [string, string, ReactNode, string, string?][] = [
    ['Puntos', 'Puntos', fmt(state.score), 'trivia-score'],
    ['Aciertos', 'Aciertos', state.correct, 'trivia-correct'],
    ['Racha', 'Racha', state.streak, 'trivia-streak'],
    ['Mejor racha', 'Mejor', state.bestStreak, 'trivia-best-streak'],
    ['Últimos puntos', 'Últimos', state.lastPoints ? `+${fmt(state.lastPoints)}` : '—', 'trivia-last-points', state.lastPoints ? 'text-leaf-500' : 'text-ink-300'],
  ];
  return (
    <dl className="grid grid-cols-5 gap-1.5 sm:gap-2" aria-label={`Marcador · dificultad ${TRIVIA_DIFFICULTY_LABELS[difficulty]}`}>
      {items.map(([label, short, value, id, tone]) => (
        <div key={id} className="min-w-0 rounded-xl border border-white/[0.08] bg-ink-900/70 px-2 py-1.5 sm:rounded-2xl sm:px-3 sm:py-2">
          <dt className="truncate text-[10px] uppercase tracking-wider text-ink-400 sm:text-[11px]">
            <span className="sm:hidden" aria-hidden>
              {short}
            </span>
            <span className="max-sm:sr-only">{label}</span>
          </dt>
          <dd className={cx('truncate font-brand text-base font-semibold sm:text-lg', tone ?? 'text-white')} data-testid={id}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Feedback({ answer, nextRef, onNext }: { answer: TriviaAnswerResponse; nextRef: React.RefObject<HTMLButtonElement | null>; onNext: () => void }) {
  return (
    <div className={cx('mt-6 rounded-2xl border p-4 sm:p-5', answer.correct ? 'border-leaf-500/30 bg-leaf-500/[0.08]' : 'border-coral-500/30 bg-coral-500/[0.08]')} data-testid="trivia-feedback" data-correct={answer.correct}>
      <p className={cx('font-brand text-lg font-semibold', answer.correct ? 'text-leaf-500' : 'text-coral-500')}>
        {answer.correct ? `¡Correcto! +${fmt(answer.points)} pts` : 'Respuesta incorrecta'}
        {answer.bonus > 0 && <span className="ml-2 text-gold-300">· ¡Racha de {answer.state.streak}! +{fmt(answer.bonus)}</span>}
      </p>
      <p className="mt-2 text-sm leading-relaxed text-ink-200">{answer.explanation}</p>
      <p className="mt-2 text-xs text-ink-400">
        Fuente:{' '}
        <a href={answer.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-dg-blue-300 underline-offset-2 hover:underline">
          {answer.sourceTitle}
        </a>
      </p>
      <button ref={nextRef} type="button" className={buttonClass(answer.correct ? 'primary' : 'white', 'lg', 'mt-4 w-full sm:w-auto')} onClick={onNext} data-testid="trivia-next">
        {answer.result ? 'Ver resultado' : 'Siguiente pregunta'}
        <IconArrowRight className="size-5" />
      </button>
    </div>
  );
}

function Board({ entries }: { entries: TriviaLeaderboard['entries'] }) {
  return (
    <ol className="mt-4 divide-y divide-white/[0.06]" data-testid="trivia-board">
      {entries.map((e) => (
        <li key={`${e.rank}-${e.name}`} className="flex items-center gap-3 py-2.5 text-sm">
          <span className={cx('w-7 text-center font-brand font-semibold', e.rank <= 3 ? 'text-gold-400' : 'text-ink-400')}>{e.rank}</span>
          {e.guest ? <span className="grid size-8 place-items-center rounded-full bg-white/[0.06] text-xs text-ink-300">{e.name.slice(0, 1).toUpperCase()}</span> : <Avatar username={e.name} avatar={e.avatar} className="size-8" />}
          <span className="min-w-0 flex-1 truncate text-white">
            {e.name}
            {e.guest && <span className="ml-1.5 text-xs text-ink-400">(invitado)</span>}
          </span>
          <span className="hidden text-ink-400 sm:inline">
            {e.correct} aciertos · racha {e.bestStreak}
          </span>
          <span className="font-brand font-semibold text-white">{fmt(e.score)}</span>
        </li>
      ))}
    </ol>
  );
}

const PERIODS: [TriviaPeriod, string][] = [
  ['all', 'Global'],
  ['week', 'Últimos 7 días'],
  ['day', 'Hoy'],
];

function RankingDialog({ period, onPeriod, onClose }: { period: TriviaPeriod; onPeriod: (p: TriviaPeriod) => void; onClose: () => void }) {
  const [board, setBoard] = useState<TriviaLeaderboard | null>(null);
  const [err, setErr] = useState('');
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setBoard(null);
    setErr('');
    Api.triviaLeaderboard(period, 50)
      .then(setBoard)
      .catch((e) => setErr(errorMessage(e)));
  }, [period]);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink-950/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="trivia-ranking-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="flex max-h-[88dvh] w-full max-w-xl flex-col rounded-3xl border border-white/10 bg-ink-900 p-5 shadow-2xl sm:p-6" data-testid="trivia-ranking">
        <div className="flex items-center justify-between gap-3">
          <h2 id="trivia-ranking-title" className="font-brand text-xl font-semibold text-white">
            Ranking
          </h2>
          <button ref={closeRef} type="button" onClick={onClose} className="rounded-lg p-2 text-ink-300 hover:bg-white/[0.06] hover:text-white" aria-label="Cerrar ranking">
            <IconX className="size-5" />
          </button>
        </div>
        <div className="mt-4 flex gap-2" role="tablist" aria-label="Periodo">
          {PERIODS.map(([p, label]) => (
            <button key={p} type="button" role="tab" aria-selected={p === period} onClick={() => onPeriod(p)} className={cx('rounded-full px-3 py-1.5 text-sm transition', p === period ? 'bg-white text-ink-950' : 'bg-white/[0.06] text-ink-200 hover:bg-white/[0.1]')}>
              {label}
            </button>
          ))}
        </div>
        <div className="mt-2 min-h-40 overflow-y-auto">
          {err ? (
            <p className="mt-4 text-sm text-coral-500">{err}</p>
          ) : !board ? (
            <div className="mt-6 flex justify-center">
              <Spinner className="size-6" />
            </div>
          ) : board.entries.length === 0 ? (
            <p className="mt-4 text-sm text-ink-300">Todavía no hay partidas en este periodo.</p>
          ) : (
            <Board entries={board.entries} />
          )}
        </div>
        {board?.me && (
          <p className="mt-3 rounded-xl bg-white/[0.04] px-4 py-3 text-sm text-ink-200" data-testid="trivia-my-rank">
            Tu mejor partida: <strong className="text-white">{fmt(board.me.best)} pts</strong> ({board.me.correct} aciertos){board.me.rank ? ` · puesto #${board.me.rank}` : ' · no apareces en rankings (ajústalo en tu perfil)'}
          </p>
        )}
        <p className="mt-3 text-xs text-ink-400">Empates: gana quien tenga más aciertos, luego la mejor racha y luego quien lo logró primero.</p>
      </div>
    </div>
  );
}

function Result({ result, signedIn, onRename, onPlay, onRanking }: { result: TriviaResult; signedIn: boolean; onRename: (name: string) => Promise<void>; onPlay: () => void; onRanking: () => void }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => titleRef.current?.focus(), []);
  const reason = result.reason === 'wrong' ? 'Respuesta incorrecta: fin de la partida.' : result.reason === 'exhausted' ? '¡Respondiste todas las preguntas disponibles!' : 'Terminaste la partida.';
  const stats: [string, string][] = [
    ['Puntos', fmt(result.score)],
    ['Aciertos', String(result.correct)],
    ['Mejor racha', String(result.bestStreak)],
    ['Dificultad más alta', result.highestDifficulty ? TRIVIA_DIFFICULTY_LABELS[result.highestDifficulty] : '—'],
  ];
  return (
    <section className="pt-2" aria-labelledby="trivia-result-title" data-testid="trivia-result">
      <div className="rounded-3xl border border-white/[0.08] bg-ink-900/80 p-6 text-center shadow-2xl sm:p-8">
        <p className="text-sm text-ink-400">{reason}</p>
        {result.newRecord && (
          <p className="mx-auto mt-3 inline-flex items-center gap-2 rounded-full border border-gold-400/40 bg-gold-400/10 px-4 py-1.5 text-sm font-semibold text-gold-300" data-testid="trivia-new-record">
            <IconTrophy className="size-4" />
            ¡Nuevo récord personal!
          </p>
        )}
        <p className="mt-4 text-xs uppercase tracking-[0.2em] text-ink-400">Tu clasificación</p>
        <h1 ref={titleRef} tabIndex={-1} id="trivia-result-title" className="mt-1 font-brand text-3xl font-bold text-white outline-none sm:text-4xl" data-testid="trivia-classification">
          {result.classification}
        </h1>
        <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {stats.map(([k, v]) => (
            <div key={k} className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3 py-3">
              <dt className="text-xs text-ink-400">{k}</dt>
              <dd className="mt-1 font-brand text-xl font-semibold text-white">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-sm text-ink-300" data-testid="trivia-pb">
          {result.previousBest === null
            ? result.needsName
              ? 'Elige un apodo para guardar tu puntuación en el ranking.'
              : 'Tu primera partida registrada.'
            : result.newRecord
              ? `Superaste tu récord anterior de ${fmt(result.previousBest)} pts.`
              : `Tu récord sigue en ${fmt(result.previousBest)} pts.`}
        </p>
        {(result.rank || result.weekRank || result.dayRank) && (
          <p className="mt-2 text-sm text-ink-200" data-testid="trivia-ranks">
            {[result.rank && `Global #${result.rank}`, result.weekRank && `7 días #${result.weekRank}`, result.dayRank && `Hoy #${result.dayRank}`].filter(Boolean).join(' · ')}
          </p>
        )}
        {result.needsName && <NameForm onSave={onRename} />}
      </div>

      {result.categories.length > 0 && (
        <div className="mt-4 rounded-3xl border border-white/[0.08] bg-ink-900/70 p-6">
          <h2 className="font-semibold text-white">Por categoría</h2>
          <ul className="mt-3 space-y-3">
            {result.categories.map((c) => (
              <li key={c.category} className="text-sm">
                <div className="flex items-center gap-2">
                  <CategoryIcon category={c.category} className="size-4 text-ink-300" />
                  <span className="flex-1 text-ink-200">{TRIVIA_CATEGORY_LABELS[c.category]}</span>
                  <span className="text-ink-300">
                    {c.correct}/{c.asked}
                  </span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-white/[0.06]" aria-hidden>
                  <div className="h-full rounded-full bg-gradient-to-r from-dg-blue-500 to-dg-red-500" style={{ width: `${(c.correct / Math.max(1, c.asked)) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {result.unlocked.length > 0 && (
        <div className="mt-4 rounded-3xl border border-gold-400/25 bg-gold-400/[0.05] p-6" data-testid="trivia-unlocked">
          <h2 className="font-semibold text-white">Logros desbloqueados</h2>
          <ul className="mt-3 space-y-2">
            {result.unlocked.map((a) => (
              <li key={a.id} className="flex items-center gap-3 text-sm">
                <AchievementIcon icon="trophy" className="size-5 text-gold-400" />
                <span className="flex-1 text-ink-100">{a.title}</span>
                <span className="text-gold-300">+{a.points} Puntos DominicanGames</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!signedIn && (
        <p className="mt-4 text-center text-sm text-ink-300">
          <Link to="/registro" className="text-dg-blue-300 hover:text-white">
            Crea tu cuenta
          </Link>{' '}
          para guardar tu progreso, desbloquear logros y sumar Puntos DominicanGames.
        </p>
      )}

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <Button size="lg" onClick={onPlay} data-testid="trivia-play-again">
          <IconPlay className="size-5" />
          Jugar otra vez
        </Button>
        <Button size="lg" variant="secondary" onClick={onRanking} data-testid="trivia-see-ranking">
          <IconTrophy className="size-5" />
          Ver ranking
        </Button>
        <Link to="/" className="inline-flex h-14 items-center justify-center rounded-2xl border border-white/25 px-5 text-[15px] text-white transition hover:border-white/60 hover:bg-white/[0.06]">
          Volver a DominicanGames
        </Link>
      </div>
    </section>
  );
}

function NameForm({ onSave }: { onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState(() => local.get(KEY_NICK) ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = guestNameSchema.safeParse(name);
    if (!parsed.success) {
      setErr(parsed.error.issues[0]?.message ?? 'Apodo no válido.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await onSave(parsed.data);
    } catch (x) {
      setErr(errorMessage(x));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="mx-auto mt-5 flex max-w-md flex-col gap-2 text-left sm:flex-row sm:items-start" data-testid="trivia-name-form">
      <div className="flex-1">
        <label htmlFor="trivia-nick" className="sr-only">
          Apodo para el ranking
        </label>
        <input
          id="trivia-nick"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={16}
          placeholder="Tu apodo (3–16 caracteres)"
          className="h-12 w-full rounded-xl border border-white/12 bg-white/[0.05] px-4 text-white placeholder:text-ink-500 focus:border-white/40 focus:outline-none"
          aria-invalid={!!err}
          aria-describedby={err ? 'trivia-nick-error' : undefined}
        />
        {err && (
          <p id="trivia-nick-error" className="mt-1 text-sm text-coral-500" role="alert">
            {err}
          </p>
        )}
      </div>
      <Button type="submit" size="md" className="h-12" loading={busy}>
        Guardar en el ranking
      </Button>
    </form>
  );
}
