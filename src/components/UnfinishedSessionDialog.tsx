import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dialog } from '@/components/Dialog';
import { useEngine, type UnfinishedSession } from '@/hooks/useEngine';
import { dateKey } from '@/lib/dashboard';
import { formatLongDate, weekdayName } from '@/lib/session-label';
import { useCoachOsStore } from '@/store';

/** « lundi », ou « lundi 5 octobre » au-delà d'une semaine. */
function dayInSentence(seanceDate: string, today: string): string {
  const days = (Date.parse(today) - Date.parse(seanceDate)) / 86_400_000;
  return (days < 7 ? weekdayName(seanceDate) : formatLongDate(seanceDate)).toLowerCase();
}

/**
 * Séance commencée un autre jour et jamais terminée : on demande quoi en faire.
 * Rien ne se termine tout seul au changement de jour.
 * Monté avec les onglets, donc jamais par-dessus une séance ; vérifié à
 * l'ouverture, au retour dans l'app et après chaque changement d'historique.
 */
export function UnfinishedSessionDialog() {
  const engine = useEngine();
  const navigate = useNavigate();
  const sessions = useCoachOsStore((s) => s.history.sessions);
  const [found, setFound] = useState<UnfinishedSession | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    setFound(await engine.findUnfinishedSession(dateKey(new Date())));
  }, [engine]);

  useEffect(() => {
    void check();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [check, sessions]);

  if (found === null) return null;
  const { sessionId, seanceDate, doneSets } = found;
  const day = dayInSentence(seanceDate, dateKey(new Date()));
  const sets = `${doneSets} série${doneSets > 1 ? 's' : ''}`;

  async function run(action: () => Promise<unknown>, then?: () => void) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
      setConfirmDelete(false);
      then?.();
    } finally {
      setBusy(false);
    }
  }

  if (confirmDelete) {
    return (
      <Dialog
        open
        title={`Supprimer la séance de ${day}\u00a0?`}
        description={
          doneSets > 1 ? `Tes ${sets} cochées seront perdues.` : 'Ta série cochée sera perdue.'
        }
        confirmLabel="Supprimer"
        cancelLabel="Retour"
        destructive
        onConfirm={() => void run(() => engine.cancelPlannedSession(sessionId))}
        onCancel={() => setConfirmDelete(false)}
      />
    );
  }
  return (
    <Dialog
      open
      title={`Séance de ${day} pas terminée`}
      description={
        <>
          Tu avais coché <strong className="text-white">{sets}</strong>. Si tu l'enregistres, elle
          comptera à la date de {day}, et tu ne pourras plus la modifier.
        </>
      }
      confirmLabel="Enregistrer la séance"
      extraAction={{
        label: 'Reprendre la séance',
        onClick: () =>
          void run(
            () => engine.loadPlannedSessionForRunner(sessionId),
            () => navigate('/seance/runner'),
          ),
        testId: 'unfinished-resume',
      }}
      cancelLabel="Supprimer la séance"
      onConfirm={() =>
        void run(
          () => engine.finishUnfinishedSession(sessionId),
          () => navigate('/programme', { state: { openDay: seanceDate } }),
        )
      }
      onCancel={() => setConfirmDelete(true)}
      // Toucher à côté ne décide de rien.
      onDismiss={() => undefined}
    />
  );
}
