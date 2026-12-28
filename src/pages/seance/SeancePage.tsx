import { hasFinishedOnboarding } from '@/lib/session-proposal';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useEngine } from '@/hooks/useEngine';
import { useWakeLock } from '@/hooks/useWakeLock';
import { useCoachOsStore } from '@/store';
import { useToday } from '@/store/selectors';
import { type SessionPlan } from '@/engine/models';
import {
  buildSessionFeedback,
  computeSessionSummary,
  DEFAULT_RPE,
  initEntries,
  type SessionEntries,
  type SessionSummaryData,
} from '@/lib/session-runner';
import { e1rmConfidenceFor } from '@/lib/calibration-status';
import { repRangeSuggestion, type RepRangeSuggestion } from '@/engine/progression';
import { ChevronLeft } from '@/components/icons';
import { SessionRunner } from './SessionRunner';
import { SessionSummary } from './SessionSummary';

/**
 * Page runner — route `/seance/runner`.
 *
 * Sortie de la TabBar : on n'arrive ici qu'après avoir démarré une séance
 * depuis le `PlanDaySheet` du Programme. Deux états :
 *
 *   B. `currentSessionPlan !== null` → exécution + saisie set par set.
 *   C. `summary !== null` (vient d'être enregistré) → bilan, jusqu'au "Retour".
 *
 *  - Contenu wrappé dans un `<main>` scrollable (l'AppShell est en
 *    `overflow-hidden`, sans wrapper interne la séance n'était pas
 *    scrollable).
 *  - Header "← Accueil" pour pouvoir naviguer vers d'autres onglets sans
 *    terminer la séance — les coches survivent au démontage (cf. ci-dessous).
 *  - `entries` sortis du `useState` local et stockés dans le store global
 *    (`currentSessionEntries`) : revenir sur la route retrouve l'état exact. Le
 *    store est lui-même enregistré à chaque changement, et relu au démarrage.
 *  - L'écran du téléphone reste allumé pendant la séance.
 */
export default function SeancePage() {
  const engine = useEngine();
  const navigate = useNavigate();
  const userState = useCoachOsStore((s) => s.userState);
  const catalog = useCoachOsStore((s) => s.catalog);
  const currentSessionPlan = useCoachOsStore((s) => s.currentSessionPlan);
  const currentSessionId = useCoachOsStore((s) => s.currentSessionId);
  const storedEntries = useCoachOsStore((s) => s.currentSessionEntries);
  // Chaque changement est aussi enregistré en base : fermer l'app ne perd rien.
  const setStoredEntries = useCallback(
    (next: SessionEntries) => void engine.updateSessionEntries(next),
    [engine],
  );
  const feedbacks = useCoachOsStore((s) => s.history.feedbacks);
  const snapshots = useCoachOsStore((s) => s.history.e1rmSnapshots);
  const today = useToday();

  const [finishing, setFinishing] = useState(false);
  const [summary, setSummary] = useState<{
    label: string;
    customName?: string | null;
    seanceDate: string;
    data: SessionSummaryData;
    rangeSuggestions?: readonly RepRangeSuggestion[];
  } | null>(null);

  useWakeLock(currentSessionPlan !== null && summary === null);

  // Source de vérité : store. Si le store n'a pas encore d'entries (1er render
  // après démarrage de séance), on init et on persiste immédiatement.
  const entries: SessionEntries = storedEntries ?? [];

  // Exos en mode calibration pour cette séance : ceux qui n'ont
  // pas encore de snapshot e1RM "récent" en BDD (`not_calibrated` ou `stale`).
  // Stable par session : capturé en ref au 1er mount d'une séance donnée pour
  // que le statut ne bascule pas pendant la séance (le snapshot ne se crée
  // qu'à la fin via `recordFeedback`).
  const calibrationSetRef = useRef<{
    sessionId: number | null;
    set: ReadonlySet<string>;
  } | null>(null);
  const computeCalibrationSet = useCallback(
    (plan: SessionPlan): ReadonlySet<string> => {
      // Date ancrée sur la démo si active (snapshots d'Alex figés,
      // sinon tous `stale` → séance de démo en mode calibration intégral).
      const e1rm = userState?.e1rm ?? {};
      const out = new Set<string>();
      for (const item of plan.items) {
        // Modèle unifié : confidence pilotée par les snapshots datés
        // pour TOUS les exos (plus de cas spécial `e1RM_app`).
        if (
          e1rmConfidenceFor(item.exercise_id, e1rm, snapshots, today) !== 'measured'
        ) {
          out.add(item.exercise_id);
        }
      }
      return out;
    },
    [snapshots, userState?.e1rm, today],
  );
  const calibrationExoIds = useMemo<ReadonlySet<string>>(() => {
    if (currentSessionPlan === null) return new Set();
    const cached = calibrationSetRef.current;
    if (cached !== null && cached.sessionId === currentSessionId) {
      return cached.set;
    }
    const next = computeCalibrationSet(currentSessionPlan);
    calibrationSetRef.current = { sessionId: currentSessionId, set: next };
    return next;
  }, [currentSessionPlan, currentSessionId, computeCalibrationSet]);

  // (Re)initialise les entrées quand le plan en cours change.
  // Cas particuliers :
  //  - Plan ↦ null : rien à faire (store déjà clean).
  //  - Nouvelle session (sessionId change) : init complet, peu importe la forme.
  //  - Plan muté à sessionId constant (remplacement d'un exo en cours) :
  //    préserver les lignes des exos inchangés, ne réinitialiser que celles
  //    de l'exo remplacé.
  //  - Retour sur la page après navigation (même sessionId, même plan) :
  //    no-op, on lit `storedEntries` du store.
  const prevPlanRef = useRef<SessionPlan | null>(null);
  const prevSessionIdRef = useRef<number | null>(null);
  useEffect(() => {
    const prev = prevPlanRef.current;
    const prevId = prevSessionIdRef.current;
    prevPlanRef.current = currentSessionPlan;
    prevSessionIdRef.current = currentSessionId;
    if (currentSessionPlan === null) return;

    // Ordre des conditions corrigé : le 1er mount
    // doit être traité AVANT le `sessionChanged` (sinon `prevId === null`
    // déclenche à tort un reset au remount du composant alors qu'on veut
    // préserver `storedEntries`). Le `sessionChanged` ne s'applique qu'aux
    // changements de session pendant qu'on reste monté.
    if (prev === null) {
      const compatible =
        storedEntries !== null &&
        storedEntries.length === currentSessionPlan.items.length &&
        storedEntries.every(
          (row, i) => row.length === currentSessionPlan.items[i]!.sets.length,
        );
      if (!compatible) {
        setStoredEntries(
          initEntries(currentSessionPlan, { calibrationExoIds }),
        );
      }
      return;
    }
    const sessionChanged = currentSessionId !== prevId;
    if (sessionChanged) {
      // On préserve les entries si elles correspondent déjà au plan
      // entrant. Tous les vrais flux de changement de séance passent par
      // `setCurrentSession`, qui remet `currentSessionEntries` à null : ils
      // retombent donc toujours en ré-init. Seul le save/restore du mode démo
      // réinjecte des entries non nulles à sessionId changé — et on veut alors
      // les conserver (sinon la séance en cours est effacée au retour de démo).
      const compatible =
        storedEntries !== null &&
        storedEntries.length === currentSessionPlan.items.length &&
        storedEntries.every(
          (row, i) => row.length === currentSessionPlan.items[i]!.sets.length,
        );
      if (!compatible) {
        setStoredEntries(
          initEntries(currentSessionPlan, { calibrationExoIds }),
        );
      }
      return;
    }
    // Même session : tester si la structure du plan a changé (remplacement d'exo).
    const sameShape =
      prev.items.length === currentSessionPlan.items.length &&
      prev.items.every((it, i) => it.exercise_id === currentSessionPlan.items[i]!.exercise_id);
    if (sameShape) return; // rien à faire — le store garde les entries.

    // Ajout/retrait d'exo en cours de séance (le nb d'items change) :
    // `addExerciseToCurrentSession` / `removeExerciseFromCurrentSession` ont
    // DÉJÀ mis à jour `currentSessionEntries` en lockstep avec le plan. On ne
    // re-dérive rien ici — la fusion positionnelle ci-dessous compare le nouveau
    // plan à l'ancien `prev` décalé d'un cran et EFFACERAIT la progression des
    // exos situés après celui retiré (bug #8). On ne garde la fusion que pour le
    // remplacement d'exo (même nb d'items, un slot change d'`exercise_id`).
    // Contenu entièrement remplacé (`setCurrentSessionItems` remet les saisies à
    // null) : on les reconstruit, calibration comprise pour les nouveaux exos.
    if (prev.items.length !== currentSessionPlan.items.length) {
      if (storedEntries === null) {
        const calibration = computeCalibrationSet(currentSessionPlan);
        calibrationSetRef.current = { sessionId: currentSessionId, set: calibration };
        setStoredEntries(initEntries(currentSessionPlan, { calibrationExoIds: calibration }));
      }
      return;
    }

    const current = storedEntries ?? [];
    const merged: SessionEntries = currentSessionPlan.items.map((item, i) => {
      const prevItem = prev.items[i];
      const currentRow = current[i];
      const expectedLen = item.sets.length;
      const exoChanged = prevItem?.exercise_id !== item.exercise_id;
      if (exoChanged || currentRow === undefined || currentRow.length !== expectedLen) {
        const isCalibration = calibrationExoIds.has(item.exercise_id);
        return item.sets.map((s) => ({
          reps: isCalibration ? null : s.reps,
          load_kg: s.load_kg,
          // Réserve toujours à « 4+ » par défaut, même sur
          // un exo fraîchement remplacé (cohérent avec `initEntries`). Plus de
          // position initiale neutre `null` qui aurait verrouillé la validation.
          rpe: DEFAULT_RPE,
          done: false,
        }));
      }
      return currentRow;
    });
    setStoredEntries(merged);
    // storedEntries volontairement omis : on ne veut pas reboucler à chaque
    // saisie. On reset/merge uniquement quand plan ou sessionId change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSessionPlan, currentSessionId]);

  if (userState === null) {
    return <Navigate to="/welcome" replace />;
  }
  if (!hasFinishedOnboarding(userState)) {
    return <Navigate to="/onboarding" replace />;
  }

  // État C : bilan post-séance.
  // Wrappé dans un conteneur plein écran scrollable et paddé.
  // Avant, le bilan était rendu nu : pas de scroll (AppShell est en
  // overflow-hidden), pas de marge horizontale, et surtout son titre « Bilan »
  // démarrait dans le coin haut-gauche → chevauché par le filigrane K (z-50).
  // Le `pt` réserve la bande du filigrane comme le font les autres pages.
  if (summary !== null) {
    return (
      <div
        className="flex h-full flex-1 flex-col bg-anthracite-950"
        data-testid="seance-summary-page"
      >
        <main
          className="flex-1 overflow-y-auto px-4 pb-8"
          style={{ paddingTop: 'max(env(safe-area-inset-top), 3.25rem)' }}
        >
          <SessionSummary
            label={summary.label}
            customName={summary.customName}
            seanceDate={summary.seanceDate}
            data={summary.data}
            catalog={catalog}
            rangeSuggestions={summary.rangeSuggestions}
            onClose={() => setSummary(null)}
          />
        </main>
      </div>
    );
  }

  // 1 — Plus de "État A" (start list) : si pas de plan en cours,
  // le démarrage se fait depuis le Programme. On rebondit là-bas.
  // Garde anti-flicker : pendant que `onFinish` est in-flight, le commit
  // peut clear `currentSessionPlan` AVANT que `setSummary` soit appelé.
  // On n'a alors ni plan ni summary l'espace d'un render — il ne faut pas
  // rediriger, sinon on rate le bilan.
  if (currentSessionPlan === null && !finishing) {
    return <Navigate to="/programme" replace />;
  }

  // État B : séance en cours (ou finish in-flight — on garde le runner monté).
  if (currentSessionPlan === null) return null;

  return (
    <div
      className="flex h-full flex-1 flex-col bg-anthracite-950"
      data-testid="seance-page"
    >
      <header
        className="sticky top-0 z-10 flex items-center gap-2 border-b border-anthracite-800 bg-anthracite-950/95 px-3 py-2 pl-12 backdrop-blur"
        style={{ paddingTop: 'max(env(safe-area-inset-top), 0.5rem)' }}
      >
        <button
          type="button"
          onClick={() => navigate('/programme')}
          data-testid="btn-back-to-programme"
          aria-label="Retour à l'accueil (séance en pause)"
          className="flex h-11 items-center gap-1 rounded-lg px-3 text-sm text-anthracite-200 hover:bg-anthracite-800 hover:text-white"
        >
          <ChevronLeft />
          Accueil
        </button>
        <span className="ml-auto text-[10px] uppercase tracking-[0.18em] text-sang-400">
          Séance en cours
        </span>
      </header>

      <main className="flex-1 overflow-y-auto px-4 py-3 pb-32">
        <SessionRunner
          // Key sur sessionId pour garantir le remount à
          // chaque vraie nouvelle session (reset de l'état local du runner).
          key={currentSessionId ?? 'no-session'}
          plan={currentSessionPlan}
          catalog={catalog}
          entries={entries}
          onEntriesChange={setStoredEntries}
          finishing={finishing}
          onFinish={async () => {
            const fb = buildSessionFeedback(currentSessionPlan, entries);
            if (fb === null || catalog === null) return;
            setFinishing(true);
            try {
              const previousFeedbacks = feedbacks;
              // Snapshot des exos déjà calibrés AVANT le commit
              // (= au moins un snapshot e1RM en BDD). Permet à
              // `computeSessionSummary` de distinguer première calibration
              // (pas d'ancien plafond à comparer) vs évolution (delta).
              const previouslyCalibrated = new Set(
                snapshots.map((s) => s.exercise_id),
              );
              const result = await engine.recordFeedbackAndCommit(fb);
              const data = computeSessionSummary(
                fb,
                result,
                previousFeedbacks,
                catalog,
                userState,
                previouslyCalibrated,
              );
              // Fourchettes trop étroites pour les crans,
              // lues sur l'état APRÈS l'enregistrement (la séance du jour compte).
              const after = useCoachOsStore.getState().userState;
              const rangeSuggestions: RepRangeSuggestion[] = [];
              if (after !== null) {
                for (const id of new Set(fb.sets.map((s) => s.exercise_id))) {
                  if (!catalog.has(id)) continue;
                  const sg = repRangeSuggestion(after, catalog.get(id));
                  if (sg !== null) rangeSuggestions.push(sg);
                }
              }
              setSummary({
                label: fb.label,
                customName: fb.custom_name,
                seanceDate: fb.seance_date,
                data,
                rangeSuggestions,
              });
            } finally {
              setFinishing(false);
            }
          }}
        />
      </main>
    </div>
  );
}
