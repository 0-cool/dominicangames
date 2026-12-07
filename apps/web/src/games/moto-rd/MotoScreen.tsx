import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { MOTO_GAME_ID, guestNameSchema, type MotoFinishResult, type MotoGarage, type MotoLeaderboard, type MotoPeriod, type MotoProgress, type MotoTicket } from '@sd/shared';
import { BIKES, BIKE_IDS, LEVELS, MAX_LEVEL, PAINTS, PARTS, PART_INFO, STOCK_CONFIG, UPGRADE_PRICES, bikeStats, fmtTime, levelById, starsFor, MotoGame, type BikeConfig, type BikeId, type FinishedRun, type LevelDef, type MotoState } from '@sd/moto';
import { Api, ApiError, errorMessage } from '../../lib/api.ts';
import { useAuth } from '../../lib/auth.ts';
import { reportError } from '../../lib/telemetry.ts';
import { useTitle } from '../../lib/useTitle.ts';
import { PlaySession } from '../../platform/session.ts';
import { Avatar } from '../../components/brand/Avatar.tsx';
import { DgMark } from '../../components/brand/Logo.tsx';
import { IconArrowLeft, IconCheck, IconKeyboard, IconLock, IconPlay, IconSettings, IconStar, IconTrophy, Spinner, cx } from '../../components/ui.tsx';

/** Debug hooks (window.__MOTO__) only in development builds or explicit end-to-end test builds. */
const DEBUG = import.meta.env.DEV || import.meta.env.VITE_E2E === '1';
const REF_W = 1920;
const REF_H = 1080;
const MIN_W = 1280;
const MIN_H = 720;
/** A prefetched run ticket older than this is replaced (the server keeps unfinished runs for a day). */
const TICKET_MAX_AGE_MS = 40 * 60_000;

// ───────────────────────── this browser only: guest progress and preferences ─────────────────────────
const store = {
  get<T>(key: string, fallback: T): T {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : (JSON.parse(v) as T);
    } catch {
      return fallback;
    }
  },
  set(key: string, v: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      /* private mode: nothing is kept */
    }
  },
};
const KEY_GUEST = 'dg.moto.guest';
const KEY_NICK = 'dg.moto.nick';
const KEY_MUTED = 'dg.moto.muted';
const KEY_LEVEL = 'dg.moto.level';

type Levels = MotoProgress['levels'];
const emptyLevels = (): Levels => Object.fromEntries(LEVELS.map((l) => [l.id, { stars: 0, bestMs: null }]));
const totalStars = (lv: Levels) => Object.values(lv).reduce((s, l) => s + l.stars, 0);
const paintOf = (id: string) => PAINTS.find((p) => p.id === id) ?? PAINTS[0];
const fmt = (n: number) => Math.round(n).toLocaleString('es-DO');

type View = 'levels' | 'garage' | 'game';

type Submit =
  | { kind: 'none' }
  | { kind: 'offline' }
  | { kind: 'saving' }
  | { kind: 'done'; res: MotoFinishResult; ranks?: { rank: number | null; weekRank: number | null; dayRank: number | null } }
  | { kind: 'error'; message: string };

interface Ticket {
  t: MotoTicket;
  at: number;
  /** Account the run was registered for (null = guest). */
  owner: string | null;
}

/** Is this device keyboard-capable? (touch-only phones and tablets are not supported: PC game). */
const touchOnly = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
const sameConfig = (a: BikeConfig, b: { bike: string; upgrades: Record<string, number> }) => a.bike === b.bike && PARTS.every((p) => (a.upgrades[p] ?? 0) === (b.upgrades[p] ?? 0));

export default function MotoScreen() {
  useTitle('Jugar Moto RD', { noindex: true });
  const user = useAuth((s) => s.user);
  const authReady = useAuth((s) => s.ready);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<MotoGame | null>(null);
  const [view, setView] = useState<View>('levels');
  const [state, setState] = useState<MotoState>('idle');
  const [error, setError] = useState('');
  const [win, setWin] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [muted, setMuted] = useState<boolean>(() => store.get(KEY_MUTED, false));
  const [levelId, setLevelId] = useState<string>(() => (levelById(store.get(KEY_LEVEL, 'malecon')) ? store.get(KEY_LEVEL, 'malecon') : 'malecon'));
  // progress: accounts from the server, guests from this browser
  const [levels, setLevels] = useState<Levels>(() => ({ ...emptyLevels(), ...store.get<Levels>(KEY_GUEST, {}) }));
  const [garage, setGarage] = useState<MotoGarage | null>(null);
  const [progressState, setProgressState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [last, setLast] = useState<FinishedRun | null>(null);
  const [submit, setSubmit] = useState<Submit>({ kind: 'none' });
  const [starting, setStarting] = useState(false);
  const [ranked, setRanked] = useState(true);
  const ticket = useRef<Ticket | null>(null);
  const runTicket = useRef<Ticket | null>(null);
  const fetching = useRef<Promise<void> | null>(null);
  const playing = useRef<{ levelId: string; config: BikeConfig } | null>(null);
  const session = useRef<PlaySession | null>(null);
  const userRef = useRef(user);
  userRef.current = user;
  const levelsRef = useRef(levels);
  levelsRef.current = levels;

  // ───────────── progress ─────────────
  const loadProgress = useCallback(() => {
    if (!userRef.current) {
      setGarage(null);
      setLevels({ ...emptyLevels(), ...store.get<Levels>(KEY_GUEST, {}) });
      setProgressState('ready');
      return;
    }
    Api.motoMe()
      .then((p) => {
        setLevels({ ...emptyLevels(), ...p.levels });
        setGarage(p.garage);
        setProgressState('ready');
      })
      .catch((e) => {
        reportError(e, 'moto-progress');
        setProgressState('error');
      });
  }, []);
  useEffect(() => {
    if (!authReady) return;
    setProgressState('loading');
    ticket.current = null;
    loadProgress();
  }, [authReady, user?.id, loadProgress]);

  const stars = totalStars(levels);
  const config: BikeConfig = garage ? { bike: garage.bike as BikeId, upgrades: { motor: garage.upgrades.motor ?? 0, suspension: garage.upgrades.suspension ?? 0, gomas: garage.upgrades.gomas ?? 0 } } : STOCK_CONFIG;
  const paint = paintOf(garage?.paint ?? 'rojo');

  // ───────────── run tickets (one ahead, so R restarts instantly and stays ranked) ─────────────
  const prefetch = useCallback((lv: string): Promise<void> => {
    if (fetching.current) return fetching.current;
    const owner = userRef.current?.id ?? null;
    const p = Api.motoStartRun(lv)
      .then((t) => {
        ticket.current = { t, at: Date.now(), owner };
      })
      .catch((e) => {
        ticket.current = null;
        if (!(e instanceof ApiError) || e.status >= 500) reportError(e, 'moto-ticket');
      })
      .finally(() => {
        fetching.current = null;
      });
    fetching.current = p;
    return p;
  }, []);

  const takeTicket = useCallback(() => {
    const cur = playing.current;
    const t = ticket.current;
    ticket.current = null;
    const ok = !!cur && !!t && t.t.levelId === cur.levelId && Date.now() - t.at < TICKET_MAX_AGE_MS && t.owner === (userRef.current?.id ?? null) && sameConfig(cur.config, t.t.config);
    runTicket.current = ok ? t : null;
    setRanked(ok);
    if (cur) void prefetch(cur.levelId);
    return runTicket.current ? { ref: runTicket.current.t.runId } : null;
  }, [prefetch]);

  // ───────────── submitting a run ─────────────
  const send = useCallback(
    async (run: FinishedRun) => {
      const tk = runTicket.current;
      if (!tk || !run.ticket) {
        setSubmit({ kind: 'offline' });
        return;
      }
      setSubmit({ kind: 'saving' });
      try {
        const res = await Api.motoFinishRun(tk.t.runId, { secret: tk.t.secret, ticks: run.ticks, stats: run.stats, inputs: run.inputs, simVersion: run.simVersion });
        setSubmit({ kind: 'done', res });
        if (res.status !== 'verified') return;
        if (tk.owner) {
          setLevels((lv) => ({ ...lv, [run.levelId]: { stars: res.bestStars, bestMs: res.bestMs } }));
          if (res.coins !== null) setGarage((g) => (g ? { ...g, coins: res.coins! } : g));
        }
      } catch (e) {
        setSubmit({ kind: 'error', message: errorMessage(e) });
      }
    },
    [],
  );

  /** Guests: progress is kept in this browser (verified result when the server answered, local otherwise). */
  const saveGuest = useCallback((run: FinishedRun) => {
    if (userRef.current || !run.stats.finished) return;
    const def = levelById(run.levelId)!;
    const ms = Math.round((run.ticks * 1000) / 120);
    const s = starsFor(def, run.ticks / 120);
    setLevels((lv) => {
      const prev = lv[run.levelId] ?? { stars: 0, bestMs: null };
      const next = { ...lv, [run.levelId]: { stars: Math.max(prev.stars, s), bestMs: prev.bestMs === null ? ms : Math.min(prev.bestMs, ms) } };
      store.set(KEY_GUEST, next);
      return next;
    });
  }, []);

  // ───────────── the game ─────────────
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || touchOnly()) return;
    let game: MotoGame;
    try {
      game = new MotoGame({
        canvas,
        debug: DEBUG,
        onEvent: (e) => {
          if (e.type === 'state') setState(e.state);
          else if (e.type === 'muted') {
            setMuted(e.muted);
            store.set(KEY_MUTED, e.muted);
          } else if (e.type === 'restart') {
            setLast(null);
            setSubmit({ kind: 'none' });
          } else if (e.type === 'finished' || e.type === 'crashed') {
            setLast(e.run);
            saveGuest(e.run);
            void send(e.run);
          }
        },
      });
    } catch (err) {
      reportError(err, 'moto-init');
      setError('No se pudo iniciar Moto RD en este navegador. Prueba con la última versión de Chrome, Edge o Firefox.');
      return;
    }
    gameRef.current = game;
    game.setMuted(store.get(KEY_MUTED, false));
    const onVis = () => document.visibilityState === 'hidden' && game.pause();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      game.dispose();
      gameRef.current = null;
      void session.current?.end();
      session.current = null;
    };
  }, [send, saveGuest]);

  // ───────────── window size: 16:9 stage, desktop only ─────────────
  useEffect(() => {
    const on = () => setWin({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const tooSmall = win.w < MIN_W || win.h < MIN_H;
  const stageW = Math.min(win.w, (win.h * 16) / 9);
  const stageH = (stageW * 9) / 16;
  const k = stageW / REF_W;
  useEffect(() => {
    gameRef.current?.resize(stageW, stageH, Math.min(2, window.devicePixelRatio || 1));
  }, [stageW, stageH]);
  useEffect(() => {
    if (tooSmall) gameRef.current?.pause();
  }, [tooSmall]);

  const g = () => gameRef.current;

  // ───────────── actions ─────────────
  const play = async (lv: string) => {
    const def = levelById(lv);
    if (!def || tooSmall || starting) return;
    if (def.unlock > totalStars(levelsRef.current)) return;
    setStarting(true);
    setLevelId(lv);
    store.set(KEY_LEVEL, lv);
    // the first ticket decides the bike the server will replay (accounts: their garage)
    if (!ticket.current || ticket.current.t.levelId !== lv) {
      ticket.current = null;
      await Promise.race([prefetch(lv), new Promise((r) => setTimeout(r, 5000))]);
    }
    const tk = ticket.current as Ticket | null;
    const cfg: BikeConfig = tk && tk.t.levelId === lv ? (tk.t.config as BikeConfig) : config;
    playing.current = { levelId: lv, config: cfg };
    setLast(null);
    setSubmit({ kind: 'none' });
    setView('game');
    setStarting(false);
    if (userRef.current && !session.current) {
      session.current = new PlaySession(MOTO_GAME_ID);
      void session.current.start();
    }
    g()?.resize(stageW, stageH, Math.min(2, window.devicePixelRatio || 1));
    g()?.load({ levelId: lv, config: cfg, paint: { id: paint.id, color: paint.color }, bestMs: levelsRef.current[lv]?.bestMs ?? null, takeTicket });
    (document.activeElement as HTMLElement | null)?.blur?.();
  };
  const again = () => {
    setLast(null);
    setSubmit({ kind: 'none' });
    g()?.restart();
  };
  const toMenu = () => {
    g()?.stop();
    setLast(null);
    setSubmit({ kind: 'none' });
    setView('levels');
  };
  const toggleMute = () => {
    const m = !muted;
    g()?.setMuted(m);
    setMuted(m);
    store.set(KEY_MUTED, m);
  };
  const next = LEVELS.find((l) => l.n === (levelById(levelId)?.n ?? 0) + 1);
  const nextOpen = !!next && next.unlock <= stars;

  // results keyboard: R again, Enter next, Esc routes (the game itself only restarts from a crash)
  const resultsOpen = view === 'game' && !!last && (state === 'finished' || state === 'crashed');
  useEffect(() => {
    if (!resultsOpen) return;
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && t.tagName === 'INPUT') return;
      if (e.code === 'KeyR' && state === 'finished') again();
      else if (e.code === 'Escape') toMenu();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  if (touchOnly()) return <TouchOnly />;

  return (
    <div className="fixed inset-0 flex items-center justify-center overflow-hidden bg-black" data-testid="moto-screen" data-state={state} data-view={view}>
      <div className="relative" style={{ width: stageW, height: stageH }}>
        <canvas ref={canvasRef} className="absolute inset-0 size-full" aria-label="Moto RD: la ruta, tu moto y el terreno" />
        <div className="pointer-events-none absolute left-0 top-0 origin-top-left text-white" style={{ width: REF_W, height: REF_H, transform: `scale(${k})` }}>
          {view === 'levels' && !tooSmall && (
            <LevelSelect
              levels={levels}
              stars={stars}
              selected={levelId}
              onSelect={(id) => {
                setLevelId(id);
                store.set(KEY_LEVEL, id);
              }}
              onPlay={(id) => void play(id)}
              starting={starting}
              signedIn={!!user}
              progressState={progressState}
              onRetry={loadProgress}
              garage={garage}
              onGarage={() => setView('garage')}
              muted={muted}
              onMute={toggleMute}
            />
          )}
          {view === 'garage' && !tooSmall && <Garage garage={garage} signedIn={!!user} stars={stars} onChange={setGarage} onBack={() => setView('levels')} />}
          {view === 'game' && state === 'paused' && !tooSmall && <Paused onResume={() => g()?.resume()} onRestart={again} onMenu={toMenu} muted={muted} onMute={toggleMute} />}
          {view === 'game' && (state === 'playing' || state === 'ready') && !ranked && (
            <p className="absolute right-8 top-[108px] rounded-xl bg-black/50 px-4 py-2 text-[18px] text-[#ffb74d]" data-testid="moto-unranked">
              Sin conexión con el servidor: esta partida no cuenta para el ranking.
            </p>
          )}
          {resultsOpen && last && (
            <Results run={last} submit={submit} signedIn={!!user} levels={levels} onAgain={again} onNext={nextOpen ? () => void play(next!.id) : null} onMenu={toMenu} onNamed={(ranks) => setSubmit((s) => (s.kind === 'done' ? { ...s, ranks } : s))} runTicket={runTicket.current} />
          )}
          {error && <Problem title="Moto RD no pudo arrancar">{error}</Problem>}
        </div>
        {tooSmall && <TooSmall w={win.w} h={win.h} />}
      </div>
    </div>
  );
}

// ───────────────────────── shared pieces (designed at 1920×1080, scaled with the stage) ─────────────────────────
function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('pointer-events-auto rounded-[36px] border border-white/10 bg-[rgba(9,11,18,0.84)] shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)] backdrop-blur-md', className)}>{children}</div>;
}

function Title({ size = 130 }: { size?: number }) {
  return (
    <h1 style={{ fontSize: size, lineHeight: 1 }} className="font-display">
      <span className="text-white drop-shadow-[0_8px_0_rgba(0,0,0,0.35)]">MOTO </span>
      <span className="bg-gradient-to-b from-[#ff5d73] via-[#e8364f] to-[#2f6fde] bg-clip-text pt-[0.08em] text-transparent">RD</span>
    </h1>
  );
}

function BigButton({ children, onClick, primary = false, autoFocus = false, disabled = false, testId, className }: { children: ReactNode; onClick(): void; primary?: boolean; autoFocus?: boolean; disabled?: boolean; testId?: string; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      autoFocus={autoFocus}
      disabled={disabled}
      data-testid={testId}
      className={cx(
        'pointer-events-auto inline-flex h-[80px] items-center justify-center gap-4 whitespace-nowrap rounded-[22px] px-9 text-[26px] font-extrabold uppercase tracking-[0.08em] outline-none transition focus-visible:ring-[6px] focus-visible:ring-white/70 disabled:cursor-not-allowed disabled:opacity-45',
        primary ? 'bg-gradient-to-b from-[#ff5d73] to-[#d42a45] text-white shadow-[0_18px_40px_-12px_rgba(232,54,79,0.8)] hover:brightness-110' : 'border-2 border-white/25 bg-white/5 text-white hover:bg-white/15',
        className,
      )}
    >
      {children}
    </button>
  );
}

function Stars({ n, size = 30, className }: { n: number; size?: number; className?: string }) {
  return (
    <span className={cx('inline-flex gap-1', className)} aria-label={`${n} de 3 estrellas`}>
      {[0, 1, 2].map((i) => (
        <span key={i} style={{ width: size, height: size }} className="inline-flex">
          <IconStar className={cx('size-full', i < n ? 'fill-[#ffd23f] text-[#ffd23f]' : 'text-white/25')} />
        </span>
      ))}
    </span>
  );
}

function Key({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-[42px] min-w-[42px] items-center justify-center rounded-[10px] border-b-4 border-white/30 bg-white/15 px-3 font-sans text-[20px] font-bold text-white">{children}</kbd>;
}

function Controls() {
  const item = (keys: string[], label: string) => (
    <div className="flex items-center gap-3">
      <span className="flex gap-1.5">
        {keys.map((k) => (
          <Key key={k}>{k}</Key>
        ))}
      </span>
      <span className="text-[19px] text-white/85">{label}</span>
    </div>
  );
  return (
    <div className="grid grid-cols-[auto_auto] gap-x-9 gap-y-2.5">
      {item(['W', '↑'], 'Acelerar')}
      {item(['A', '←'], 'Echarse atrás')}
      {item(['S', '↓'], 'Frenar / reversa')}
      {item(['D', '→'], 'Echarse alante')}
      {item(['R'], 'Reiniciar')}
      {item(['Esc'], 'Pausa · M silencio')}
    </div>
  );
}

function SoundButton({ muted, onMute }: { muted: boolean; onMute(): void }) {
  return (
    <button type="button" onClick={onMute} className="pointer-events-auto rounded-xl border border-white/20 bg-black/40 px-4 py-2 text-[18px] font-semibold text-white/85 hover:bg-black/60" data-testid="moto-mute">
      {muted ? 'Sonido: apagado (M)' : 'Sonido: encendido (M)'}
    </button>
  );
}

// ───────────────────────── level select + ranking ─────────────────────────
function LevelSelect(p: {
  levels: Levels;
  stars: number;
  selected: string;
  onSelect(id: string): void;
  onPlay(id: string): void;
  starting: boolean;
  signedIn: boolean;
  progressState: 'loading' | 'ready' | 'error';
  onRetry(): void;
  garage: MotoGarage | null;
  onGarage(): void;
  muted: boolean;
  onMute(): void;
}) {
  const def = levelById(p.selected) ?? LEVELS[0];
  const open = def.unlock <= p.stars;
  const mine = p.levels[def.id] ?? { stars: 0, bestMs: null };
  useEffect(() => {
    if (open) document.querySelector<HTMLButtonElement>('[data-testid="moto-play"]')?.focus();
  }, [open, def.id]);
  return (
    <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_20%_0%,#3a1020_0%,#0b0d16_55%,#05070d_100%)]" data-testid="moto-menu">
      <div className="pointer-events-auto absolute left-[90px] top-[54px] flex items-center gap-4 text-[20px] font-semibold text-white/80">
        <Link to="/juegos/moto-rd" className="flex items-center gap-3 rounded-xl px-3 py-2 hover:bg-white/10">
          <IconArrowLeft className="size-6" /> DominicanGames
        </Link>
      </div>
      <div className="absolute left-[100px] top-[110px] flex w-[1720px] items-end justify-between">
        <Title size={110} />
        <div className="flex items-center gap-6 pb-3">
          <div className="text-right">
            <p className="text-[16px] font-bold uppercase tracking-[0.22em] text-white/55">Tus estrellas</p>
            <p className="flex items-center justify-end gap-2 font-display text-[46px] leading-none" data-testid="moto-total-stars">
              <IconStar className="size-10 fill-[#ffd23f] text-[#ffd23f]" /> {p.stars}
              <span className="text-[24px] text-white/45">/ {LEVELS.length * 3}</span>
            </p>
          </div>
          {p.garage && (
            <div className="text-right">
              <p className="text-[16px] font-bold uppercase tracking-[0.22em] text-white/55">Monedas</p>
              <p className="font-display text-[46px] leading-none text-[#ffd23f]" data-testid="moto-coins">
                {fmt(p.garage.coins)}
              </p>
            </div>
          )}
          <BigButton onClick={p.onGarage} testId="moto-garage-open">
            <IconSettings className="size-8" /> Taller
          </BigButton>
        </div>
      </div>

      <div className="absolute left-[100px] top-[270px] grid w-[1040px] grid-cols-4 gap-4" role="list" aria-label="Rutas">
        {LEVELS.map((l) => {
          const lv = p.levels[l.id] ?? { stars: 0, bestMs: null };
          const locked = l.unlock > p.stars;
          const sel = l.id === def.id;
          return (
            <button
              key={l.id}
              type="button"
              role="listitem"
              onClick={() => p.onSelect(l.id)}
              onDoubleClick={() => !locked && p.onPlay(l.id)}
              data-testid={`moto-level-${l.id}`}
              data-locked={locked ? '1' : '0'}
              className={cx(
                'pointer-events-auto relative flex h-[188px] flex-col justify-between overflow-hidden rounded-[24px] border-2 p-5 text-left transition',
                sel ? 'border-[#ff5d73] bg-white/[0.1]' : 'border-white/10 bg-white/[0.04] hover:border-white/30',
                locked && 'opacity-60',
              )}
            >
              <div>
                <p className="font-display text-[36px] leading-none text-white/30">{l.n}</p>
                <p className="mt-1 text-[24px] font-bold leading-tight">{l.name}</p>
                <p className="text-[16px] text-white/55">{l.place}</p>
              </div>
              {locked ? (
                <p className="flex items-center gap-2 text-[19px] font-semibold text-white/70">
                  <IconLock className="size-6" /> {l.unlock} ★ para abrir
                </p>
              ) : (
                <div className="flex items-center justify-between">
                  <Stars n={lv.stars} size={26} />
                  <span className="font-mono text-[18px] text-white/70">{lv.bestMs !== null ? fmtTime(lv.bestMs) : '—'}</span>
                </div>
              )}
            </button>
          );
        })}
      </div>

      <div className="absolute bottom-[70px] left-[100px] w-[1040px]">
        <div className="mb-3 min-h-[30px] text-[19px] leading-relaxed text-white/75">
          {p.progressState === 'error' && (
            <p className="text-[#ffb74d]">
              No pudimos cargar tu progreso.{' '}
              <button type="button" className="pointer-events-auto underline" onClick={p.onRetry}>
                Reintentar
              </button>
            </p>
          )}
          {!p.signedIn && (
            <p>
              Juegas como invitado: tus estrellas se guardan en este navegador y puedes poner tu apodo en el ranking.{' '}
              <Link className="pointer-events-auto font-semibold text-[#ffd23f] underline-offset-4 hover:underline" to="/registro?next=/juegos/moto-rd/jugar">
                Crea tu cuenta gratis
              </Link>{' '}
              para el taller, los logros y guardar tu progreso.
            </p>
          )}
        </div>
        <div className="flex items-center justify-between rounded-[26px] border border-white/10 bg-black/45 px-8 py-5 backdrop-blur-sm">
          <div>
            <p className="mb-3 flex items-center gap-3 text-[16px] font-bold uppercase tracking-[0.22em] text-white/55">
              <IconKeyboard className="size-6" /> Controles
            </p>
            <Controls />
          </div>
          <SoundButton muted={p.muted} onMute={p.onMute} />
        </div>
      </div>

      <Panel className="absolute right-[100px] top-[270px] flex h-[740px] w-[620px] flex-col p-8">
        <p className="text-[16px] font-bold uppercase tracking-[0.22em] text-[#ff8a96]">
          Ruta {def.n} · {def.place}
        </p>
        <p className="mt-1 text-[40px] font-bold leading-tight" data-testid="moto-selected-name">
          {def.name}
        </p>
        <p className="mt-2 text-[20px] leading-snug text-white/75">{def.blurb}</p>
        <div className="mt-4 flex items-center gap-6 text-[19px] text-white/75">
          <Stars n={mine.stars} size={28} />
          <span>
            ★★ {def.stars[0]} s · ★★★ {def.stars[1]} s
          </span>
          {mine.bestMs !== null && <span className="font-mono">Récord {fmtTime(mine.bestMs)}</span>}
        </div>
        <div className="mt-5">
          {open ? (
            <BigButton primary onClick={() => p.onPlay(def.id)} disabled={p.starting} testId="moto-play" className="w-full">
              {p.starting ? <Spinner className="size-8" /> : <IconPlay className="size-8" />} Jugar
            </BigButton>
          ) : (
            <p className="flex h-[80px] items-center justify-center gap-3 rounded-[22px] border-2 border-dashed border-white/20 text-[22px] font-semibold text-white/70">
              <IconLock className="size-7" /> Consigue {def.unlock - p.stars} ★ más para abrir esta ruta
            </p>
          )}
        </div>
        <div className="mt-6 min-h-0 flex-1">
          <LevelBoard levelId={def.id} />
        </div>
      </Panel>
    </div>
  );
}

function LevelBoard({ levelId, compact = false }: { levelId: string; compact?: boolean }) {
  const [period, setPeriod] = useState<MotoPeriod>('all');
  const [data, setData] = useState<MotoLeaderboard | null>(null);
  const [failed, setFailed] = useState(false);
  const user = useAuth((s) => s.user);
  useEffect(() => {
    let live = true;
    setData(null);
    setFailed(false);
    Api.motoLeaderboard(levelId, period, compact ? 6 : 8)
      .then((d) => live && setData(d))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [levelId, period, compact, user?.id]);
  return (
    <div data-testid="moto-board">
      <div className="mb-3 flex items-center gap-3">
        <IconTrophy className="size-7 text-[#ffd23f]" />
        <p className="flex-1 text-[22px] font-bold">Ranking</p>
        <div className="pointer-events-auto flex rounded-xl bg-white/10 p-1 text-[16px] font-semibold">
          {(['all', 'week', 'day'] as const).map((pp) => (
            <button key={pp} type="button" onClick={() => setPeriod(pp)} className={cx('rounded-lg px-3 py-1', period === pp ? 'bg-white text-[#1b1e23]' : 'text-white/75 hover:text-white')}>
              {pp === 'all' ? 'Siempre' : pp === 'week' ? 'Semana' : 'Hoy'}
            </button>
          ))}
        </div>
      </div>
      {failed ? (
        <p className="text-[18px] text-white/60">No pudimos cargar el ranking.</p>
      ) : !data ? (
        <Spinner className="size-8" />
      ) : data.entries.length === 0 ? (
        <p className="text-[19px] text-white/65">Todavía nadie ha terminado esta ruta. ¡Sé el primero!</p>
      ) : (
        <ol className="space-y-1">
          {data.entries.map((e) => (
            <li key={`${e.rank}-${e.name}-${e.at}`} className="flex items-center gap-3 rounded-xl px-2 py-1.5 odd:bg-white/[0.05]">
              <span className={cx('w-8 text-center font-display text-[24px]', e.rank === 1 ? 'text-[#ffd23f]' : 'text-white/60')}>{e.rank}</span>
              {e.guest ? <span className="flex size-9 items-center justify-center rounded-full bg-white/10 text-[16px] font-bold text-white/70">{e.name.slice(0, 1).toUpperCase()}</span> : <Avatar avatar={e.avatar} username={e.name} className="size-9" />}
              <span className="min-w-0 flex-1 truncate text-[20px] font-semibold">
                {e.name}
                {e.guest && <span className="ml-2 align-middle text-[12px] font-bold uppercase tracking-wider text-white/45">inv.</span>}
              </span>
              <span className="font-mono text-[20px] tabular-nums">{fmtTime(e.timeMs)}</span>
            </li>
          ))}
        </ol>
      )}
      {data?.me && (
        <p className="mt-3 text-[17px] text-white/65">
          Tu mejor tiempo: {fmtTime(data.me.bestMs)}
          {data.me.rank ? ` · puesto ${data.me.rank}` : ''}
        </p>
      )}
      <p className="mt-3 text-[14px] text-white/45">Solo cuentan partidas que el servidor vuelve a correr y comprueba.</p>
    </div>
  );
}

// ───────────────────────── garage ─────────────────────────
function Bar({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center gap-4 text-[18px]">
      <span className="w-[130px] text-white/70">{label}</span>
      <span className="h-3 flex-1 overflow-hidden rounded-full bg-white/10">
        <span className="block h-full rounded-full bg-gradient-to-r from-[#ff5d73] to-[#ffd23f]" style={{ width: `${Math.round(Math.min(1, value) * 100)}%` }} />
      </span>
    </div>
  );
}

function Garage({ garage, signedIn, stars, onChange, onBack }: { garage: MotoGarage | null; signedIn: boolean; stars: number; onChange(g: MotoGarage): void; onBack(): void }) {
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.code === 'Escape' && onBack();
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [onBack]);
  const act = async (key: string, f: () => Promise<{ garage: MotoGarage }>) => {
    setBusy(key);
    setMsg('');
    try {
      onChange((await f()).garage);
    } catch (e) {
      setMsg(errorMessage(e));
    } finally {
      setBusy('');
    }
  };
  if (!signedIn || !garage)
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-[#05070d]/95" data-testid="moto-garage">
        <Panel className="w-[900px] p-14 text-center">
          <p className="font-display text-[80px] leading-none">EL TALLER</p>
          <p className="mt-6 text-[24px] leading-relaxed text-white/80">
            {signedIn ? 'Cargando tu taller…' : 'Con una cuenta DominicanGames (gratis) ganas monedas en cada ruta y las cambias por mejoras de motor, suspensión y gomas, motores nuevos y pinturas. Todo queda guardado en el servidor.'}
          </p>
          <div className="mt-10 flex justify-center gap-4">
            {!signedIn && (
              <Link to="/registro?next=/juegos/moto-rd/jugar" className="pointer-events-auto inline-flex h-[80px] items-center rounded-[22px] bg-gradient-to-b from-[#ff5d73] to-[#d42a45] px-10 text-[26px] font-extrabold uppercase tracking-[0.08em]">
                Crear cuenta
              </Link>
            )}
            <BigButton onClick={onBack} testId="moto-garage-back">
              Volver
            </BigButton>
          </div>
        </Panel>
      </div>
    );
  const cfg: BikeConfig = { bike: garage.bike as BikeId, upgrades: { motor: garage.upgrades.motor ?? 0, suspension: garage.upgrades.suspension ?? 0, gomas: garage.upgrades.gomas ?? 0 } };
  const st = bikeStats(cfg);
  const max = bikeStats({ bike: 'cross', upgrades: { motor: MAX_LEVEL, suspension: MAX_LEVEL, gomas: MAX_LEVEL } });
  return (
    <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_80%_0%,#10203a_0%,#0b0d16_55%,#05070d_100%)]" data-testid="moto-garage">
      <div className="absolute left-[100px] top-[60px] flex w-[1720px] items-center justify-between">
        <div className="flex items-center gap-6">
          <button type="button" onClick={onBack} className="pointer-events-auto flex items-center gap-3 rounded-xl px-3 py-2 text-[22px] font-semibold text-white/80 hover:bg-white/10" data-testid="moto-garage-back">
            <IconArrowLeft className="size-7" /> Rutas
          </button>
          <p className="font-display text-[84px] leading-none">EL TALLER</p>
        </div>
        <div className="text-right">
          <p className="text-[16px] font-bold uppercase tracking-[0.22em] text-white/55">Monedas del juego</p>
          <p className="font-display text-[56px] leading-none text-[#ffd23f]" data-testid="moto-garage-coins">
            {fmt(garage.coins)}
          </p>
        </div>
      </div>
      {msg && <p className="absolute left-[100px] top-[170px] text-[20px] text-[#ff8a80]">{msg}</p>}

      <div className="absolute left-[100px] top-[220px] grid w-[1720px] grid-cols-[1fr_1fr] gap-8">
        <Panel className="p-8">
          <p className="mb-5 text-[18px] font-bold uppercase tracking-[0.22em] text-white/60">Motores</p>
          <div className="space-y-3">
            {BIKE_IDS.map((id) => {
              const b = BIKES[id];
              const owned = garage.bikes.includes(id);
              const current = garage.bike === id;
              const locked = stars < b.stars;
              return (
                <div key={id} className={cx('flex items-center gap-5 rounded-2xl border-2 px-5 py-4', current ? 'border-[#ff5d73] bg-white/[0.08]' : 'border-white/10')} data-testid={`moto-bike-${id}`}>
                  <div className="flex-1">
                    <p className="text-[26px] font-bold">{b.name}</p>
                    <p className="text-[17px] leading-snug text-white/65">{b.description}</p>
                  </div>
                  {current ? (
                    <span className="flex items-center gap-2 text-[20px] font-bold text-[#9ff2a6]">
                      <IconCheck className="size-6" /> En uso
                    </span>
                  ) : owned ? (
                    <SmallButton busy={busy === `bike-${id}`} onClick={() => void act(`bike-${id}`, () => Api.motoBike(id))}>
                      Usar
                    </SmallButton>
                  ) : locked ? (
                    <span className="flex items-center gap-2 text-[18px] text-white/60">
                      <IconLock className="size-5" /> {b.stars} ★
                    </span>
                  ) : (
                    <SmallButton busy={busy === `bike-${id}`} disabled={garage.coins < b.price} onClick={() => void act(`bike-${id}`, () => Api.motoBike(id))}>
                      Comprar · {fmt(b.price)}
                    </SmallButton>
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-7 space-y-3">
            <Bar label="Fuerza" value={st.torque / max.torque} />
            <Bar label="Velocidad" value={st.topSpeed / max.topSpeed} />
            <Bar label="Agarre" value={st.grip / max.grip} />
            <Bar label="Control aire" value={st.leanAir / max.leanAir} />
          </div>
        </Panel>

        <div className="space-y-8">
          <Panel className="p-8">
            <p className="mb-5 text-[18px] font-bold uppercase tracking-[0.22em] text-white/60">Mejoras de tu {BIKES[cfg.bike].name}</p>
            <p className="-mt-3 mb-4 text-[16px] text-white/50">Las mejoras son de todos tus motores.</p>
            <div className="space-y-4">
              {PARTS.map((part) => {
                const lvl = cfg.upgrades[part];
                const price = lvl < MAX_LEVEL ? UPGRADE_PRICES[lvl] : null;
                return (
                  <div key={part} className="flex items-center gap-5" data-testid={`moto-part-${part}`}>
                    <div className="w-[300px]">
                      <p className="text-[24px] font-bold">{PART_INFO[part].name}</p>
                      <p className="text-[16px] text-white/60">{PART_INFO[part].description}</p>
                    </div>
                    <div className="flex flex-1 gap-1.5" aria-label={`Nivel ${lvl} de ${MAX_LEVEL}`}>
                      {Array.from({ length: MAX_LEVEL }, (_, i) => (
                        <span key={i} className={cx('h-5 flex-1 rounded', i < lvl ? 'bg-[#ffd23f]' : 'bg-white/12')} />
                      ))}
                    </div>
                    {price === null ? (
                      <span className="w-[200px] text-center text-[20px] font-bold text-[#9ff2a6]">Al máximo</span>
                    ) : (
                      <SmallButton className="w-[200px]" busy={busy === `part-${part}`} disabled={garage.coins < price} onClick={() => void act(`part-${part}`, () => Api.motoUpgrade(part))}>
                        Mejorar · {fmt(price)}
                      </SmallButton>
                    )}
                  </div>
                );
              })}
            </div>
          </Panel>
          <Panel className="p-8">
            <p className="mb-5 text-[18px] font-bold uppercase tracking-[0.22em] text-white/60">Pintura</p>
            <div className="grid grid-cols-4 gap-3">
              {PAINTS.map((pt) => {
                const owned = garage.paints.includes(pt.id) || pt.price === 0;
                const current = garage.paint === pt.id;
                return (
                  <button
                    key={pt.id}
                    type="button"
                    disabled={!!busy || (!owned && garage.coins < pt.price)}
                    onClick={() => !current && void act(`paint-${pt.id}`, () => Api.motoPaint(pt.id))}
                    data-testid={`moto-paint-${pt.id}`}
                    className={cx('pointer-events-auto flex items-center gap-3 rounded-2xl border-2 px-3 py-2.5 text-left transition disabled:opacity-45', current ? 'border-[#ff5d73] bg-white/[0.08]' : 'border-white/10 hover:border-white/30')}
                  >
                    <span className="size-9 shrink-0 rounded-full border-2 border-white/30" style={{ background: pt.id === 'bandera' ? 'linear-gradient(135deg,#002d62 0 40%,#fff 40% 60%,#ce1126 60%)' : pt.color }} />
                    <span className="min-w-0">
                      <span className="block truncate text-[18px] font-semibold">{pt.name}</span>
                      <span className="block text-[15px] text-white/55">{current ? 'En uso' : owned ? 'Tuya' : `${fmt(pt.price)} monedas`}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </Panel>
        </div>
      </div>
      <p className="absolute bottom-[34px] left-[100px] text-[16px] text-white/50">Las monedas son solo del juego: se ganan jugando y no se compran con dinero real.</p>
    </div>
  );
}

function SmallButton({ children, onClick, busy, disabled, className }: { children: ReactNode; onClick(): void; busy?: boolean; disabled?: boolean; className?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={busy || disabled} className={cx('pointer-events-auto inline-flex h-[56px] items-center justify-center gap-2 rounded-2xl bg-white px-6 text-[20px] font-extrabold text-[#1b1e23] transition hover:bg-[#ffd23f] disabled:cursor-not-allowed disabled:opacity-40', className)}>
      {busy && <Spinner className="size-5" />}
      {children}
    </button>
  );
}

// ───────────────────────── in-game overlays ─────────────────────────
function Paused({ onResume, onRestart, onMenu, muted, onMute }: { onResume(): void; onRestart(): void; onMenu(): void; muted: boolean; onMute(): void }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/55" data-testid="moto-paused">
      <Panel className="w-[760px] p-12 text-center">
        <p className="font-display text-[110px] leading-none">PAUSA</p>
        <div className="mt-10 flex flex-col items-center gap-4">
          <BigButton primary autoFocus onClick={onResume} testId="moto-resume">
            <IconPlay className="size-8" /> Continuar (Esc)
          </BigButton>
          <div className="flex gap-4">
            <BigButton onClick={onRestart}>Reiniciar (R)</BigButton>
            <BigButton onClick={onMenu} testId="moto-paused-menu">
              Rutas
            </BigButton>
          </div>
          <div className="pt-4">
            <SoundButton muted={muted} onMute={onMute} />
          </div>
        </div>
      </Panel>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-2xl bg-white/[0.06] px-5 py-3">
      <p className="text-[15px] font-bold uppercase tracking-[0.16em] text-white/55">{label}</p>
      <p className="font-display text-[32px] leading-tight tabular-nums">{value}</p>
    </div>
  );
}

function Results({ run, submit, signedIn, levels, onAgain, onNext, onMenu, onNamed, runTicket }: { run: FinishedRun; submit: Submit; signedIn: boolean; levels: Levels; onAgain(): void; onNext: (() => void) | null; onMenu(): void; onNamed(r: { rank: number | null; weekRank: number | null; dayRank: number | null }): void; runTicket: Ticket | null }) {
  const def = levelById(run.levelId) as LevelDef;
  const s = run.stats;
  const ms = Math.round((run.ticks * 1000) / 120);
  const res = submit.kind === 'done' ? submit.res : null;
  const localStars = s.finished ? starsFor(def, run.ticks / 120) : 0;
  const shownStars = res?.status === 'verified' ? res.stars : localStars;
  const best = levels[def.id]?.bestMs ?? null;
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/55" data-testid="moto-results" data-finished={s.finished ? '1' : '0'}>
      <Panel className="flex w-[1640px] gap-12 p-12">
        <div className="flex-1">
          <p className={cx('text-[22px] font-bold uppercase tracking-[0.3em]', s.finished ? 'text-[#7dffa8]' : 'text-[#ff8a80]')}>
            {s.finished ? `¡Llegaste! · ${def.name}` : `¡Te caíste! · ${def.name}`}
          </p>
          {s.finished ? (
            <div className="mt-3 flex items-end gap-8">
              <p className="font-display text-[140px] leading-[0.9] tabular-nums" data-testid="moto-time">
                {fmtTime(ms)}
              </p>
              <Stars n={shownStars} size={64} className="mb-4" />
              {res?.newRecord && <span className="mb-6 rounded-xl bg-[#ffd23f] px-4 py-1.5 text-[22px] font-extrabold uppercase tracking-wider text-[#1b1e23]">¡Nuevo récord!</span>}
            </div>
          ) : (
            <p className="mt-3 text-[30px] text-white/80">Cuida la cabeza: inclínate para aterrizar con las dos gomas.</p>
          )}
          <p className="mt-2 text-[22px] text-white/65">
            {s.finished ? `★★ bajo ${def.stars[0]} s · ★★★ bajo ${def.stars[1]} s` : ''}
            {best !== null && s.finished ? ` · tu récord: ${fmtTime(best)}` : ''}
          </p>
          <div className="mt-6 grid grid-cols-4 gap-3">
            <Stat label="Acrobacias" value={fmt(s.trickPoints)} />
            <Stat label="Mortales" value={fmt(s.flips)} />
            <Stat label="Monedas" value={fmt(s.coins)} />
            <Stat label="Caballito" value={`${(s.longestWheelieMs / 1000).toLocaleString('es-DO', { maximumFractionDigits: 1 })} s`} />
          </div>
          <div className="mt-6 min-h-[120px]">
            <SubmitBox submit={submit} signedIn={signedIn} runTicket={runTicket} onNamed={onNamed} />
          </div>
          <div className="mt-6 flex gap-4">
            {s.finished && onNext ? (
              <BigButton primary autoFocus onClick={onNext} testId="moto-next">
                <IconPlay className="size-8" /> Siguiente ruta
              </BigButton>
            ) : null}
            <BigButton primary={!s.finished || !onNext} autoFocus={!s.finished || !onNext} onClick={onAgain} testId="moto-again">
              Otra vez (R)
            </BigButton>
            <BigButton onClick={onMenu} testId="moto-menu-btn">
              Rutas (Esc)
            </BigButton>
          </div>
        </div>
        <div className="w-[560px] border-l border-white/10 pl-12">
          <LevelBoard levelId={def.id} compact key={submit.kind === 'done' ? `${def.id}-done-${submit.ranks?.rank ?? ''}` : def.id} />
        </div>
      </Panel>
    </div>
  );
}

function SubmitBox({ submit, signedIn, runTicket, onNamed }: { submit: Submit; signedIn: boolean; runTicket: Ticket | null; onNamed(r: { rank: number | null; weekRank: number | null; dayRank: number | null }): void }) {
  const [nick, setNick] = useState(() => store.get(KEY_NICK, ''));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const line = (icon: ReactNode, text: ReactNode, tone = 'text-white/85') => (
    <p className={cx('flex items-center gap-3 text-[22px]', tone)} data-testid="moto-submit-status">
      {icon}
      <span>{text}</span>
    </p>
  );
  switch (submit.kind) {
    case 'none':
      return null;
    case 'offline':
      return line(null, 'Esta partida no cuenta para el ranking: no había conexión con el servidor cuando empezó.', 'text-[#ffb74d]');
    case 'saving':
      return line(<Spinner className="size-7" />, 'El servidor está comprobando tu partida…');
    case 'error':
      return line(null, submit.message, 'text-[#ff8a80]');
    case 'done': {
      const r = submit.res;
      if (r.status !== 'verified') return line(null, 'No pudimos validar esta partida, así que no cuenta.', 'text-[#ff8a80]');
      const ranks = submit.ranks ?? { rank: r.rank, weekRank: r.weekRank, dayRank: r.dayRank };
      const rankText = ranks.rank ? <>Puesto <b>{ranks.rank}</b> de siempre{ranks.weekRank ? ` · ${ranks.weekRank} de la semana` : ''}{ranks.dayRank ? ` · ${ranks.dayRank} de hoy` : ''}</> : null;
      const parts: ReactNode[] = [];
      if (signedIn) parts.push(line(<IconCheck className="size-8 text-[#9ff2a6]" />, <>Partida verificada{r.coinsEarned > 0 ? <> · <b className="text-[#ffd23f]">+{fmt(r.coinsEarned)} monedas</b></> : ''}{rankText ? <> · {rankText}</> : ''}</>, 'text-white'));
      else if (!r.needsName || submit.ranks) parts.push(line(<IconCheck className="size-8 text-[#9ff2a6]" />, rankText ?? 'Partida verificada.', 'text-white'));
      if (r.unlocked.length > 0) parts.push(line(<IconTrophy className="size-7 text-[#ffd23f]" />, <>Logro desbloqueado: {r.unlocked.map((a) => a.title).join(', ')}</>, 'text-[#ffd23f]'));
      if (!signedIn && r.needsName && !submit.ranks && runTicket) {
        const save = async () => {
          const p = guestNameSchema.safeParse(nick);
          if (!p.success) return setErr(p.error.issues[0]?.message ?? 'Apodo no válido');
          setErr('');
          setBusy(true);
          try {
            const n = await Api.motoName(runTicket.t.runId, runTicket.t.secret, p.data);
            store.set(KEY_NICK, p.data);
            onNamed({ rank: n.rank, weekRank: n.weekRank, dayRank: n.dayRank });
          } catch (e) {
            setErr(errorMessage(e));
          } finally {
            setBusy(false);
          }
        };
        parts.push(
          <form
            key="nick"
            className="pointer-events-auto"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label htmlFor="moto-nick" className="text-[18px] font-bold uppercase tracking-[0.18em] text-white/70">
              Partida verificada: pon tu apodo en el ranking
            </label>
            <div className="mt-2 flex items-center gap-4">
              <input id="moto-nick" data-testid="moto-nick" value={nick} onChange={(e) => setNick(e.target.value)} maxLength={16} autoComplete="nickname" placeholder="Tu apodo" className="h-[64px] w-[380px] rounded-2xl border-2 border-white/25 bg-black/40 px-5 text-[26px] font-semibold text-white outline-none placeholder:text-white/35 focus:border-[#ff5d73]" />
              <button type="submit" disabled={busy} className="h-[64px] rounded-2xl bg-white px-7 text-[22px] font-extrabold uppercase tracking-wider text-[#1b1e23] hover:bg-[#ffd23f] disabled:opacity-50" data-testid="moto-save">
                Guardar
              </button>
            </div>
            {err && <p className="mt-2 text-[18px] text-[#ff8a80]">{err}</p>}
            <p className="mt-2 text-[17px] text-white/60">
              O{' '}
              <Link to="/registro?next=/juegos/moto-rd/jugar" className="font-semibold text-[#ffd23f] hover:underline">
                crea una cuenta gratis
              </Link>{' '}
              para ganar monedas, logros y usar el taller.
            </p>
          </form>,
        );
      }
      if (!signedIn && !r.needsName && r.finished === false) parts.push(line(null, 'Crea una cuenta gratis para ganar monedas del taller en cada partida.', 'text-white/65'));
      return <div className="space-y-2">{parts.map((p, i) => <div key={i}>{p}</div>)}</div>;
    }
  }
}

function Problem({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-[#05070d]">
      <Panel className="w-[900px] p-14 text-center">
        <DgMark className="mx-auto size-20" />
        <p className="mt-6 text-[44px] font-bold">{title}</p>
        <p className="mt-4 text-[24px] leading-relaxed text-white/75">{children}</p>
        <div className="mt-10 flex justify-center gap-4">
          <BigButton primary onClick={() => location.reload()}>
            Reintentar
          </BigButton>
          <Link to="/juegos/moto-rd" className="inline-flex h-[80px] items-center rounded-[22px] border-2 border-white/25 px-10 text-[26px] font-bold hover:bg-white/10">
            Volver
          </Link>
        </div>
      </Panel>
    </div>
  );
}

/** The window is smaller than the minimum 1280×720 (the run pauses until it is big enough again). */
function TooSmall({ w, h }: { w: number; h: number }) {
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#05070d]/95 p-8 text-center text-white" data-testid="moto-too-small">
      <div className="max-w-md">
        <p className="text-2xl font-bold">Agranda la ventana</p>
        <p className="mt-3 text-ink-300">
          Moto RD necesita al menos {MIN_W} × {MIN_H} px (ahora: {w} × {h}). Maximiza el navegador o sal de la pantalla dividida; la partida queda en pausa.
        </p>
        <Link to="/juegos/moto-rd" className="mt-6 inline-block text-sm font-semibold text-gold-300 hover:text-white">
          ← Volver a Moto RD
        </Link>
      </div>
    </div>
  );
}

function TouchOnly() {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-[#05070d] p-8 text-center text-white" data-testid="moto-touch">
      <div className="max-w-sm">
        <p className="text-2xl font-bold">Moto RD se juega en PC</p>
        <p className="mt-3 text-ink-300">Necesitas un teclado (flechas o WASD). Ábrelo desde una computadora para jugar.</p>
        <Link to="/juegos/moto-rd" className="mt-6 inline-block font-semibold text-gold-300 hover:text-white">
          ← Ver Moto RD
        </Link>
      </div>
    </div>
  );
}
