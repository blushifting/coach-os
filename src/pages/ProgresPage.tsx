import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { cn } from '@/lib/cn';
import { addDaysToKey } from '@/engine/dates';
import {
  buildMusclesOf,
  computeE1rmSeriesFromSnapshots,
  FORCE_WINDOW_DAYS,
  FORCE_WINDOW_SESSIONS,
  lastForceSeries,
  type ExerciseE1rmSeries,
  windowForceSeries,
} from '@/lib/progress';
import { dateKey } from '@/lib/dashboard';
import { useCoachOsStore } from '@/store';
import { useToday } from '@/store/selectors';
import { ForceView, type ForceRange } from './progres/ForceView';
import { StatsView } from './progres/StatsView';
import { VolumeView } from './progres/VolumeView';

type Tab = 'volume' | 'force' | 'stats';

const TABS: ReadonlyArray<{ readonly id: Tab; readonly label: string }> = [
  { id: 'volume', label: 'Volume' },
  { id: 'force', label: 'Force' },
  { id: 'stats', label: 'Statistiques' },
];

/**
 * Onglet d'arrivée réglable par `?tab=` ; `?exercice=` désigne en plus la
 * courbe de Force à montrer (ligne « meilleur progrès » de l'accueil).
 */
function parseTab(raw: string | null): Tab | null {
  return TABS.find((t) => t.id === raw)?.id ?? null;
}

/**
 * Onglet Progrès, trois vues :
 * - Volume : silhouette et barres par muscle, sur 7 jours ou 4 semaines ;
 * - Force : la courbe du Plafond, exercice par exercice ;
 * - Statistiques : totaux et moyennes de tout l'entraînement.
 */
export default function ProgresPage() {
  const userState = useCoachOsStore((s) => s.userState);
  const history = useCoachOsStore((s) => s.history);
  const catalog = useCoachOsStore((s) => s.catalog);
  const today = dateKey(useToday());
  const [search] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => parseTab(search.get('tab')) ?? 'volume');
  // Un seul réglage pour toutes les courbes plutôt qu'un sélecteur par carte.
  const [forceRange, setForceRange] = useState<ForceRange>('sessions');

  // Sens du glissement : on entre par la droite quand on va vers un
  // onglet situé plus à droite. `prevTabIdx` n'est mis à jour qu'en effet (donc
  // APRÈS le rendu), ce qui laisse le rendu courant lire l'onglet précédent.
  const tabIdx = TABS.findIndex((t) => t.id === tab);
  const prevTabIdx = useRef(tabIdx);
  const tabDirection: 'left' | 'right' = tabIdx >= prevTabIdx.current ? 'right' : 'left';
  useEffect(() => {
    prevTabIdx.current = tabIdx;
  }, [tabIdx]);

  const data = useMemo(() => {
    if (userState === null || catalog === null) return null;
    return {
      musclesOf: buildMusclesOf(catalog),
      feedbacks: history.feedbacks.map((r) => r.feedback),
      force: computeE1rmSeriesFromSnapshots(
        history.e1rmSnapshots,
        catalog,
        history.feedbacks,
        userState.profile.bodyweight_kg,
      ),
    };
  }, [userState, catalog, history]);
  const force = useMemo(
    () => (data === null ? null : forceViewData(forceRange, data.force, today)),
    [data, forceRange, today],
  );

  if (userState === null) {
    return <Navigate to="/welcome" replace />;
  }
  if (data === null || force === null || catalog === null) return null;

  return (
    <section className="flex flex-1 flex-col gap-4" data-testid="progres-page">
      <nav
        className="flex gap-1 rounded-xl bg-anthracite-900 p-1"
        role="tablist"
        data-testid="progres-tabs"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            data-testid={`tab-${t.id}`}
            onClick={() => setTab(t.id)}
            className={cn(
              'min-h-10 flex-1 rounded-lg px-3 text-sm font-medium transition',
              tab === t.id
                ? 'bg-anthracite-700 text-white'
                : 'text-anthracite-300 hover:text-white',
            )}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <div
        role="tabpanel"
        data-testid={`panel-${tab}`}
        // `key` obligatoire : sans lui, revenir sur un onglet déjà visité garde
        // la même classe d'animation et le navigateur ne la rejoue pas.
        key={tab}
        className={cn(
          'flex flex-1 flex-col',
          tabDirection === 'right'
            ? 'motion-safe:animate-subtab-in-right'
            : 'motion-safe:animate-subtab-in-left',
        )}
      >
        {tab === 'volume' && (
          <VolumeView
            state={userState}
            feedbacks={data.feedbacks}
            musclesOf={data.musclesOf}
            today={today}
          />
        )}
        {tab === 'force' && (
          <ForceView
            {...force}
            range={forceRange}
            onRangeChange={setForceRange}
            focusExerciseId={search.get('exercice')}
          />
        )}
        {tab === 'stats' && (
          <StatsView
            feedbacks={data.feedbacks}
            snapshots={history.e1rmSnapshots}
            catalog={catalog}
            today={today}
          />
        )}
      </div>
    </section>
  );
}

/**
 * Séries et axe du temps selon la période. En séances et sur tout l'historique,
 * chaque courbe va de sa première à sa dernière mesure ; en mois, l'axe est commun
 * à toutes les cartes et va jusqu'à aujourd'hui.
 */
function forceViewData(
  range: ForceRange,
  series: ExerciseE1rmSeries[],
  today: string,
): { series: ExerciseE1rmSeries[]; axis: { from: string; to: string } | null } {
  switch (range) {
    case 'sessions':
      return { series: lastForceSeries(series, FORCE_WINDOW_SESSIONS), axis: null };
    case 'months': {
      const from = addDaysToKey(today, -FORCE_WINDOW_DAYS);
      return { series: windowForceSeries(series, from), axis: { from, to: today } };
    }
    case 'all':
      return { series, axis: null };
  }
}
