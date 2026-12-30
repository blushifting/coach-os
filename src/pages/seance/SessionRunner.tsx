import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { ChargeMechanicNote } from '@/components/ChargeMechanicNote';
import { Dialog } from '@/components/Dialog';
import { ProgressRing } from '@/components/ProgressRing';
import { cn } from '@/lib/cn';
import { triggerHaptic } from '@/lib/haptics';
import { Check, GripDots } from '@/components/icons';
import type { Catalog } from '@/engine/catalog';
import { ChargeType, type Exercise, type SessionPlan, type UserState } from '@/engine/models';
import {
  BODYWEIGHT_REPS_CAP,
  progressesByReps,
  repRangeKeyOf,
  repRangeLabel,
} from '@/engine/progression';
import { useEngine } from '@/hooks/useEngine';
import { useReducedMotion } from '@/hooks/useMotion';
import { MOTION } from '@/lib/motion';
import { useCoachOsStore } from '@/store';
import { useGymBrand, useToday } from '@/store/selectors';
import { compareByCharge, displayExerciseName } from '@/lib/catalog-filter';
import { muscleListInSentence } from '@/lib/progress';
import { proposeToday, type DayProposal } from '@/lib/session-proposal';
import { useProposalSources } from '@/hooks/useProposalSources';
import {
  countDoneSets,
  countPlannedSets,
  formatRest,
  isExerciseCollapsed,
  applyProgressionToUpcomingSets,
  recalibrateUpcomingSets,
  type SessionEntries,
  type SetEntry,
  updateSetEntry,
} from '@/lib/session-runner';
import { e1rmConfidenceFor } from '@/lib/calibration-status';
import { ChargeBadge } from '@/pages/catalogue/ChargeBadge';
import { AddExerciseSheet } from './AddExerciseSheet';
import { CalibrationBanner } from './CalibrationBanner';
import { ExerciseDetailSheet } from './ExerciseDetailSheet';
import { SessionGuide } from './SessionGuide';
import { SetInput } from './SetInput';
import { useReorder } from './useReorder';

/**
 * Une série est "comptable pour live e1rm" si elle peut être incluse dans le
 * calcul `computeLiveE1rmFromEntries` (= recalibrage intra-séance). Bloc R —
 * plus de filtre de fiabilité : toute série cochée valide (done + reps>0 +
 * load_kg + rpe) compte, y compris une série lourde faite en réserve (4+),
 * pour que le recalibrage propage la charge (fix du gel de calibration).
 */
/** Ensemble vide partagé : évite de recréer un `Set` à chaque purge de flash. */
const NO_KEYS: ReadonlySet<string> = new Set<string>();

/**
 * Clés `${itemIdx}-${setIdx}-${champ}` des cases (reps ou charge) changées par
 * l'ALGO. Se calcule en comparant les entries avant / après son passage :
 * `before` contient déjà la saisie de l'utilisateur, donc tout écart restant est
 * l'œuvre du moteur. C'est ce qui permet de ne PAS flasher sa propre saisie. Une
 * case de reps vide qui se remplit (calibration) n'est pas un changement.
 */
function diffChangedFields(before: SessionEntries, after: SessionEntries): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < after.length; i++) {
    const rowAfter = after[i] ?? [];
    const rowBefore = before[i] ?? [];
    for (let j = 0; j < rowAfter.length; j++) {
      const a = rowAfter[j];
      const b = rowBefore[j];
      if (!a || !b) continue;
      if (a.load_kg !== b.load_kg) out.add(`${i}-${j}-load`);
      if (b.reps !== null && a.reps !== b.reps) out.add(`${i}-${j}-reps`);
    }
  }
  return out;
}

/**
 * Un exercice fini se replie tout seul. Le toucher parti au même moment pour le
 * fermer le rouvrirait : pendant ce délai, on l'ignore.
 */
const AUTO_COLLAPSE_GUARD_MS = 1000;

/** Index du premier exo pas encore terminé après `from`, ou −1. */
function nextUnfinishedIdx(entries: SessionEntries, from: number): number {
  for (let i = from + 1; i < entries.length; i++) {
    const row = entries[i] ?? [];
    if (row.length > 0 && !row.every((s) => s.done)) return i;
  }
  return -1;
}

function isCountableForLiveE1rm(s: SetEntry | undefined): boolean {
  if (!s) return false;
  if (!s.done) return false;
  if (s.reps === null || s.reps <= 0) return false;
  if (s.load_kg === null) return false;
  if (s.rpe === null) return false;
  return true;
}

/** Exercice lestable ou assisté que l'utilisateur fait au poids du corps seul. */
function isPdcOnly(userState: UserState | null, ex: Exercise | null): boolean {
  return (
    ex !== null &&
    userState?.equipment_overrides[ex.id]?.pdc_only === true &&
    (ex.charge === ChargeType.BODYWEIGHT_LOADED || ex.charge === ChargeType.BODYWEIGHT_ASSISTED)
  );
}

interface SessionRunnerProps {
  readonly plan: SessionPlan;
  readonly catalog: Catalog | null;
  readonly entries: SessionEntries;
  readonly onEntriesChange: (next: SessionEntries) => void;
  readonly onFinish: () => void;
  readonly finishing: boolean;
}

/**
 * Écran "État B" — séance en cours. Affiche les exos planifiés, saisie set
 * par set, indicateur de progression. Bouton "Terminer la séance".
 */
export function SessionRunner({
  plan,
  catalog,
  entries,
  onEntriesChange,
  onFinish,
  finishing,
}: SessionRunnerProps) {
  const engine = useEngine();
  const navigate = useNavigate();
  const userState = useCoachOsStore((s) => s.userState);
  const brand = useGymBrand();
  const snapshots = useCoachOsStore((s) => s.history.e1rmSnapshots);
  const sessionsDone = useCoachOsStore((s) => s.history.feedbacks.length);
  /** Fourchette à viser (« 8–13 ») ; aucune pour un exercice qui progresse par les reps. */
  const repsRangeOf = (ex: Exercise | null): string | undefined =>
    ex !== null && userState !== null && !progressesByReps(userState, ex)
      ? repRangeLabel(repRangeKeyOf(userState, ex))
      : undefined;
  const [detail, setDetail] = useState<{ exerciseId: string; itemIndex: number } | null>(null);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  // Ajout/retrait d'exo en cours de séance.
  const [addOpen, setAddOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<number | null>(null);
  // Repli (collapse) des cartes d'exo, par défaut selon `isExerciseCollapsed`.
  // L'override (nom ou chevron touché, exercice ajouté) est clé par
  // `exercise_id` et vit dans le store (`currentSessionCollapsed`) pour survivre
  // à la navigation : `true` = replié, `false` = ouvert, absent = par défaut.
  const collapsedOverrides = useCoachOsStore((s) => s.currentSessionCollapsed);
  const setCurrentSessionCollapsed = useCallback(
    (next: Record<string, boolean>) => void engine.updateSessionCollapsed(next),
    [engine],
  );
  const sessionId = useCoachOsStore.getState().currentSessionId;
  const done = countDoneSets(entries);
  const total = countPlannedSets(entries);
  const incomplete = done < total;
  const reducedMotion = useReducedMotion();
  const today = useToday();
  const empty = plan.items.length === 0;

  // Séance proposée pour ce jour et ce temps : sert à « Remettre les exercices
  // suggérés » et à dire pourquoi une séance est vide. Elle ne dépend que des
  // séances faites : rien ne bouge pendant la séance.
  const sources = useProposalSources();
  const proposal = useMemo(
    () => (sources === null ? null : proposeToday(sources, plan.seance_date, plan.minutes ?? null)),
    [sources, plan.seance_date, plan.minutes],
  );
  const resting = proposal?.resting ?? [];

  // Favoris à cocher dans une séance vide, rangés par matériel (sans le dire).
  const favorites = useMemo<readonly Exercise[]>(() => {
    if (catalog === null) return [];
    const inSession = new Set(plan.items.map((it) => it.exercise_id));
    return (userState?.favorite_exercise_ids ?? [])
      .filter((id) => catalog.has(id) && !inSession.has(id))
      .map((id) => catalog.get(id))
      .sort((a, b) =>
        compareByCharge(
          { charge: a.charge, name: displayExerciseName(a, brand ?? undefined) },
          { charge: b.charge, name: displayExerciseName(b, brand ?? undefined) },
        ),
      );
  }, [catalog, plan.items, userState?.favorite_exercise_ids, brand]);

  // Facultatifs, choisis à l'ouverture de la séance : ceux qu'on ajoute quittent la liste.
  const extras = useMemo<readonly Exercise[]>(() => {
    const inSession = new Set(plan.items.map((it) => it.exercise_id));
    return (plan.extras ?? []).flatMap((id) =>
      inSession.has(id) ? [] : (safeGet(catalog, id) ?? []),
    );
  }, [catalog, plan.items, plan.extras]);

  /** Un exercice qu'on vient d'ajouter s'ouvre : c'est pour le faire. */
  const openCard = (id: string) =>
    setCurrentSessionCollapsed({
      ...useCoachOsStore.getState().currentSessionCollapsed,
      [id]: false,
    });

  // Signal ponctuel « l'algo vient de changer cette case ».
  const [recalibratedKeys, setRecalibratedKeys] = useState<ReadonlySet<string>>(NO_KEYS);
  useEffect(() => {
    if (recalibratedKeys.size === 0) return;
    const t = window.setTimeout(() => setRecalibratedKeys(NO_KEYS), MOTION.flash);
    return () => window.clearTimeout(t);
  }, [recalibratedKeys]);

  // La dernière série vient d'être cochée : le bouton de fin se
  // signale une fois. Le ref part de l'état courant → pas de pulsation si on
  // arrive sur une séance déjà complète.
  const [justCompletedAll, setJustCompletedAll] = useState(false);
  const wasIncomplete = useRef(incomplete);
  useEffect(() => {
    if (!incomplete && wasIncomplete.current && total > 0) {
      setJustCompletedAll(true);
      const t = window.setTimeout(() => setJustCompletedAll(false), 800);
      wasIncomplete.current = incomplete;
      return () => window.clearTimeout(t);
    }
    wasIncomplete.current = incomplete;
  }, [incomplete, total]);

  // Après le repli auto d'un exo bouclé, on amène l'exo suivant sous
  // les yeux. `block: 'nearest'` = ne bouge que si la carte est hors champ : un
  // scroll qui se déclenche alors qu'on voit déjà la cible est une nuisance.
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  const [scrollToIdx, setScrollToIdx] = useState<number | null>(null);
  // Dernier exercice replié tout seul, et quand (cf. `AUTO_COLLAPSE_GUARD_MS`).
  const autoCollapsed = useRef<{ exerciseId: string; at: number } | null>(null);
  useEffect(() => {
    if (scrollToIdx === null) return;
    // Le repli de la carte terminée (300 ms) déplace la cible : viser avant sa
    // stabilisation scrollerait vers une position périmée.
    const t = window.setTimeout(
      () => {
        itemRefs.current[scrollToIdx]?.scrollIntoView({
          behavior: reducedMotion ? 'auto' : 'smooth',
          block: 'nearest',
        });
        setScrollToIdx(null);
      },
      reducedMotion ? 0 : 320,
    );
    return () => window.clearTimeout(t);
  }, [scrollToIdx, reducedMotion]);

  // Ordre des exercices : on attrape une carte par ses points ou son logo.
  const [moves, setMoves] = useState(0);
  const reorder = useReorder(itemRefs, (from, to) => {
    // Ces repères sont des positions : elles viennent de changer.
    setRecalibratedKeys(NO_KEYS);
    setScrollToIdx(null);
    setMoves((n) => n + 1);
    void engine.moveSessionExercise(from, to);
  });

  // Annulation : supprime la séance de la base.
  async function handleCancel() {
    setConfirmCancel(false);
    if (sessionId === null) return;
    setCancelling(true);
    try {
      await engine.cancelPlannedSession(sessionId);
      navigate('/programme');
    } finally {
      setCancelling(false);
    }
  }

  // Confidence dérivée pour chaque exo, calculée 1× par cycle de
  // render à partir des snapshots datés. Le banner s'affiche au-dessus du
  // bloc des séries pour les exos `not_calibrated` ou `stale`.
  const confidenceByExo = useMemo(() => {
    const e1rm = userState?.e1rm ?? {};
    const out: Record<string, ReturnType<typeof e1rmConfidenceFor>> = {};
    for (const item of plan.items) {
      // Modèle unifié : confidence pilotée par les snapshots datés pour
      // TOUS les exos (plus de cas spécial `e1RM_app`).
      out[item.exercise_id] = e1rmConfidenceFor(item.exercise_id, e1rm, snapshots, today);
    }
    return out;
  }, [plan.items, userState?.e1rm, snapshots, today]);
  const bodyweight = userState?.profile.bodyweight_kg ?? 75;

  // Wrap onEntriesChange : à chaque fois qu'une série devient "fiable pour
  // calibration" (cf. `isCountableForLiveE1rm`), on déclenche le recalibrage
  // **uniquement pour les exos en mode calibration** (`confidence !==
  // 'measured'`, Conv #16). Les exos déjà mesurés suivent
  // `applyProgressionToUpcomingSets`.
  // Le trigger ne dépend plus de la seule transition `done`. Le
  // workflow réel est : reps+kg → cocher (done=true) → RPE après coche. Si
  // on déclenchait sur done false→true uniquement, on rateait la mesure car
  // `liveE1rm` est null sans rpe. Désormais on déclenche dès qu'une série
  // passe à "comptable pour e1rm" (done + reps + load + rpe ; cf.
  // `isCountableForLiveE1rm`, plus de filtre n_equiv depuis Bloc R).
  const handleEntriesChange = useCallback(
    (next: SessionEntries) => {
      if (catalog === null) {
        onEntriesChange(next);
        return;
      }
      let triggeredIdx = -1;
      let triggeredSetIdx = -1;
      for (let i = 0; i < next.length && triggeredIdx < 0; i++) {
        const newRow = next[i] ?? [];
        const oldRow = entries[i] ?? [];
        for (let j = 0; j < newRow.length; j++) {
          const ne = newRow[j];
          const oe = oldRow[j];
          if (!ne || !oe) continue;
          // Cas 1 : transition done=false→true avec reps valides — déclenche
          // le pré-remplissage des reps sur les séries non-cochées (UX).
          const newDone = ne.done && !oe.done && ne.reps !== null && ne.reps > 0;
          // Cas 2 : la série vient de devenir fiable pour le live e1rm
          // (typiquement : l'user a coché puis renseigné le rpe). Déclenche
          // le recalibrage des charges. Sans ce 2e cas, le rpe
          // saisi après la coche ne propageait jamais aux sets suivants.
          const newReliable = isCountableForLiveE1rm(ne) && !isCountableForLiveE1rm(oe);
          if (newDone || newReliable) {
            triggeredIdx = i;
            triggeredSetIdx = j;
            break;
          }
        }
      }
      if (triggeredIdx >= 0) {
        const exId = plan.items[triggeredIdx]?.exercise_id;
        const isCalibrating =
          exId !== undefined && (confidenceByExo[exId] ?? 'measured') !== 'measured';
        // État AVANT les réécritures automatiques : sert de référence pour
        // savoir ce que l'algo a touché (cf. `diffChangedFields`).
        const beforeAuto = next;
        if (isCalibrating) {
          next = recalibrateUpcomingSets({
            entries: next,
            plan,
            catalog,
            bodyweightKg: bodyweight,
            itemIdx: triggeredIdx,
          });
        } else if (userState !== null && exId !== undefined && catalog.has(exId)) {
          // Exo déjà mesuré : cran inférieur après une série sous le bas,
          // sinon la charge faite est reportée avec ses reps. Jamais de hausse.
          next = applyProgressionToUpcomingSets({
            entries: next,
            plan,
            itemIdx: triggeredIdx,
            fromSetIdx: triggeredSetIdx,
            state: userState,
            exercise: catalog.get(exId),
          });
        }
        const touched = diffChangedFields(beforeAuto, next);
        if (touched.size > 0) setRecalibratedKeys(touched);
      }
      // Compléter toutes les séries d'un exo force le repli, MÊME si
      // l'user l'avait déplié manuellement avant la fin (override `false`).
      // On efface l'override sur la transition « pas-tout-fait → tout-fait » :
      // `collapsed` retombe alors sur le comportement auto (= replié). Un clic
      // ultérieur sur le chevron repose un override et permet de rouvrir.
      // Override clé par `exercise_id`, lu/écrit dans le store.
      const prevCollapsed = useCoachOsStore.getState().currentSessionCollapsed;
      let nextCollapsed: Record<string, boolean> | null = null;
      // La même transition « pas-tout-fait → tout-fait » sert au repli
      // (déjà en place) ET au scroll vers l'exo suivant. L'override n'est purgé
      // que s'il existe, mais la transition, elle, se détecte pour tous les exos.
      let justCompletedIdx = -1;
      for (let i = 0; i < next.length; i++) {
        const exoId = plan.items[i]?.exercise_id;
        if (exoId === undefined) continue;
        const newRow = next[i] ?? [];
        const oldRow = entries[i] ?? [];
        const newAllDone = newRow.length > 0 && newRow.every((s) => s.done);
        const oldAllDone = oldRow.length > 0 && oldRow.every((s) => s.done);
        if (newAllDone && !oldAllDone) {
          justCompletedIdx = i;
          autoCollapsed.current = { exerciseId: exoId, at: Date.now() };
          if (prevCollapsed[exoId] !== undefined) {
            nextCollapsed ??= { ...prevCollapsed };
            delete nextCollapsed[exoId];
          }
        }
      }
      if (nextCollapsed !== null) setCurrentSessionCollapsed(nextCollapsed);
      if (justCompletedIdx >= 0) {
        const target = nextUnfinishedIdx(next, justCompletedIdx);
        if (target >= 0) setScrollToIdx(target);
      }
      onEntriesChange(next);
    },
    [
      catalog,
      entries,
      plan,
      bodyweight,
      userState,
      onEntriesChange,
      confidenceByExo,
      setCurrentSessionCollapsed,
    ],
  );

  return (
    <div className="flex flex-col gap-3" data-testid="session-runner">
      <Card accent data-testid="session-progress" className="flex items-center justify-between">
        <span className="font-display text-3xl leading-none tracking-wide text-white">Séries</span>
        <div className="flex shrink-0 items-center gap-3.5">
          <span className="whitespace-nowrap font-display text-3xl leading-none tabular-nums text-white">
            <span className="text-sang-400">{done}</span>
            <span className="text-anthracite-400"> / {total}</span>
          </span>
          <ProgressRing
            value={done}
            total={total}
            size={44}
            strokeWidth={4}
            data-testid="session-ring"
          />
        </div>
      </Card>

      {!empty && (
        <div className="-my-1 flex min-h-[44px] items-center justify-between">
          <span className="text-xs tabular-nums text-anthracite-200" data-testid="session-count">
            {plan.items.length} exercice{plan.items.length > 1 ? 's' : ''}
          </span>
          {/* Partir de zéro : seulement avant la première série cochée. */}
          {done === 0 && (
            <button
              type="button"
              onClick={() => void engine.setCurrentSessionItems([])}
              disabled={finishing}
              data-testid="btn-clear-session"
              className="flex min-h-[44px] items-center px-2 text-xs text-anthracite-200 underline decoration-anthracite-500 underline-offset-4 hover:text-white"
            >
              Tout retirer
            </button>
          )}
        </div>
      )}

      {!empty && resting.length > 0 && (
        <p
          data-testid="session-resting"
          className="rounded-lg border border-blue-700/40 bg-blue-900/20 px-3 py-2 text-xs leading-relaxed text-blue-100"
        >
          Travaillés hier, gardés pour une prochaine séance&nbsp;: {muscleListInSentence(resting)}.
        </p>
      )}

      {empty && (
        <EmptySession
          proposal={proposal}
          onRestore={() =>
            void engine.setCurrentSessionItems(
              (proposal?.exercises ?? []).map((e) => ({
                exerciseId: e.exercise_id,
                nSets: e.sets,
              })),
            )
          }
        />
      )}

      {empty && (
        <FavoritePicker
          favorites={favorites}
          disabled={finishing}
          onAdd={(ids) =>
            void engine.setCurrentSessionItems(
              ids.map((exerciseId) => ({ exerciseId, nSets: ADDED_SETS })),
            )
          }
        />
      )}

      {/* `relative` : la bulle des premiers pas se place dans ce bloc, par-dessus les
          cartes (le corps d'une carte est rogné pour son repli). */}
      <div className="relative">
        <ul className="flex flex-col gap-3">
          {plan.items.map((item, i) => {
            const ex = safeGet(catalog, item.exercise_id);
            const entrySets = entries[i] ?? [];
            const doneCount = entrySets.filter((s) => s.done).length;
            const chargeType = ex?.charge;
            const allDone = entrySets.length > 0 && doneCount === entrySets.length;
            // Pendant un déplacement, toutes les cartes sont repliées.
            const collapsed =
              reorder.compact ||
              isExerciseCollapsed(collapsedOverrides[item.exercise_id], entrySets);
            const toggleCollapsed = () => {
              const auto = autoCollapsed.current;
              if (
                collapsed &&
                auto?.exerciseId === item.exercise_id &&
                Date.now() - auto.at < AUTO_COLLAPSE_GUARD_MS
              ) {
                return;
              }
              setCurrentSessionCollapsed({
                ...collapsedOverrides,
                [item.exercise_id]: !collapsed,
              });
            };
            // L'exo est en mode "Poids du corps seulement" si l'user
            // a posé `pdc_only: true` dans son EquipmentOverride. SetInput
            // adapte alors le rendu de la charge (badge "Poids du corps"
            // figé) et la prescription elle-même arrive avec load_kg=0.
            const pdcOnly = isPdcOnly(userState, ex);
            // Poids du corps arrivé au plafond de reps : on invite (sans obliger)
            // au lest ou à une variante plus dure.
            const atRepsCap =
              ex !== null &&
              userState !== null &&
              progressesByReps(userState, ex) &&
              (item.sets[0]?.reps ?? 0) >= BODYWEIGHT_REPS_CAP;
            const note = userState?.exercise_notes[item.exercise_id];
            const repsRange = repsRangeOf(ex);
            const name = ex ? displayExerciseName(ex, brand ?? undefined) : item.exercise_id;
            // La carte garde sa clé quand elle change de place.
            const twin = plan.items
              .slice(0, i)
              .filter((it) => it.exercise_id === item.exercise_id).length;
            return (
              <li
                key={`${item.exercise_id}-${twin}`}
                style={reorder.itemStyle(i)}
                ref={(el) => {
                  itemRefs.current[i] = el;
                }}
              >
                <Card
                  className={cn(
                    'flex flex-col gap-2',
                    reorder.dragging === i && 'shadow-2xl ring-1 ring-anthracite-400',
                  )}
                  data-testid={`exo-card-${i}`}
                  data-exercise-id={item.exercise_id}
                >
                  <header className="flex items-center gap-3">
                    {/* Les six points disent que la carte se déplace ; ils tiennent dans la
                        marge. Avec le logo, une zone de 44 px. `touch-none` : le doigt
                        déplace la carte au lieu de faire défiler la page. */}
                    {ex !== null && (
                      <button
                        type="button"
                        aria-label={`Déplacer ${name}`}
                        aria-roledescription="poignée, flèches haut et bas"
                        data-testid={`btn-move-${i}`}
                        disabled={finishing || plan.items.length < 2}
                        className="group -my-2 -ml-4 -mr-1 flex h-11 w-11 shrink-0 cursor-grab touch-none select-none items-center rounded-lg pl-1 active:cursor-grabbing disabled:cursor-default"
                        {...reorder.handleProps(i, plan.items.length)}
                      >
                        <GripDots className="mr-1 text-anthracite-300 group-disabled:invisible" />
                        <ChargeBadge charge={ex.charge} size={24} />
                      </button>
                    )}
                    {/* Toucher le nom fait la même chose que la flèche. */}
                    <button
                      type="button"
                      aria-expanded={!collapsed}
                      data-testid={`btn-name-${i}`}
                      onClick={toggleCollapsed}
                      className="flex min-h-[44px] min-w-0 flex-1 flex-col justify-center text-left"
                    >
                      <span className="text-sm font-semibold text-white">
                        {name}
                      </span>
                      <span className="flex items-center gap-1 text-xs text-anthracite-300">
                        {/* Exo terminé : coche verte + « fait » (la couleur
                            ne porte jamais l'info seule : icône + libellé). */}
                        {allDone && (
                          <svg
                            viewBox="0 0 24 24"
                            width="13"
                            height="13"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="text-green-500"
                            aria-hidden="true"
                          >
                            <path d="M5 13l4 4L19 7" />
                          </svg>
                        )}
                        <span
                          className={cn(
                            'font-display tabular-nums tracking-wide',
                            allDone
                              ? 'text-green-500'
                              : doneCount > 0
                                ? 'text-anthracite-100'
                                : 'text-anthracite-200',
                          )}
                        >
                          {doneCount}/{entrySets.length}
                        </span>{' '}
                        {allDone
                          ? 'séries · fait'
                          : `séries — repos ${formatRest(item.sets[0]?.rest_s ?? 0)}`}
                      </span>
                    </button>
                    {/* Picto info en vrai SVG centré. Avant : la
                        lettre « i » nue, non centrée dans le cercle (pas de flex),
                        se collait en haut-gauche → rendu « bugué ». */}
                    <button
                      type="button"
                      aria-label={`Détail ${name}`}
                      data-testid={`btn-detail-${i}`}
                      onClick={() => setDetail({ exerciseId: item.exercise_id, itemIndex: i })}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-anthracite-700 text-anthracite-300 transition hover:bg-anthracite-600 hover:text-white"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="16"
                        height="16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 11v5" />
                        <path d="M12 7.5h.01" />
                      </svg>
                    </button>
                    {/* Bouton "retirer cet exo de la séance".
                        Confirmation systématique : tap rapide
                        facile, on protège l'user d'un retrait accidentel.
                        Conv #24 — croix SVG centrée (même correctif). */}
                    <button
                      type="button"
                      aria-label={`Retirer ${name} de la séance`}
                      data-testid={`btn-remove-${i}`}
                      disabled={finishing}
                      onClick={() => setConfirmRemove(i)}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-anthracite-700 text-anthracite-300 transition hover:bg-sang-900 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="14"
                        height="14"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        aria-hidden="true"
                      >
                        <line x1="6" y1="6" x2="18" y2="18" />
                        <line x1="18" y1="6" x2="6" y2="18" />
                      </svg>
                    </button>
                    {/* Chevron replier/déplier TOUJOURS présent (on peut
                        replier un exo avant la fin). Bouton distinct = pas de clic
                        imbriqué. Toggle le choix manuel sur l'état courant. */}
                    <button
                      type="button"
                      aria-label={collapsed ? "Déplier l'exercice" : "Replier l'exercice"}
                      aria-expanded={!collapsed}
                      data-testid={`btn-collapse-${i}`}
                      onClick={toggleCollapsed}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-anthracite-700 text-anthracite-300 transition hover:bg-anthracite-600 hover:text-white"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="16"
                        height="16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        className={cn(
                          'transition-transform duration-300',
                          collapsed ? '' : 'rotate-180',
                        )}
                      >
                        <path d="M6 9l6 6 6-6" />
                      </svg>
                    </button>
                  </header>

                  {/* Corps repliable avec micro-animation : grid-rows
                      0fr↔1fr + overflow-hidden donne un slide de hauteur fluide.
                      Toujours monté (les séries faites restent en état) ; la
                      transition passe par motion-safe (reduced-motion = instantané).
                      `invisible` sort les champs repliés du parcours au clavier. */}
                  <div
                    data-reorder-body
                    className={cn(
                      'grid',
                      !reorder.instant &&
                        'motion-safe:transition-all motion-safe:duration-300 motion-safe:ease-out',
                      collapsed
                        ? 'invisible grid-rows-[0fr] opacity-0'
                        : 'grid-rows-[1fr] opacity-100',
                    )}
                    aria-hidden={collapsed}
                  >
                    <div className="flex min-h-0 flex-col gap-1.5 overflow-hidden">
                      {/* Note de l'utilisateur, en lecture seule
                          (elle se modifie par le bouton « i »). */}
                      {note !== undefined && (
                        <p
                          data-testid={`exercise-note-line-${i}`}
                          className="mx-0.5 mb-1 line-clamp-2 whitespace-pre-line border-l-2 border-anthracite-500 pl-2.5 text-xs leading-snug text-anthracite-200"
                        >
                          {note}
                        </p>
                      )}
                      {ex !== null ? (
                        <CalibrationBanner
                          exercise={ex}
                          bodyweightKg={bodyweight}
                          confidence={confidenceByExo[item.exercise_id] ?? 'measured'}
                          entries={entrySets}
                          bodyweightOnly={ex.charge === ChargeType.BODYWEIGHT || pdcOnly}
                        />
                      ) : null}

                      {/* Clarifie les charges contre-intuitives
                          (assisté = poids retiré, lesté = poids ajouté) là où on
                          règle la charge. Rien pour les charges normales. */}
                      {ex !== null && <ChargeMechanicNote charge={ex.charge} />}

                      {/* Poids du corps au plafond de reps : invitation au lest. */}
                      {atRepsCap && (
                        <p
                          data-testid="reps-cap-hint"
                          className="-mx-1 mb-1 rounded-lg border border-blue-700/40 bg-blue-900/20 px-3 py-2 text-xs leading-relaxed text-blue-100"
                        >
                          <span className="font-semibold text-blue-200">
                            Tu maîtrises cet exercice au poids du corps.
                          </span>{' '}
                          Pour progresser encore, ajoute du lest ou passe à une variante plus
                          difficile.
                        </p>
                      )}

                      <div className="flex flex-col gap-1.5">
                        {entrySets.map((entry, j) => (
                          <SetInput
                            key={j}
                            index={j}
                            entry={entry}
                            chargeType={chargeType}
                            pdcOnly={pdcOnly}
                            unilateral={ex?.uni ?? false}
                            loadRecalibrated={recalibratedKeys.has(`${i}-${j}-load`)}
                            repsRecalibrated={recalibratedKeys.has(`${i}-${j}-reps`)}
                            repsRange={repsRange}
                            onChange={(patch) =>
                              handleEntriesChange(updateSetEntry(entries, i, j, patch))
                            }
                          />
                        ))}
                        {/* Une série de plus, pour cette séance.
                            Pas de retrait : non cochée, elle ne compte pas. */}
                        <button
                          type="button"
                          data-testid={`btn-add-set-${i}`}
                          disabled={finishing}
                          onClick={() =>
                            void engine.addSetToCurrentSessionItem(
                              i,
                              (confidenceByExo[item.exercise_id] ?? 'measured') === 'measured',
                            )
                          }
                          className="flex h-11 items-center justify-center rounded-lg border border-dashed border-anthracite-600 text-sm text-anthracite-300 transition hover:border-anthracite-400 hover:text-white active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          + série
                        </button>
                      </div>
                    </div>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
        <SessionGuide
          // Il suit des positions : une carte déplacée le fait repartir de l'écran.
          key={moves}
          entries={entries}
          collapsed={plan.items.map((item, i) =>
            isExerciseCollapsed(collapsedOverrides[item.exercise_id], entries[i] ?? []),
          )}
          bodyweight={plan.items.map((item) => {
            const ex = safeGet(catalog, item.exercise_id);
            return ex !== null && (ex.charge === ChargeType.BODYWEIGHT || isPdcOnly(userState, ex));
          })}
          repsRanges={plan.items.map((item) => repsRangeOf(safeGet(catalog, item.exercise_id)))}
          sessionsDone={sessionsDone}
        />
      </div>

      {!empty && extras.length > 0 && (
        <section className="flex flex-col gap-2" data-testid="session-extras">
          <h2 className="px-0.5 text-xs uppercase tracking-wide text-anthracite-300">
            S'il te reste du temps
          </h2>
          <ul className="flex flex-col divide-y divide-anthracite-700/70 rounded-xl border border-anthracite-700 bg-anthracite-800 px-3">
            {extras.map((ex) => (
              <li key={ex.id} className="flex min-h-[52px] items-center gap-3 py-1.5">
                <ChargeBadge charge={ex.charge} size={24} />
                <span className="min-w-0 flex-1 text-sm text-white">
                  {displayExerciseName(ex, brand ?? undefined)}
                </span>
                <button
                  type="button"
                  disabled={finishing}
                  data-testid={`btn-extra-${ex.id}`}
                  aria-label={`Ajouter ${displayExerciseName(ex, brand ?? undefined)}`}
                  onClick={() => {
                    openCard(ex.id);
                    void engine.addExerciseToCurrentSession(ex.id, ADDED_SETS);
                  }}
                  className="h-11 shrink-0 rounded-lg border border-anthracite-600 bg-anthracite-700 px-3 text-sm font-medium text-white transition active:scale-95 disabled:opacity-50"
                >
                  Ajouter
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Ajout d'un exo bonus / substitut en cours de séance.
          Placé entre la liste et le bouton "Terminer" pour rester visible
          mais ne pas concurrencer le tap principal. Désactivé
          pendant qu'une finalisation est en vol. */}
      <Button
        variant={empty ? 'secondary' : 'ghost'}
        size="md"
        fullWidth
        onClick={() => setAddOpen(true)}
        disabled={finishing}
        data-testid="btn-add-exercise"
      >
        {!empty && extras.length > 0 ? '+ Ajouter un autre exercice' : '+ Ajouter un exercice'}
      </Button>

      <Button
        variant="primary"
        size="lg"
        fullWidth
        onClick={() => setConfirmFinish(true)}
        disabled={finishing || done === 0}
        className={cn(justCompletedAll && 'motion-safe:animate-finish-pulse')}
        data-testid="btn-finish-session"
      >
        {finishing ? 'Enregistrement…' : 'Terminer la séance'}
      </Button>

      <Dialog
        open={confirmFinish}
        title="Terminer la séance ?"
        description={
          incomplete ? (
            <>
              Tu as coché{' '}
              <strong>
                {done}/{total}
              </strong>{' '}
              séries. En terminant, les séries non cochées comptent comme non faites, et tu ne
              pourras plus modifier la séance.
            </>
          ) : (
            <>
              Toutes tes séries sont cochées. Kotsh enregistre la séance et met à jour tes Plafonds.
            </>
          )
        }
        confirmLabel="Terminer"
        cancelLabel="Continuer la séance"
        onConfirm={() => {
          setConfirmFinish(false);
          triggerHaptic('session-done');
          onFinish();
        }}
        onCancel={() => setConfirmFinish(false)}
      />

      {/* Annuler : la séance ne laisse aucune trace. */}
      <Button
        variant="ghost"
        size="md"
        fullWidth
        onClick={() => setConfirmCancel(true)}
        disabled={finishing || cancelling}
        data-testid="btn-cancel-session"
      >
        {cancelling ? 'Annulation…' : 'Annuler la séance'}
      </Button>

      <Dialog
        open={confirmCancel}
        title="Annuler la séance ?"
        description={
          done > 0
            ? 'Elle ne sera pas enregistrée\u00a0: tes séries cochées seront perdues.'
            : 'Elle ne sera pas enregistrée.'
        }
        confirmLabel="Annuler la séance"
        cancelLabel="Continuer"
        destructive
        onConfirm={handleCancel}
        onCancel={() => setConfirmCancel(false)}
      />

      <ExerciseDetailSheet
        open={detail !== null}
        exerciseId={detail?.exerciseId ?? null}
        catalog={catalog}
        onClose={() => setDetail(null)}
        onReplace={
          detail === null
            ? undefined
            : async (newExId) => {
                // Le remplaçant garde la carte ouverte ou repliée, comme l'ancien.
                const wasCollapsed = isExerciseCollapsed(
                  useCoachOsStore.getState().currentSessionCollapsed[detail.exerciseId],
                  entries[detail.itemIndex] ?? [],
                );
                await engine.replaceSessionExercise({
                  itemIndex: detail.itemIndex,
                  newExerciseId: newExId,
                });
                setCurrentSessionCollapsed({
                  ...useCoachOsStore.getState().currentSessionCollapsed,
                  [newExId]: wasCollapsed,
                });
              }
        }
      />

      {/* Sheet de sélection d'un exo à ajouter à la séance. */}
      <AddExerciseSheet
        open={addOpen}
        catalog={catalog}
        existingExerciseIds={new Set(plan.items.map((it) => it.exercise_id))}
        onClose={() => setAddOpen(false)}
        onAdded={openCard}
      />

      {/* Confirmation systématique avant retrait d'un exo. Texte
          adapté selon qu'il y a des sets cochés ou non. */}
      <Dialog
        open={confirmRemove !== null}
        title="Retirer cet exercice ?"
        description={(() => {
          if (confirmRemove === null) return null;
          const rowDone = (entries[confirmRemove] ?? []).filter((s) => s.done).length;
          if (rowDone > 0) {
            return (
              <>
                Tu as déjà coché <strong>{rowDone}</strong>&nbsp;série
                {rowDone > 1 ? 's' : ''} sur cet exercice. Le retirer effacera ces saisies&nbsp;:
                elles ne seront pas enregistrées.
              </>
            );
          }
          return <>L'exercice quitte la séance en cours. Tu peux le remettre à tout moment.</>;
        })()}
        confirmLabel="Retirer"
        cancelLabel="Annuler"
        destructive
        onConfirm={() => {
          const idx = confirmRemove;
          setConfirmRemove(null);
          if (idx !== null) {
            void engine.removeExerciseFromCurrentSession(idx);
          }
        }}
        onCancel={() => setConfirmRemove(null)}
      />
    </div>
  );
}

/** Séries d'un exercice ajouté d'un toucher : favori ou facultatif. */
const ADDED_SETS = 3;

/**
 * Séance sans exercice : vidée par l'utilisateur (on peut remettre la séance
 * proposée), ou muscles à laisser récupérer.
 */
function EmptySession({
  proposal,
  onRestore,
}: {
  readonly proposal: DayProposal | null;
  readonly onRestore: () => void;
}) {
  const cleared = proposal !== null && proposal.exercises.length > 0;
  const { title, text } = cleared
    ? { title: 'Séance vide', text: 'Ajoute les exercices que tu veux faire.' }
    : proposal !== null && proposal.resting.length > 0
      ? {
          title: 'Laisse récupérer tes muscles',
          text: `Ils ont travaillé hier\u00a0: ${muscleListInSentence(proposal.resting)}. Tu peux quand même ajouter ce que tu veux.`,
        }
      : { title: 'Séance vide', text: 'Ajoute les exercices que tu veux faire.' };
  return (
    <Card className="flex flex-col gap-2" data-testid="empty-session">
      <h2 className="text-base font-semibold text-white">{title}</h2>
      <p className="text-sm leading-relaxed text-anthracite-200">{text}</p>
      {cleared && (
        <Button
          variant="secondary"
          className="mt-1 self-start"
          onClick={onRestore}
          data-testid="btn-restore-session"
        >
          Remettre les exercices suggérés
        </Button>
      )}
    </Card>
  );
}

/** Favoris à cocher, puis ajoutés d'un coup : ils ne disparaissent pas au premier choix. */
function FavoritePicker({
  favorites,
  disabled,
  onAdd,
}: {
  readonly favorites: readonly Exercise[];
  readonly disabled: boolean;
  readonly onAdd: (ids: readonly string[]) => void;
}) {
  const brand = useGymBrand() ?? undefined;
  const [checked, setChecked] = useState<readonly string[]>([]);
  if (favorites.length === 0) return null;
  const toggle = (id: string) =>
    setChecked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs text-anthracite-200">Tes favoris</span>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Tes favoris">
        {favorites.map((ex) => {
          const on = checked.includes(ex.id);
          return (
            <button
              key={ex.id}
              type="button"
              aria-pressed={on}
              data-testid={`fav-${ex.id}`}
              onClick={() => toggle(ex.id)}
              className={cn(
                'flex min-h-[44px] items-center gap-2 rounded-full border py-1 pl-2 pr-3.5 text-left text-[13px] text-white transition active:scale-[0.98]',
                on ? 'border-sang-500 bg-sang-900/40' : 'border-anthracite-600 bg-anthracite-800',
              )}
            >
              {on ? (
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-sang-600 text-white">
                  <Check />
                </span>
              ) : (
                <ChargeBadge charge={ex.charge} size={24} />
              )}
              {displayExerciseName(ex, brand)}
            </button>
          );
        })}
      </div>
      {checked.length > 0 && (
        <Button
          fullWidth
          className="mt-1"
          disabled={disabled}
          data-testid="btn-add-favorites"
          onClick={() => {
            onAdd(checked);
            setChecked([]);
          }}
        >
          {checked.length > 1 ? `Ajouter ces ${checked.length} exercices` : 'Ajouter cet exercice'}
        </Button>
      )}
    </div>
  );
}

function safeGet(catalog: Catalog | null, exerciseId: string) {
  if (catalog === null) return null;
  try {
    return catalog.get(exerciseId);
  } catch {
    return null;
  }
}
