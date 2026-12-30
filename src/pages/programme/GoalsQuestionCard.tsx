import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { useEngine } from '@/hooks/useEngine';
import { goalsQuestionText } from '@/lib/goals-question';
import type { GoalsReview } from '@/lib/session-proposal';

/** Deux libellés longs côte à côte : ils passent à la ligne, à 44 px au moins. */
const BUTTON = '!h-auto min-h-11 py-1.5';

interface GoalsQuestionCardProps {
  readonly review: GoalsReview;
  /** Nombre de muscles qui ont un objectif. */
  readonly tracked: number;
  /** `YYYY-MM-DD`. */
  readonly today: string;
}

/**
 * Les objectifs conviennent-ils toujours ? Elle recouvre les deux tuiles jusqu'à la
 * réponse, sans bloquer : la séance du jour reste juste au-dessus. Un texte plus
 * long que les tuiles déborde un peu sur le calendrier au lieu de le pousser.
 */
export function GoalsQuestionCard({ review, tracked, today }: GoalsQuestionCardProps) {
  const engine = useEngine();
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const { title, body, keep } = goalsQuestionText(review, tracked);

  async function onKeep() {
    setSaving(true);
    try {
      await engine.keepGoals(today);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="absolute inset-x-0 top-0 flex min-h-full">
      <Card
        tone="info"
        className="flex min-w-0 flex-1 flex-col justify-between gap-2 px-3.5 py-3"
        padded={false}
        data-testid="goals-question"
        data-reason={review.question.reason}
      >
        <div>
          <h2 className="text-base font-semibold leading-tight text-white">{title}</h2>
          <p className="mt-1 text-sm leading-snug text-blue-100">{body}</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="secondary"
            size="sm"
            className={BUTTON}
            disabled={saving}
            onClick={() => void onKeep()}
            data-testid="btn-goals-keep"
          >
            {keep}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            className={BUTTON}
            onClick={() => navigate('/onboarding?restart=1')}
            data-testid="btn-goals-change"
          >
            Modifier mes objectifs
          </Button>
        </div>
      </Card>
    </div>
  );
}
