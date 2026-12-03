import { useCallback, useEffect, useMemo, useState } from 'react';
import { TRIVIA_CATEGORIES, TRIVIA_CATEGORY_LABELS, TRIVIA_DIFFICULTIES, TRIVIA_DIFFICULTY_LABELS, triviaQuestionInputSchema, type TriviaCategory, type TriviaDifficulty, type TriviaQuestionAdmin, type TriviaQuestionInput } from '@sd/shared';
import { Api, errorMessage, type AdminTriviaRun } from '../../lib/api.ts';
import { fmtDateTime } from '../../lib/format.ts';
import { Alert, Badge, Button, Card, Checkbox, Input, Select, Spinner, Textarea, cx } from '../../components/ui.tsx';

/**
 * Admin → Trivia: the question bank of ¿Qué tan dominicano eres? (create, edit, activate / deactivate — questions
 * are never deleted so finished runs stay readable) and moderation of its public rankings. Every action is
 * authorized and audited by the server.
 */
const BLANK: TriviaQuestionInput = { category: 'gastronomia', difficulty: 'facil', question: '', options: ['', '', '', ''], answerIndex: 0, explanation: '', sourceUrl: 'https://', sourceTitle: '', active: true };

function Editor({ initial, onClose, onSaved }: { initial: TriviaQuestionAdmin | null; onClose(): void; onSaved(): void }) {
  const [f, setF] = useState<TriviaQuestionInput>(() => (initial ? { ...initial, options: [...initial.options] } : { ...BLANK, options: [...BLANK.options] }));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof TriviaQuestionInput>(k: K, v: TriviaQuestionInput[K]) => setF((s) => ({ ...s, [k]: v }));
  async function save() {
    const parsed = triviaQuestionInputSchema.safeParse(f);
    if (!parsed.success) {
      setErr(parsed.error.issues.map((i) => `${i.path.join('.') || 'pregunta'}: ${i.message}`).join(' · '));
      return;
    }
    setBusy(true);
    setErr('');
    try {
      if (initial) await Api.adminTriviaUpdate(initial.id, parsed.data);
      else await Api.adminTriviaCreate(parsed.data);
      onSaved();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="space-y-4 p-6" data-testid="trivia-editor">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-white">{initial ? `Editar ${initial.id}` : 'Nueva pregunta'}</h3>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Cerrar
        </Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Categoría" value={f.category} onChange={(e) => set('category', e.target.value as TriviaCategory)}>
          {TRIVIA_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {TRIVIA_CATEGORY_LABELS[c]}
            </option>
          ))}
        </Select>
        <Select label="Dificultad" value={f.difficulty} onChange={(e) => set('difficulty', e.target.value as TriviaDifficulty)}>
          {TRIVIA_DIFFICULTIES.map((d) => (
            <option key={d} value={d}>
              {TRIVIA_DIFFICULTY_LABELS[d]}
            </option>
          ))}
        </Select>
      </div>
      <Textarea label="Pregunta" value={f.question} onChange={(e) => set('question', e.target.value)} rows={2} />
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm text-ink-300">Opciones (marca la correcta; el juego las baraja para cada jugador)</legend>
        {f.options.map((o, i) => (
          <div key={i} className="flex items-center gap-3">
            <input type="radio" name="trivia-answer" aria-label={`Opción ${i + 1} es la correcta`} checked={f.answerIndex === i} onChange={() => set('answerIndex', i)} className="size-4 accent-[#3d64ff]" />
            <input
              value={o}
              onChange={(e) => set('options', f.options.map((x, k) => (k === i ? e.target.value : x)))}
              aria-label={`Opción ${i + 1}`}
              className="h-10 flex-1 rounded-lg border border-white/12 bg-white/[0.05] px-3 text-sm text-white focus:border-white/40 focus:outline-none"
            />
          </div>
        ))}
      </fieldset>
      <Textarea label="Explicación (se muestra al responder)" value={f.explanation} onChange={(e) => set('explanation', e.target.value)} rows={3} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Fuente (URL https real y verificable)" value={f.sourceUrl} onChange={(e) => set('sourceUrl', e.target.value)} />
        <Input label="Título de la fuente" value={f.sourceTitle} onChange={(e) => set('sourceTitle', e.target.value)} />
      </div>
      <Checkbox checked={f.active} onChange={(e) => set('active', e.target.checked)}>
        Activa (se puede preguntar)
      </Checkbox>
      {err && <Alert tone="error">{err}</Alert>}
      <Button onClick={() => void save()} loading={busy}>
        Guardar
      </Button>
    </Card>
  );
}

function Runs() {
  const [runs, setRuns] = useState<AdminTriviaRun[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(() => {
    Api.adminTriviaRuns()
      .then((r) => setRuns(r.runs))
      .catch((e) => setErr(errorMessage(e)));
  }, []);
  useEffect(load, [load]);
  async function toggle(r: AdminTriviaRun) {
    setBusy(r.id);
    try {
      await Api.adminHideTriviaRun(r.id, !r.hidden);
      load();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy('');
    }
  }
  return (
    <Card className="p-6">
      <h3 className="font-semibold text-white">Partidas recientes</h3>
      <p className="mt-1 text-sm text-ink-400">Las partidas ocultas no salen en el ranking público.</p>
      {err && <Alert tone="error">{err}</Alert>}
      {!runs ? (
        <Spinner />
      ) : runs.length === 0 ? (
        <p className="mt-3 text-sm text-ink-400">Todavía no hay partidas.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-ink-400">
              <tr>
                {['Fecha', 'Jugador', 'Puntos', 'Aciertos', 'Racha', ''].map((h) => (
                  <th key={h} className="px-3 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {runs.map((r) => (
                <tr key={r.id} className={cx(r.hidden && 'opacity-50')}>
                  <td className="whitespace-nowrap px-3 py-2 text-ink-400">{r.finishedAt ? fmtDateTime(r.finishedAt) : '—'}</td>
                  <td className="px-3 py-2 text-ink-100">
                    {r.name}
                    {r.guest && <span className="ml-2 text-[10px] uppercase text-ink-400">Invitado</span>}
                  </td>
                  <td className="px-3 py-2 font-mono text-ink-100">{r.score?.toLocaleString('es-DO') ?? '—'}</td>
                  <td className="px-3 py-2 text-ink-300">{r.correct}</td>
                  <td className="px-3 py-2 text-ink-300">{r.bestStreak}</td>
                  <td className="px-3 py-2 text-right">
                    <Button size="sm" variant="secondary" loading={busy === r.id} onClick={() => void toggle(r)}>
                      {r.hidden ? 'Mostrar' : 'Ocultar'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function TriviaAdmin() {
  const [questions, setQuestions] = useState<TriviaQuestionAdmin[] | null>(null);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState<TriviaQuestionAdmin | 'new' | null>(null);
  const [cat, setCat] = useState<'' | TriviaCategory>('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(() => {
    Api.adminTriviaQuestions()
      .then((r) => setQuestions(r.questions))
      .catch((e) => setErr(errorMessage(e)));
  }, []);
  useEffect(load, [load]);
  const list = useMemo(() => (questions ?? []).filter((x) => (!cat || x.category === cat) && (!q || x.question.toLowerCase().includes(q.toLowerCase()) || x.id.includes(q))), [questions, cat, q]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of questions ?? []) if (x.active) m.set(x.category, (m.get(x.category) ?? 0) + 1);
    return m;
  }, [questions]);
  async function toggle(x: TriviaQuestionAdmin) {
    setBusy(x.id);
    try {
      await Api.adminTriviaUpdate(x.id, { active: !x.active });
      load();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy('');
    }
  }
  return (
    <div className="space-y-6" data-testid="admin-trivia">
      <div className="flex flex-wrap items-end gap-4">
        <div className="w-56">
          <Select label="Categoría" value={cat} onChange={(e) => setCat(e.target.value as '' | TriviaCategory)}>
            <option value="">Todas</option>
            {TRIVIA_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {TRIVIA_CATEGORY_LABELS[c]} ({counts.get(c) ?? 0} activas)
              </option>
            ))}
          </Select>
        </div>
        <div className="w-72">
          <Input label="Buscar" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Texto o id" />
        </div>
        <Button onClick={() => setEditing('new')}>Nueva pregunta</Button>
        <p className="pb-2 text-sm text-ink-400">¿Qué tan dominicano eres? · {questions ? `${questions.filter((x) => x.active).length} activas de ${questions.length}` : '…'}</p>
      </div>
      {err && <Alert tone="error">{err}</Alert>}
      {editing && (
        <Editor
          key={editing === 'new' ? 'new' : editing.id}
          initial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
      {!questions ? (
        <Spinner />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-white/[0.06]">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="bg-white/[0.03] text-xs uppercase tracking-wider text-ink-400">
              <tr>
                {['Id', 'Categoría', 'Dificultad', 'Pregunta', 'Respuesta', 'Fuente', ''].map((h) => (
                  <th key={h} className="px-3 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {list.map((x) => (
                <tr key={x.id} className={cx(!x.active && 'opacity-50')}>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-ink-400">{x.id}</td>
                  <td className="px-3 py-2 text-ink-300">{TRIVIA_CATEGORY_LABELS[x.category]}</td>
                  <td className="px-3 py-2">
                    <Badge tone={x.difficulty === 'experto' ? 'warn' : 'muted'}>{TRIVIA_DIFFICULTY_LABELS[x.difficulty]}</Badge>
                  </td>
                  <td className="max-w-md px-3 py-2 text-ink-100">{x.question}</td>
                  <td className="max-w-[200px] px-3 py-2 text-ink-300">{x.options[x.answerIndex]}</td>
                  <td className="max-w-[180px] truncate px-3 py-2">
                    <a href={x.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-dg-blue-300 hover:underline">
                      {x.sourceTitle}
                    </a>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(x)}>
                      Editar
                    </Button>
                    <Button size="sm" variant="secondary" loading={busy === x.id} onClick={() => void toggle(x)}>
                      {x.active ? 'Desactivar' : 'Activar'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Runs />
      <p className="text-xs text-ink-500">Última carga: {fmtDateTime(new Date().toISOString())}</p>
    </div>
  );
}
