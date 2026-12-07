import { useCallback, useEffect, useState } from 'react';
import { LEVELS, fmtTime } from '@sd/moto';
import { Api, errorMessage, type AdminMotoRun } from '../../lib/api.ts';
import { fmtDateTime } from '../../lib/format.ts';
import { Alert, Button, Card, Spinner, cx } from '../../components/ui.tsx';

const levelName = (id: string) => LEVELS.find((l) => l.id === id)?.name ?? id;
const STATUS: Record<string, string> = { verified: 'Verificada', rejected: 'Rechazada', saved: 'Guardada', pending: 'Pendiente' };

/** Admin → Moto RD: recent runs (verified by replay on the server). Hidden runs leave the public rankings. */
export function MotoAdmin() {
  const [runs, setRuns] = useState<AdminMotoRun[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(() => {
    Api.adminMotoRuns()
      .then((r) => setRuns(r.runs))
      .catch((e) => setErr(errorMessage(e)));
  }, []);
  useEffect(load, [load]);
  async function toggle(r: AdminMotoRun) {
    setBusy(r.id);
    try {
      await Api.adminHideMotoRun(r.id, !r.hidden);
      load();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy('');
    }
  }
  return (
    <div data-testid="admin-moto">
    <Card className="p-6">
      <h3 className="font-semibold text-white">Moto RD · partidas recientes</h3>
      <p className="mt-1 text-sm text-ink-400">El servidor repite cada partida con sus controles antes de aceptarla. Las partidas ocultas no salen en los rankings públicos.</p>
      {err && <Alert tone="error">{err}</Alert>}
      {!runs ? (
        <Spinner />
      ) : runs.length === 0 ? (
        <p className="mt-3 text-sm text-ink-400">Todavía no hay partidas.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-ink-400">
              <tr>
                {['Fecha', 'Jugador', 'Ruta', 'Resultado', 'Tiempo', 'Estrellas', 'Acrobacias', ''].map((h) => (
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
                  <td className="px-3 py-2 text-ink-300">{levelName(r.levelId)}</td>
                  <td className="px-3 py-2 text-ink-300" title={r.reasons?.join(', ') ?? undefined}>
                    {STATUS[r.status] ?? r.status}
                    {r.status === 'verified' && (r.finished ? ' · llegó' : ' · se cayó')}
                  </td>
                  <td className="px-3 py-2 font-mono text-ink-100">{r.timeMs !== null ? fmtTime(r.timeMs) : '—'}</td>
                  <td className="px-3 py-2 text-[#ffd23f]">{'★'.repeat(r.stars) || '—'}</td>
                  <td className="px-3 py-2 font-mono text-ink-300">{r.trickPoints.toLocaleString('es-DO')}</td>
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
    </div>
  );
}
