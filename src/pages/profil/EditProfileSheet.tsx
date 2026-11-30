/**
 * Sheet d'édition du profil (poids, marque des machines). Le reste du profil
 * (séances par semaine, durée, préférence de matériel) se règle dans
 * « Priorités & programme » et n'est pas touché ici (`applyProfileDraft`).
 *
 * En cas de valeur invalide (`makeProfile`), on affiche un message et on garde la
 * sheet ouverte.
 */

import { useState } from 'react';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Sheet } from '@/components/Sheet';
import { Stepper } from '@/components/Stepper';
import type { GymBrand, Profile } from '@/engine/models';
import { GYM_BRAND_LABEL_FR } from '@/lib/catalog-filter';
import {
  applyProfileDraft,
  profileDraftOf,
  type ProfileDraft,
} from '@/lib/profile-edit';

interface EditProfileSheetProps {
  readonly open: boolean;
  readonly profile: Profile;
  readonly onClose: () => void;
  readonly onSave: (profile: Profile) => Promise<void> | void;
}

export function EditProfileSheet({
  open,
  profile,
  onClose,
  onSave,
}: EditProfileSheetProps) {
  const [draft, setDraft] = useState<ProfileDraft>(() => profileDraftOf(profile));
  const [error, setError] = useState<string | null>(null);

  // Réinitialise quand on ouvre (recharge depuis l'état courant)
  const [seenOpen, setSeenOpen] = useState(open);
  if (open !== seenOpen) {
    setSeenOpen(open);
    if (open) {
      setDraft(profileDraftOf(profile));
      setError(null);
    }
  }

  function patch(p: Partial<ProfileDraft>) {
    setDraft((d) => ({ ...d, ...p }));
  }

  async function save() {
    try {
      await onSave(applyProfileDraft(profile, draft));
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Modifier mon profil">
      <div className="max-h-[75dvh] overflow-y-auto pr-1">
        <div className="flex flex-col gap-4">
          <Card>
            <div className="mb-3 text-sm font-medium text-white">Poids</div>
            <Stepper
              value={draft.bodyweightKg}
              onChange={(v) => patch({ bodyweightKg: v })}
              min={35}
              max={200}
              suffix=" kg"
            />
          </Card>

          <Card>
            <div className="mb-1 text-sm font-medium text-white">
              Tes machines
            </div>
            <p className="mb-3 text-justify text-xs leading-relaxed text-anthracite-300">
              Marque des machines que tu utilises. Sert juste à afficher
              les noms commerciaux à l'écran (par ex. «&nbsp;Aura Pulldown&nbsp;» au
              lieu de «&nbsp;Tirage vertical poulie haute&nbsp;»). Aucun effet sur
              les exos prescrits.
            </p>
            <label className="sr-only" htmlFor="profil-gym-brand">
              Marque des machines
            </label>
            <select
              id="profil-gym-brand"
              data-testid="profil-gym-brand-select"
              value={draft.gymBrand}
              onChange={(e) => patch({ gymBrand: e.target.value as GymBrand })}
              className="w-full rounded-xl border border-anthracite-700 bg-anthracite-900 px-3 py-2 text-sm text-white focus:border-sang-600 focus:outline-none"
            >
              {Object.entries(GYM_BRAND_LABEL_FR).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Card>

          {error !== null && (
            <div
              role="alert"
              data-testid="profil-error"
              className="rounded-lg border border-sang-700 bg-sang-900/30 px-3 py-2 text-sm text-sang-300"
            >
              {error}
            </div>
          )}

          <div className="sticky bottom-0 -mx-1 flex gap-2 bg-anthracite-900 pt-3">
            <Button variant="secondary" fullWidth onClick={onClose}>
              Annuler
            </Button>
            <Button
              variant="primary"
              fullWidth
              onClick={save}
              data-testid="profil-save"
            >
              Enregistrer
            </Button>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
