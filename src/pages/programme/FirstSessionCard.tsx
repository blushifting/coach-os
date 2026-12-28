import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Widgets } from './Widgets';

interface FirstSessionCardProps {
  /** Mode Kotsh : l'app compose la séance. Sinon, elle vient du programme construit. */
  readonly kotsh: boolean;
  /** Exercices et durée de la séance du jour, `null` si elle est vide. */
  readonly session: { readonly exercises: number; readonly minutes: number } | null;
  /** Séance déjà ouverte aujourd'hui, pas terminée. */
  readonly started: boolean;
  readonly today: string;
  readonly onStart: () => void;
}

/**
 * Accueil avant la première séance : une carte à la place des quatre tuiles, qui
 * n'auraient rien à montrer.
 *
 * Les tuiles restent dessous, invisibles, dans l'état qu'elles auront au retour :
 * elles donnent sa hauteur à la zone, et le calendrier ne bouge pas quand elles
 * remplacent la carte.
 */
export function FirstSessionCard({
  kotsh,
  session,
  started,
  today,
  onStart,
}: FirstSessionCardProps) {
  return (
    <div className="grid" data-testid="first-session-card">
      <div className="invisible col-start-1 row-start-1" aria-hidden="true">
        <Widgets
          streak={0}
          idle="running"
          cycleSessions={1}
          cyclePlanned={10}
          cycleFinished={false}
          week={{
            tracked: 7,
            reached: 0,
            cells: ['commence', 'rien', 'rien', 'rien', 'rien', 'rien', 'rien'],
          }}
          record={null}
          today={today}
        />
      </div>
      <Card
        accent
        className="col-start-1 row-start-1 flex flex-col justify-between gap-2 !p-4 !pl-5"
      >
        <div className="flex flex-col gap-1.5">
          <h2 className="font-display text-[1.4rem] leading-tight tracking-wide text-white">
            {started ? 'Ta première séance est ouverte' : 'Ta première séance est prête'}
          </h2>
          <p className="text-sm leading-relaxed text-anthracite-200">
            {kotsh ? 'Kotsh propose les exercices et les charges.' : 'Kotsh propose les charges.'}{' '}
            Toi, tu notes tes performances réelles&nbsp;: les séances suivantes en tiennent compte.
          </p>
        </div>
        {session !== null && (
          <p className="text-sm tabular-nums text-anthracite-100">
            {session.exercises} exercice{session.exercises > 1 ? 's' : ''} · environ{' '}
            {session.minutes}&nbsp;min
          </p>
        )}
        <Button
          size="lg"
          fullWidth
          className="!px-2 !text-base"
          onClick={onStart}
          data-testid="btn-first-session"
        >
          {started ? 'Reprendre ma première séance' : 'Commencer ma première séance'}
        </Button>
      </Card>
    </div>
  );
}
