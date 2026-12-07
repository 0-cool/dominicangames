import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { MotoLeaderboard, MotoPeriod, PublicGame } from '@sd/shared';
import { BIKES, BIKE_IDS, LEVELS, UPGRADE_PRICES, fmtTime } from '@sd/moto';
import { Api } from '../../lib/api.ts';
import { useAuth } from '../../lib/auth.ts';
import { fmtDate } from '../../lib/format.ts';
import { Avatar } from '../../components/brand/Avatar.tsx';
import { SectionHeading } from '../../components/platform.tsx';
import { IconBolt, IconKeyboard, IconMoto, IconPlay, IconStar, IconTrophy, LinkButton, Spinner, cx } from '../../components/ui.tsx';

/**
 * Moto RD — game-specific sections of its catalog page: how to play, the eight routes, the garage, the real
 * per-route rankings (server-verified runs only) and FAQ.
 */
const BIKE_NAMES: Record<string, string> = Object.fromEntries(BIKE_IDS.map((b) => [b, BIKES[b].name]));

const FAQ: [string, string][] = [
  ['¿Cuánto cuesta?', 'Nada. Moto RD es gratis y se puede jugar sin cuenta. Las monedas del taller son solo del juego: no se compran con dinero real.'],
  ['¿Para qué sirve la cuenta?', 'Con una cuenta DominicanGames (gratis) tu progreso de estrellas, tus monedas y tu taller se guardan en el servidor, ganas logros que suman puntos DominicanGames y sales en los rankings con tu nombre.'],
  ['¿Cómo funcionan los rankings?', 'Cada ruta tiene su ranking por tiempo. El servidor vuelve a correr tu partida con los mismos controles y la misma moto; solo cuenta si da exactamente el mismo resultado. Los invitados aparecen con el apodo que eligen.'],
  ['¿Se puede jugar en el celular?', 'No. Moto RD está hecho para computadora con teclado (pantalla de al menos 1280 × 720).'],
];

function Feature({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="card p-6">
      <span className="flex size-11 items-center justify-center rounded-xl bg-[#e8364f]/12 text-[#ff8a96]">{icon}</span>
      <h3 className="mt-4 font-semibold text-white">{title}</h3>
      <div className="mt-2 text-sm leading-relaxed text-ink-300">{children}</div>
    </div>
  );
}

function Rankings() {
  const user = useAuth((s) => s.user);
  const [level, setLevel] = useState(LEVELS[0].id);
  const [period, setPeriod] = useState<MotoPeriod>('all');
  const [data, setData] = useState<MotoLeaderboard | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setData(null);
    setFailed(false);
    Api.motoLeaderboard(level, period, 10)
      .then(setData)
      .catch(() => setFailed(true));
  }, [level, period, user?.id]);
  return (
    <div className="card p-7" data-testid="moto-records">
      <div className="mb-4 flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-xl bg-gold-400/10 text-gold-300">
          <IconTrophy className="size-5" />
        </span>
        <div className="flex-1">
          <h3 className="font-semibold text-white">Rankings por ruta</h3>
          <p className="text-xs text-ink-400">Partidas verificadas por el servidor · mejor tiempo de cada jugador</p>
        </div>
        <div className="flex rounded-xl bg-white/[0.06] p-1 text-sm font-semibold">
          {(['all', 'week', 'day'] as const).map((p) => (
            <button key={p} type="button" onClick={() => setPeriod(p)} className={cx('rounded-lg px-3 py-1.5 transition', period === p ? 'bg-white text-ink-950' : 'text-ink-300 hover:text-white')}>
              {p === 'all' ? 'Siempre' : p === 'week' ? 'Semana' : 'Hoy'}
            </button>
          ))}
        </div>
      </div>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {LEVELS.map((l) => (
          <button key={l.id} type="button" onClick={() => setLevel(l.id)} className={cx('rounded-lg px-2.5 py-1 text-xs font-semibold transition', level === l.id ? 'bg-[#e8364f] text-white' : 'bg-white/[0.06] text-ink-300 hover:text-white')}>
            {l.n}. {l.name}
          </button>
        ))}
      </div>
      {failed ? (
        <p className="py-8 text-center text-sm text-ink-400">No pudimos cargar el ranking. Intenta de nuevo más tarde.</p>
      ) : !data ? (
        <div className="flex justify-center py-10">
          <Spinner className="size-7" />
        </div>
      ) : data.entries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/10 px-4 py-10 text-center">
          <p className="text-sm font-medium text-ink-200">Todavía nadie ha terminado esta ruta{period === 'all' ? '' : period === 'week' ? ' esta semana' : ' hoy'}.</p>
          <p className="mt-1 text-xs text-ink-400">El ranking se llena con partidas reales. ¡Sé el primero!</p>
        </div>
      ) : (
        <ol className="space-y-1">
          {data.entries.map((e) => (
            <li key={`${e.rank}-${e.name}-${e.at}`} className="flex items-center gap-3 rounded-xl px-2 py-2 odd:bg-white/[0.025]">
              <span className={cx('w-6 text-center font-brand text-sm font-bold', e.rank === 1 ? 'text-gold-300' : e.rank === 2 ? 'text-ink-200' : e.rank === 3 ? 'text-sun-300' : 'text-ink-500')}>{e.rank}</span>
              {e.guest ? <span className="flex size-8 items-center justify-center rounded-full bg-white/[0.08] text-xs font-bold text-ink-300">{e.name.slice(0, 1).toUpperCase()}</span> : <Avatar avatar={e.avatar} username={e.name} className="size-8" />}
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink-100">
                {e.name}
                {e.guest && <span className="ml-2 rounded bg-white/[0.07] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-ink-400">Invitado</span>}
              </span>
              <span className="text-xs text-ink-500">{BIKE_NAMES[e.bike] ?? e.bike}</span>
              <span className="text-xs text-ink-500">{fmtDate(e.at)}</span>
              <span className="w-20 text-right font-mono text-sm text-ink-100">{fmtTime(e.timeMs)}</span>
            </li>
          ))}
        </ol>
      )}
      {data?.me && (
        <p className="mt-4 text-sm text-ink-300">
          Tu mejor tiempo: <b className="text-white">{fmtTime(data.me.bestMs)}</b>
          {data.me.rank ? ` · puesto ${data.me.rank}` : ''}
        </p>
      )}
    </div>
  );
}

export default function MotoDetailSections({ game }: { game: PublicGame }) {
  const user = useAuth((s) => s.user);
  return (
    <>
      <section className="border-t border-white/[0.06] py-20" id="como-se-juega">
        <div className="mx-auto max-w-[1240px] px-8">
          <SectionHeading eyebrow="Cómo se juega" title="Acelera, inclínate y no te caigas de cabeza">
            Moto RD es un juego de física en 2D: el motor empuja la goma de atrás, el peso cuenta y cada loma es distinta. Llega a la meta lo más rápido posible sin voltearte.
          </SectionHeading>
          <div className="grid grid-cols-3 gap-5">
            <Feature icon={<IconKeyboard className="size-6" />} title="Controles">
              <ul className="space-y-1.5">
                <li><b className="text-white">W / ↑ / Espacio</b> acelerar · <b className="text-white">S / ↓</b> frenar (y reversa)</li>
                <li><b className="text-white">A / ←</b> echarse atrás · <b className="text-white">D / →</b> echarse alante</li>
                <li><b className="text-white">R</b> reiniciar · <b className="text-white">Esc</b> pausa · <b className="text-white">M</b> silencio</li>
                <li>Solo PC, mínimo 1280 × 720.</li>
              </ul>
            </Feature>
            <Feature icon={<IconStar className="size-6" />} title="Estrellas">
              Llegar a la meta da 1 estrella; bajar del tiempo de plata da 2 y del tiempo de oro, 3. Las estrellas abren rutas nuevas y motores mejores en el taller.
            </Feature>
            <Feature icon={<IconBolt className="size-6" />} title="Acrobacias y combos">
              Mortales hacia atrás o hacia alante en el aire, vuelos largos y caballitos dan puntos de acrobacia. Encadénalos rápido y el combo sube hasta <b className="text-white">×5</b>. Si te caes antes de aterrizar bien, no cuentan.
            </Feature>
          </div>
        </div>
      </section>

      <section className="border-t border-white/[0.06] bg-ink-900/40 py-20" id="rutas">
        <div className="mx-auto max-w-[1240px] px-8">
          <SectionHeading eyebrow="Las rutas" title="Ocho rutas por todo el país">
            Del Malecón al Pico Duarte. Cada ruta tiene su terreno: la arena de Baní resbala, las calles de Santiago tienen escalones y Constanza sube y sube.
          </SectionHeading>
          <div className="grid grid-cols-4 gap-5">
            {LEVELS.map((l) => (
              <div key={l.id} className="card flex flex-col p-5" data-testid={`moto-route-${l.id}`}>
                <p className="text-xs font-bold uppercase tracking-wider text-[#ff8a96]">
                  Ruta {l.n} · {l.place}
                </p>
                <p className="mt-1 font-semibold text-white">{l.name}</p>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-ink-300">{l.blurb}</p>
                <p className="mt-3 text-xs text-ink-400">
                  ★★ {l.stars[0]} s · ★★★ {l.stars[1]} s{l.unlock > 0 ? ` · se abre con ${l.unlock} ★` : ' · abierta'}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-white/[0.06] py-20" id="taller">
        <div className="mx-auto max-w-[1240px] px-8">
          <SectionHeading eyebrow="El taller" title="Tres motores y tus mejoras">
            Cada partida te da monedas del juego: las que recoges en la ruta, más por acrobacias y por estrellas. En el taller las cambias por mejoras (motor, suspensión y gomas, hasta nivel 5: {UPGRADE_PRICES.join(' · ')} monedas), motores nuevos y pinturas. Sin dinero real.
          </SectionHeading>
          <div className="grid grid-cols-3 gap-5">
            {BIKE_IDS.map((id) => {
              const b = BIKES[id];
              return (
                <Feature key={id} icon={<IconMoto className="size-6" />} title={b.name}>
                  <p>{b.description}</p>
                  <p className="mt-2 text-xs text-ink-400">{b.price === 0 ? 'La tienes desde el principio.' : `${b.price.toLocaleString('es-DO')} monedas · necesita ${b.stars} ★`}</p>
                </Feature>
              );
            })}
          </div>
          <p className="mt-5 text-sm text-ink-400">El taller necesita una cuenta: así tus monedas y mejoras quedan guardadas en el servidor. Los invitados juegan con la pasola de fábrica.</p>
        </div>
      </section>

      <section className="border-t border-white/[0.06] bg-ink-900/40 py-20" id="records">
        <div className="mx-auto grid max-w-[1240px] grid-cols-[1.5fr_1fr] gap-10 px-8">
          <Rankings />
          <div>
            <p className="brand-eyebrow mb-4">Preguntas</p>
            <div className="space-y-5">
              {FAQ.map(([q, a]) => (
                <div key={q}>
                  <p className="font-semibold text-white">{q}</p>
                  <p className="mt-1 text-sm leading-relaxed text-ink-300">{a}</p>
                </div>
              ))}
            </div>
            {game.launchPath && (
              <LinkButton to={game.launchPath} className="mt-8" data-testid="moto-play-bottom">
                <IconPlay className="size-5" /> Jugar ahora
              </LinkButton>
            )}
            {!user && (
              <p className="mt-4 text-sm text-ink-400">
                ¿Quieres guardar tu taller y ganar logros?{' '}
                <Link to="/registro?next=/juegos/moto-rd/jugar" className="font-semibold text-gold-300 hover:text-white">
                  Crea tu cuenta gratis
                </Link>
              </p>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
