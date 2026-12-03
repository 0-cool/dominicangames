import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { TRIVIA_CATEGORIES, TRIVIA_CATEGORY_LABELS, TRIVIA_CLASSIFICATIONS, TRIVIA_CONFIG, TRIVIA_DIFFICULTY_LABELS, type PublicGame, type TriviaDifficulty, type TriviaLeaderboard, type TriviaPeriod } from '@sd/shared';
import { Api } from '../../lib/api.ts';
import { useAuth } from '../../lib/auth.ts';
import { Avatar } from '../../components/brand/Avatar.tsx';
import { SectionHeading } from '../../components/platform.tsx';
import { IconKeyboard, IconPlay, IconShield, IconStar, IconTrophy, LinkButton, Spinner, cx } from '../../components/ui.tsx';
import { CategoryIcon } from './art.tsx';

/** ¿Qué tan dominicano eres? — sections of its catalog page: rules, categories, titles, real rankings and FAQ. */

const CATEGORY_TEXT: Record<(typeof TRIVIA_CATEGORIES)[number], string> = {
  gastronomia: 'Mangú, sancocho, la bandera, el concón y los dulces de la abuela.',
  expresiones: '¿Qué es un chin, una guagua o un boche? Palabras y dichos de aquí.',
  musica: 'Merengue, bachata, dembow, perico ripiao y sus grandes figuras.',
  deportes: 'Béisbol, LIDOM, Cooperstown y nuestros campeones olímpicos.',
  geografia: 'Pico Duarte, Lago Enriquillo, ríos, valles, islas y costas.',
  tradiciones: 'Carnaval, Diablo Cojuelo, la Altagracia y los símbolos patrios.',
  vida_cotidiana: 'El colmado, el motoconcho, el zafacón y cómo se dicen las cosas.',
  historia: 'La Trinitaria, la Restauración, las Mirabal y la Ciudad Colonial.',
  farandula: 'Apodos, premios Soberano, cine, Miss Universo, realities y las estrellas de aquí.',
};

const FAQ: [string, string][] = [
  ['¿Cuánto cuesta?', 'Nada. Es gratis y se puede jugar sin cuenta. Con una cuenta DominicanGames (también gratis) tus partidas salen con tu nombre, ganas logros que suman Puntos DominicanGames y ves tus estadísticas en tu panel.'],
  ['¿De dónde salen las preguntas?', 'Cada pregunta tiene una explicación y una fuente pública verificable (Wikipedia, UNESCO, MLB, World Athletics, medios dominicanos y sitios oficiales), que ves al responder.'],
  ['¿Se puede hacer trampa?', 'El servidor elige cada pregunta, baraja las opciones y no envía la respuesta hasta que respondes. Los puntos los calcula el servidor, no tu navegador.'],
  ['¿Funciona en el celular?', 'Sí: se juega en computadora, tableta o celular, con el mouse, el dedo o el teclado (1–4 o A–D).'],
];

function Feature({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="card p-6">
      <span className="flex size-11 items-center justify-center rounded-xl bg-dg-blue-500/15 text-dg-blue-300">{icon}</span>
      <h3 className="mt-4 font-semibold text-white">{title}</h3>
      <div className="mt-2 text-sm leading-relaxed text-ink-300">{children}</div>
    </div>
  );
}

function Records() {
  const user = useAuth((s) => s.user);
  const [period, setPeriod] = useState<TriviaPeriod>('all');
  const [data, setData] = useState<TriviaLeaderboard | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setData(null);
    setFailed(false);
    Api.triviaLeaderboard(period, 20)
      .then(setData)
      .catch(() => setFailed(true));
  }, [period, user?.id]);
  const labels: Record<TriviaPeriod, string> = { all: 'Global', week: '7 días', day: 'Hoy' };
  return (
    <div className="card p-6 sm:p-7" data-testid="trivia-records">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-xl bg-gold-400/10 text-gold-300">
          <IconTrophy className="size-5" />
        </span>
        <div className="flex-1">
          <h3 className="font-semibold text-white">Ranking</h3>
          <p className="text-xs text-ink-400">Mejor partida de cada jugador · puntuadas por el servidor</p>
        </div>
        <div className="flex rounded-xl bg-white/[0.06] p-1 text-sm font-semibold">
          {(['all', 'week', 'day'] as const).map((p) => (
            <button key={p} type="button" onClick={() => setPeriod(p)} className={cx('rounded-lg px-3 py-1.5 transition', period === p ? 'bg-white text-ink-950' : 'text-ink-300 hover:text-white')}>
              {labels[p]}
            </button>
          ))}
        </div>
      </div>
      {failed ? (
        <p className="py-8 text-center text-sm text-ink-400">No pudimos cargar el ranking. Intenta de nuevo más tarde.</p>
      ) : !data ? (
        <div className="flex justify-center py-10">
          <Spinner className="size-7" />
        </div>
      ) : data.entries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/10 px-4 py-10 text-center">
          <p className="text-sm font-medium text-ink-200">Todavía no hay nadie en el ranking.</p>
          <p className="mt-1 text-xs text-ink-400">Se llena con partidas reales. ¡Juega y sé el primero!</p>
        </div>
      ) : (
        <ol className="space-y-1">
          {data.entries.map((e) => (
            <li key={`${e.rank}-${e.name}`} className="flex items-center gap-3 rounded-xl px-2 py-2 odd:bg-white/[0.025]">
              <span className={cx('w-6 text-center font-brand text-sm font-bold', e.rank === 1 ? 'text-gold-300' : e.rank <= 3 ? 'text-ink-200' : 'text-ink-500')}>{e.rank}</span>
              {e.guest ? <span className="flex size-8 items-center justify-center rounded-full bg-white/[0.08] text-xs font-bold text-ink-300">{e.name.slice(0, 1).toUpperCase()}</span> : <Avatar avatar={e.avatar} username={e.name} className="size-8" />}
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink-100">
                {e.name}
                {e.guest && <span className="ml-2 rounded bg-white/[0.07] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-ink-400">Invitado</span>}
              </span>
              <span className="hidden text-xs text-ink-500 sm:inline">{e.correct} aciertos</span>
              <span className="w-20 text-right font-mono text-sm text-ink-100">{e.score.toLocaleString('es-DO')}</span>
            </li>
          ))}
        </ol>
      )}
      {data?.me && (
        <p className="mt-4 text-sm text-ink-300">
          Tu mejor partida: <b className="text-white">{data.me.best.toLocaleString('es-DO')}</b> pts
          {data.me.rank ? ` · puesto ${data.me.rank}` : ' · no apareces en el ranking (lo puedes cambiar en tu perfil)'}
        </p>
      )}
    </div>
  );
}

export default function TriviaDetailSections({ game }: { game: PublicGame }) {
  const user = useAuth((s) => s.user);
  return (
    <>
      <section className="border-t border-white/[0.06] py-20" id="como-se-juega">
        <div className="mx-auto max-w-[1240px] px-5 sm:px-8">
          <SectionHeading eyebrow="Cómo se juega" title="Una vida. Todas las preguntas que aguantes.">
            Cada pregunta tiene cuatro opciones y solo una es correcta. Aciertas y sigues; fallas y se acaba la partida, con la respuesta correcta y su explicación.
          </SectionHeading>
          <div className="grid gap-5 md:grid-cols-3">
            <Feature icon={<IconStar className="size-6" />} title="Puntos por dificultad">
              <ul className="space-y-1">
                {(Object.keys(TRIVIA_CONFIG.points) as TriviaDifficulty[]).map((d) => (
                  <li key={d} className="flex justify-between gap-4">
                    <span>
                      {TRIVIA_DIFFICULTY_LABELS[d]} ({Math.round(TRIVIA_CONFIG.weights[d] * 100)} % de las preguntas)
                    </span>
                    <b className="text-white">+{TRIVIA_CONFIG.points[d]}</b>
                  </li>
                ))}
              </ul>
            </Feature>
            <Feature icon={<IconTrophy className="size-6" />} title="Bonos por racha">
              <ul className="space-y-1">
                {TRIVIA_CONFIG.streakBonuses.map((b) => (
                  <li key={b.streak} className="flex justify-between gap-4">
                    <span>{b.streak} aciertos seguidos</span>
                    <b className="text-white">+{b.bonus.toLocaleString('es-DO')}</b>
                  </li>
                ))}
              </ul>
            </Feature>
            <Feature icon={<IconKeyboard className="size-6" />} title="Controles">
              Toca o haz clic en una opción, o usa el teclado: <b className="text-white">1–4</b> o <b className="text-white">A–D</b> para responder y <b className="text-white">Enter</b> para seguir. Sonidos con botón de silencio.
            </Feature>
          </div>
        </div>
      </section>

      <section className="border-t border-white/[0.06] bg-ink-900/40 py-20" id="categorias">
        <div className="mx-auto max-w-[1240px] px-5 sm:px-8">
          <SectionHeading eyebrow="Nueve categorías" title="De la cocina a la farándula">
            Preguntas al azar de todas las categorías, sin repetir ninguna en la misma partida.
          </SectionHeading>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {TRIVIA_CATEGORIES.map((c) => (
              <div key={c} className="card p-5" data-testid={`trivia-cat-${c}`}>
                <CategoryIcon category={c} className="size-7 text-dg-blue-300" />
                <p className="mt-3 font-semibold text-white">{TRIVIA_CATEGORY_LABELS[c]}</p>
                <p className="mt-1 text-sm text-ink-300">{CATEGORY_TEXT[c]}</p>
              </div>
            ))}
          </div>
          <p className="brand-eyebrow mb-4 mt-14">Tu clasificación según tus aciertos</p>
          <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {TRIVIA_CLASSIFICATIONS.map((c, i) => {
              const next = TRIVIA_CLASSIFICATIONS[i + 1];
              return (
                <li key={c.title} className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3">
                  <p className="text-xs text-ink-400">{next ? `${c.min}–${next.min - 1} aciertos` : `${c.min}+ aciertos`}</p>
                  <p className="font-semibold text-white">{c.title}</p>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      <section className="border-t border-white/[0.06] py-20" id="ranking">
        <div className="mx-auto grid max-w-[1240px] gap-10 px-5 sm:px-8 lg:grid-cols-[1.4fr_1fr]">
          <Records />
          <div>
            <p className="brand-eyebrow mb-4">Preguntas frecuentes</p>
            <div className="space-y-5">
              {FAQ.map(([q, a]) => (
                <div key={q}>
                  <p className="font-semibold text-white">{q}</p>
                  <p className="mt-1 text-sm leading-relaxed text-ink-300">{a}</p>
                </div>
              ))}
            </div>
            {game.launchPath && (
              <LinkButton to={game.launchPath} className="mt-8" data-testid="trivia-play-bottom">
                <IconPlay className="size-5" /> Jugar ahora
              </LinkButton>
            )}
            {!user && (
              <p className="mt-4 flex items-start gap-2 text-sm text-ink-400">
                <IconShield className="mt-0.5 size-4 shrink-0" />
                <span>
                  ¿Quieres tu nombre en el ranking y logros?{' '}
                  <Link to="/registro?next=/juegos/que-tan-dominicano/jugar" className="font-semibold text-gold-300 hover:text-white">
                    Crea tu cuenta gratis
                  </Link>
                </span>
              </p>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
