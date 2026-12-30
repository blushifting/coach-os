/**
 * Le parcours d'onboarding, une information par carte :
 *
 *   poids → muscles à développer → muscles à entretenir (ou, avec la sélection
 *   par défaut, la carte qui la montre) → carte de départ (le principe) →
 *     - « Choisir mes exercices » : un écran par muscle, fin ;
 *     - « Construire mon programme moi-même » : nombre de séances, construction.
 *
 * Depuis le Profil ou la question de l'accueil, une partie du même parcours, à
 * partir des choix actuels. Rien ne redémarre :
 *   - `?restart=1` : les objectifs, puis les exercices des muscles sans aucun
 *     favori (ceux qu'on vient d'ajouter, le plus souvent). Le mode ne change pas ;
 *   - `?restart=1&etape=depart` : le mode, à partir de la carte de départ.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Dialog } from '@/components/Dialog';
import { WeightDial, WeightNumber } from '@/components/WeightDial';
import { EXERCISE_CHOICES } from '@/data/exercise-choices';
import { startUser as engineStartUser } from '@/engine/engine';
import { makePlannedExercise } from '@/engine/models';
import type { Muscle, UserState, WeeklyTemplate } from '@/engine/models';
import { estimateRhythms } from '@/engine/rhythm-estimate';
import { initialGrowthThresholds } from '@/engine/volume';
import {
  bootstrap,
  changeGoals,
  setCurrentCyclePlan,
  setFavoriteExercises,
  startUser,
} from '@/hooks/useEngine';
import { requestBackup } from '@/lib/backup';
import { dateKey } from '@/lib/dashboard';
import { resizeManualPlan } from '@/lib/manual-plan';
import {
  buildMuscleGoals,
  buildProfile,
  chosenFor,
  draftFromUserState,
  exerciseScreenMuscles,
  favoritesAfterChoices,
  isEmptySelection,
  makeInitialDraft,
  PRESET_DEFAULT_DEVELOP,
  PRESET_DEFAULT_MAINTENANCE,
  withDefaultChoices,
  withoutMuscle,
  type OnboardingDraft,
} from '@/lib/onboarding-state';
import { useCoachOsStore } from '@/store';
import { useToday } from '@/store/selectors';
import { EndCard } from './EndCard';
import { ExerciseChoiceCard, StartCard } from './ExerciseCards';
import { SessionsCard } from './ModeCards';
import { DevelopCard, MaintainCard, PresetCard } from './MuscleCards';
import { CardTitle, OnboardingFrame } from './OnboardingFrame';
import { ProgramBuilder } from './ProgramBuilder';

type Step =
  | 'weight'
  | 'develop'
  | 'maintain'
  | 'preset'
  | 'start'
  | `muscle:${Muscle}`
  | 'end'
  | 'sessions'
  | 'builder';

/** Le temps de voir l'exercice par défaut se cocher avant de passer au muscle suivant. */
const DEFAULT_PICK_MS = 550;

/** Part de la barre d'avancement pour les cartes communes à tous les parcours. */
const COMMON_SHARE = 0.4;
const COMMON_STEPS: readonly Step[] = ['weight', 'develop', 'maintain', 'preset', 'start'];

/**
 * Avancement entre 0 et 1. Le nombre de cartes qui suivent dépend des muscles
 * choisis : compté sur l'ensemble, il ferait reculer la barre pendant qu'on avance.
 * Les cartes communes ont donc une part fixe.
 */
function progressOf(index: number, steps: readonly Step[]): number {
  const common = steps.filter((s) => COMMON_STEPS.includes(s)).length;
  if (common === steps.length) return (index + 1) / common;
  if (index < common) return (COMMON_SHARE * (index + 1)) / common;
  return COMMON_SHARE + ((1 - COMMON_SHARE) * (index + 1 - common)) / (steps.length - common);
}

export default function OnboardingPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const today = dateKey(useToday());
  const catalog = useCoachOsStore((s) => s.catalog);
  const userState = useCoachOsStore((s) => s.userState);
  const [search] = useSearchParams();
  // Figé à l'ouverture : la fin du parcours modifie `userState`.
  const [start] = useState<UserState | null>(() =>
    search.get('restart') === '1' ? userState : null,
  );
  const isRestart = start !== null;
  const editsMode = isRestart && search.get('etape') === 'depart';
  const editsGoals = isRestart && !editsMode;
  const currentProgram = start?.build_mode === 'manual' ? start.current_cycle_plan : null;

  const [draft, setDraft] = useState<OnboardingDraft>(() =>
    start !== null ? draftFromUserState(start) : makeInitialDraft(),
  );
  const previousFavorites = useMemo(() => start?.favorite_exercise_ids ?? [], [start]);
  // Muscles à entretenir d'avant la sélection par défaut, tant qu'elle est en place
  // (`null` sinon). Sa carte remplace alors celle des muscles à entretenir ; si
  // l'on retouche ensuite les muscles à développer, on la quitte et les muscles à
  // entretenir redeviennent ceux d'avant, sans ceux du préset.
  const [maintenanceBeforePreset, setMaintenanceBeforePreset] =
    useState<ReadonlySet<string> | null>(null);
  const presetApplied = maintenanceBeforePreset !== null;
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(previousFavorites));
  const [plan, setPlan] = useState<WeeklyTemplate | null>(currentProgram);

  const [step, setStep] = useState<Step>(() =>
    !isRestart ? 'weight' : editsMode ? 'start' : 'develop',
  );
  const [direction, setDirection] = useState<'right' | 'left'>('right');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const pickingDefault = useRef(false);
  /** Un muscle a été laissé de côté : son écran a disparu, le premier restant n'est plus le premier vu. */
  const [hasSetAside, setHasSetAside] = useState(false);

  useEffect(() => {
    void bootstrap();
  }, []);

  const auto = draft.buildMode === 'auto';

  // Écrans d'exercices : décidés d'après les favoris du départ, pas ceux qu'on
  // coche en route (sinon l'écran d'un muscle disparaîtrait dès qu'on y choisit).
  const screenMuscles = useMemo(
    () =>
      catalog === null ? [] : exerciseScreenMuscles(draft, new Set(previousFavorites), catalog),
    [catalog, draft, previousFavorites],
  );
  const screenSteps = useMemo(() => screenMuscles.map((m): Step => `muscle:${m}`), [screenMuscles]);

  const steps = useMemo<Step[]>(
    () => [
      ...(isRestart ? [] : (['weight'] as Step[])),
      ...(editsMode ? [] : (['develop', presetApplied ? 'preset' : 'maintain'] as Step[])),
      ...(editsGoals ? [] : (['start'] as Step[])),
      ...(auto
        ? [...screenSteps, 'end' as Step]
        : editsGoals
          ? []
          : (['sessions', 'builder'] as Step[])),
    ],
    [isRestart, editsMode, editsGoals, presetApplied, auto, screenSteps],
  );
  const index = Math.max(0, steps.indexOf(step));
  const isLast = index === steps.length - 1;

  const profile = useMemo(() => buildProfile(draft, start?.profile ?? null), [draft, start]);
  const favorites = useMemo(
    () => (catalog === null ? [] : favoritesAfterChoices(draft, previousFavorites, chosen, catalog)),
    [catalog, draft, previousFavorites, chosen],
  );

  const rhythms = useMemo(() => {
    if (catalog === null || step !== 'end') return null;
    return estimateRhythms(
      {
        muscle_goals: buildMuscleGoals(draft),
        volume_min: initialGrowthThresholds(),
        favorite_exercise_ids: favorites,
      },
      catalog,
    );
  }, [catalog, step, draft, favorites]);

  // Repères de la semaine, pour les barres de la construction.
  const gaugeState = useMemo<UserState | null>(() => {
    if (catalog === null || step !== 'builder') return null;
    return engineStartUser(profile, catalog, { muscleGoals: buildMuscleGoals(draft) });
  }, [catalog, step, profile, draft]);

  // Programme à construire : autant de séances que demandé, celles d'avant gardées.
  useEffect(() => {
    if (step === 'builder' && (plan === null || plan.days.length !== draft.sessionsPerWeek)) {
      setPlan(resizeManualPlan(plan, draft.sessionsPerWeek));
    }
  }, [step, plan, draft.sessionsPerWeek]);

  function patchDraft(patch: Partial<OnboardingDraft>) {
    setError(null);
    setDraft((d) => ({ ...d, ...patch }));
  }

  function goTo(next: Step, dir: 'right' | 'left') {
    setError(null);
    setDirection(dir);
    setStep(next);
  }

  function goBack() {
    const prev = steps[index - 1];
    if (prev !== undefined) goTo(prev, 'left');
  }

  function goNext() {
    if (step === 'start') {
      // Le chemin principal : Kotsh compose les séances.
      patchDraft({ buildMode: 'auto' });
      goTo(screenSteps[0] ?? 'end', 'right');
      return;
    }
    if ((step === 'develop' || step === 'maintain') && isEmptySelection(draft)) {
      setError('Choisis au moins un muscle à développer, ou utilise la sélection par défaut.');
      return;
    }
    if (step.startsWith('muscle:')) {
      if (pickingDefault.current) return;
      const muscle = step.slice('muscle:'.length) as Muscle;
      const first = EXERCISE_CHOICES[muscle][0];
      // Rien de coché : l'exercice par défaut se coche sous les yeux, puis on passe.
      if (catalog !== null && first !== undefined && chosenFor(muscle, chosen, catalog).length === 0) {
        setChosen((c) => new Set([...c, first]));
        pickingDefault.current = true;
        window.setTimeout(() => {
          pickingDefault.current = false;
          advance();
        }, DEFAULT_PICK_MS);
        return;
      }
    }
    if (isLast) {
      void finalize();
      return;
    }
    advance();
  }

  function advance() {
    const next = steps[index + 1];
    if (next !== undefined) goTo(next, 'right');
  }

  function toggleChoice(id: string) {
    setChosen((c) => {
      const n = new Set(c);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  }

  /** Le muscle affiché passe sans objectif, et on va à la carte suivante. */
  function setAside(muscle: Muscle) {
    if (pickingDefault.current || catalog === null) return;
    const dropped = new Set(chosenFor(muscle, chosen, catalog));
    setChosen((c) => new Set([...c].filter((id) => !dropped.has(id))));
    patchDraft(withoutMuscle(draft, muscle));
    setHasSetAside(true);
    advance();
  }

  /** Muscle affiché et suivants : ceux sans choix prennent l'exercice par défaut. */
  function defaultsForTheRest() {
    if (pickingDefault.current || catalog === null) return;
    setChosen(withDefaultChoices(screenMuscles.slice(screenSteps.indexOf(step)), chosen, catalog));
    goTo('end', 'right');
  }

  async function finalize() {
    if (isEmptySelection(draft)) {
      goTo('develop', 'left');
      setError('Choisis au moins un muscle à développer.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const muscleGoals = buildMuscleGoals(draft);
      // Le programme n'est réécrit que s'il vient d'être construit.
      const manualPlan = step === 'builder' ? plan : null;
      if (isRestart) {
        await changeGoals({ profile, muscleGoals, buildMode: draft.buildMode, today });
      } else {
        await startUser({ profile, muscleGoals, buildMode: draft.buildMode });
      }
      if (manualPlan !== null) await setCurrentCyclePlan(manualPlan);
      if (auto) await setFavoriteExercises(favorites);
      // Un des moments qui comptent : on demande une sauvegarde en ligne (sans
      // effet s'il n'y a pas de compte lié).
      requestBackup();
      navigate('/programme', { replace: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Quelque chose s'est mal passé. Réessaie.");
      setSubmitting(false);
    }
  }

  const finishLabel = submitting
    ? isRestart
      ? 'Validation…'
      : 'Création…'
    : isRestart
      ? 'Valider'
      : auto
        ? "Aller à l'accueil"
        : 'Démarrer mon programme';

  let button = 'Suivant';
  let content: React.ReactNode = null;
  if (step === 'weight') {
    content = (
      <div className="flex min-h-full flex-col p-5">
        <CardTitle help="Pour estimer tes charges de départ.">Ton poids</CardTitle>
        <div className="flex flex-1 flex-col justify-center gap-8 py-6">
          <WeightNumber value={draft.bodyweightKg} onChange={(v) => patchDraft({ bodyweightKg: v })} />
          <WeightDial value={draft.bodyweightKg} onChange={(v) => patchDraft({ bodyweightKg: v })} />
        </div>
      </div>
    );
  } else if (step === 'develop') {
    content = (
      <DevelopCard
        draft={draft}
        onChange={(patch) => {
          if (maintenanceBeforePreset !== null) {
            const develop = patch.develop ?? draft.develop;
            patchDraft({
              ...patch,
              maintenance: new Set([...maintenanceBeforePreset].filter((m) => !develop.has(m))),
            });
            setMaintenanceBeforePreset(null);
          } else {
            patchDraft(patch);
          }
        }}
        onPreset={() => {
          setMaintenanceBeforePreset((before) => before ?? draft.maintenance);
          patchDraft({
            develop: new Set(PRESET_DEFAULT_DEVELOP),
            maintenance: new Set(PRESET_DEFAULT_MAINTENANCE),
          });
          goTo('preset', 'right');
        }}
      />
    );
  } else if (step === 'preset') {
    content = <PresetCard draft={draft} />;
  } else if (step === 'maintain') {
    content = <MaintainCard draft={draft} onChange={patchDraft} />;
  } else if (step === 'start' && catalog !== null) {
    content = <StartCard catalog={catalog} />;
    if (screenSteps.length > 0) button = 'Choisir mes exercices';
  } else if (step.startsWith('muscle:') && catalog !== null) {
    const muscle = step.slice('muscle:'.length) as Muscle;
    content = (
      <ExerciseChoiceCard
        muscle={muscle}
        develop={draft.develop.has(muscle)}
        chosen={chosen}
        onToggle={toggleChoice}
        catalog={catalog}
        brand={start?.profile.gym_brand}
        onSetAside={
          draft.develop.size === 1 && draft.develop.has(muscle) ? null : () => setAside(muscle)
        }
      />
    );
    if (chosenFor(muscle, chosen, catalog).length === 0) button = 'Choix par défaut';
  } else if (step === 'end' && rhythms !== null) {
    content = <EndCard rhythms={rhythms} />;
  } else if (step === 'sessions') {
    content = <SessionsCard draft={draft} onChange={patchDraft} />;
  } else if (step === 'builder' && plan !== null && catalog !== null) {
    const edit = (dayIndex: number, fn: (day: WeeklyTemplate['days'][number]) => void) =>
      setPlan((prev) => {
        if (prev === null) return prev;
        const next = structuredClone(prev);
        const day = next.days[dayIndex];
        if (day !== undefined) fn(day);
        return next;
      });
    content = (
      <ProgramBuilder
        template={plan}
        catalog={catalog}
        equipment={profile.available_equip}
        gymBrand={profile.gym_brand}
        gaugeState={gaugeState}
        onSwap={(di, si, newId) =>
          edit(di, (d) => {
            const slot = d.exercises[si];
            if (slot !== undefined) slot.exercise_id = newId;
          })
        }
        onAdd={(di, exId) =>
          edit(di, (d) => {
            d.exercises.push(makePlannedExercise({ exercise_id: exId, base_sets: 3 }));
          })
        }
        onRemove={(di, si) => edit(di, (d) => void d.exercises.splice(si, 1))}
        onRename={(di, name) =>
          edit(di, (d) => {
            const t = name.trim();
            d.custom_name = t.length > 0 ? t : null;
          })
        }
        onSetSets={(di, si, n) =>
          edit(di, (d) => {
            const slot = d.exercises[si];
            if (slot !== undefined) slot.base_sets = n;
          })
        }
      />
    );
  }
  if (isLast) button = finishLabel;

  return (
    <div
      className="flex h-full flex-1 flex-col"
      data-testid="onboarding-page"
      data-step={step}
      data-restart={isRestart ? '1' : '0'}
    >
      <OnboardingFrame
        cardKey={step}
        direction={direction}
        progress={progressOf(index, steps)}
        onBack={index > 0 && !submitting ? goBack : null}
        onCancel={isRestart ? () => setConfirmCancel(true) : null}
        button={button}
        onButton={goNext}
        buttonDisabled={submitting || content === null}
        secondary={
          step === 'start'
            ? {
                label: 'Construire mon programme moi-même',
                onClick: () => {
                  patchDraft({ buildMode: 'manual' });
                  goTo('sessions', 'right');
                },
              }
            : // Dès le deuxième muscle vu, et s'il en reste au moins deux après lui.
              screenSteps.indexOf(step) >= (hasSetAside ? 0 : 1) && screenSteps.indexOf(step) + 2 < screenSteps.length
              ? {
                  label: 'Choix par défaut pour tous les muscles suivants',
                  onClick: defaultsForTheRest,
                }
              : null
        }
        error={error}
      >
        {content}
      </OnboardingFrame>

      <Dialog
        open={confirmCancel}
        title="Abandonner la modification ?"
        description="Tes choix ne seront pas enregistrés. Tes objectifs et tes séances sont conservés."
        confirmLabel="Abandonner"
        cancelLabel="Continuer la modification"
        destructive
        onConfirm={() => {
          setConfirmCancel(false);
          // On revient d'où l'on vient : le Profil, ou la question de l'accueil.
          if (location.key === 'default') navigate('/profil', { replace: true });
          else navigate(-1);
        }}
        onCancel={() => setConfirmCancel(false)}
      />
    </div>
  );
}
