/**
 * Onglet Profil, de haut en bas :
 *   1. **Compte**, avec le poids et la marque des machines (feuille « Modifier »).
 *   2. **Tes objectifs** — « Modifier » relance l'onboarding sans le poids, qui
 *      démarre un nouveau cycle.
 *   3. **Tes séances** — le mode (Kotsh compose, ou programme construit) ;
 *      « Changer » ouvre le même parcours sur la carte de départ.
 *   4. **Ton programme**, en mode programme seulement.
 *   5. **Aide**, puis **Données** (exporter, importer, réinitialiser).
 *
 * Toute mutation passe par `useEngine` (jamais d'écriture directe au store).
 */

import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Dialog } from '@/components/Dialog';
import { KotshLogo } from '@/components/KotshLogo';
import {
  importDataFromJson,
  resetApp,
  updateProfile,
} from '@/hooks/useEngine';
import { ImportValidationError } from '@/io/import';
import { exportToJsonString } from '@/io/export';
import type { Profile } from '@/engine/models';
import { goalsDraftFromState } from '@/lib/profile-edit';
import { gymBrandLabel } from '@/lib/catalog-filter';
import { formatNumber } from '@/lib/format';
import { useCoachOsStore } from '@/store';
import { useDemoMode } from '@/store/selectors';
import { AideSheet } from './profil/AideSheet';
import { CompteSection } from './profil/CompteSection';
import { EditProfileSheet } from './profil/EditProfileSheet';
import { MODE_LABEL } from './onboarding/ModeCards';
import { MusclesCard } from './profil/MusclesCard';
import { ProgrammeCard } from './profil/ProgrammeCard';

export default function ProfilPage() {
  const userState = useCoachOsStore((s) => s.userState);
  const catalog = useCoachOsStore((s) => s.catalog);
  const demoActive = useDemoMode();
  const navigate = useNavigate();

  const [profileOpen, setProfileOpen] = useState(false);
  const [aideOpen, setAideOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | 'export' | 'import' | 'reset'>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  if (userState === null) {
    return (
      <section className="p-2">
        <p className="text-sm text-anthracite-300">
          Profil pas encore configuré. Crée ton programme pour démarrer.
        </p>
      </section>
    );
  }

  const goalsDraft = goalsDraftFromState(userState);
  const buildMode = userState.build_mode ?? 'auto';

  async function onSaveProfile(p: Profile) {
    await updateProfile(p);
  }

  async function handleExport() {
    setBusy('export');
    try {
      const json = await exportToJsonString();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const date = new Date().toISOString().slice(0, 10);
      a.download = `kotsh-export-${date}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } finally {
      setBusy(null);
    }
  }

  function handleImportClick() {
    setImportError(null);
    fileRef.current?.click();
  }

  async function handleImportFile(file: File) {
    setBusy('import');
    setImportError(null);
    try {
      const json = await file.text();
      await importDataFromJson(json);
    } catch (e) {
      if (e instanceof ImportValidationError) {
        setImportError(e.message);
      } else {
        setImportError(
          'Impossible de lire le fichier : ' + (e as Error).message,
        );
      }
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  /**
   * Après une déconnexion ou une suppression de compte réussie,
   * l'appareil est vidé (l'envoi forcé a déjà été confirmé par le serveur) et
   * on repart de l'écran d'accueil. Même effacement que « Réinitialiser ».
   */
  async function handleLocalWipe() {
    setBusy('reset');
    try {
      await resetApp();
      navigate('/welcome');
    } finally {
      setBusy(null);
    }
  }

  async function handleReset() {
    setConfirmReset(false);
    setBusy('reset');
    try {
      await resetApp();
      navigate('/welcome');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="flex flex-col gap-4 pb-6" data-testid="profil-page">
      {/* Conv #11i bis — h1 "Profil" retiré : doublon du titre Header. */}
      {/* Bannière démo : avertit que les éditions sont gelées pour
          ne pas polluer le snapshot Alex. */}
      {demoActive && (
        <Card
          className="border-blue-700/40 bg-blue-900/20"
          data-testid="profil-demo-banner"
        >
          <p className="text-xs text-blue-100">
            Mode démo actif — les modifications de profil et l'import sont
            désactivés pour préserver les données d'Alex. Sors de la démo
            depuis l'accueil pour reprendre la main sur ton propre compte.
          </p>
        </Card>
      )}
      <CompteSection
        onLocalWipe={handleLocalWipe}
        onRestored={() => navigate('/programme')}
        disabled={busy !== null || demoActive}
      >
        <div className="flex items-center justify-between gap-3">
          <dl
            className="grid flex-1 grid-cols-2 gap-3 text-sm"
            data-testid="profil-identity-summary"
          >
            <div>
              <dt className="text-xs text-anthracite-300">Poids</dt>
              <dd className="tabular-nums text-white">{formatNumber(userState.profile.bodyweight_kg)}&nbsp;kg</dd>
            </div>
            <div>
              <dt className="text-xs text-anthracite-300">Marque des machines</dt>
              <dd className="text-white">{gymBrandLabel(userState.profile.gym_brand)}</dd>
            </div>
          </dl>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setProfileOpen(true)}
            disabled={demoActive}
            data-testid="profil-edit-identity"
          >
            Modifier
          </Button>
        </div>
      </CompteSection>

      <MusclesCard
        develop={goalsDraft.develop}
        maintain={goalsDraft.maintenance}
        onEdit={() => navigate('/onboarding?restart=1')}
        editDisabled={demoActive}
      />

      <Card>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white">Tes séances</div>
            <div className="text-xs text-anthracite-300" data-testid="profil-mode">
              {MODE_LABEL[buildMode]}
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/onboarding?restart=1&etape=depart')}
            disabled={demoActive}
            data-testid="profil-change-mode"
          >
            Changer
          </Button>
        </div>
      </Card>

      {buildMode === 'manual' && (
        <ProgrammeCard
          plan={userState.current_cycle_plan}
          sessionsPerWeek={userState.profile.sessions_per_week}
          catalog={catalog}
          brand={userState.profile.gym_brand}
          onEdit={() => navigate('/programme/modifier')}
          editDisabled={demoActive}
        />
      )}

      {/* L'entrée principale de l'aide ; les termes soulignés (`Concept`) et
          les « ? » des titres de carte en sont les entrées contextuelles. */}
      <Button
        variant="secondary"
        size="lg"
        fullWidth
        onClick={() => setAideOpen(true)}
        data-testid="profil-open-aide"
      >
        <span aria-hidden className="mr-2 text-xl leading-none">?</span>
        Aide &amp; glossaire
      </Button>

      <Card>
        <div className="mb-3 text-sm font-semibold text-white">
          Mes données
        </div>
        <div className="flex flex-col gap-2">
          <Button
            variant="secondary"
            fullWidth
            onClick={handleExport}
            disabled={busy !== null}
            data-testid="profil-export"
          >
            Exporter mes données en JSON
          </Button>
          <Button
            variant="secondary"
            fullWidth
            onClick={handleImportClick}
            disabled={busy !== null || demoActive}
            data-testid="profil-import"
          >
            Importer un fichier JSON
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            data-testid="profil-import-file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleImportFile(file);
            }}
          />
          {importError !== null && (
            <div
              role="alert"
              data-testid="profil-import-error"
              className="rounded-lg border border-sang-700 bg-sang-900/30 px-3 py-2 text-sm text-sang-300"
            >
              {importError}
            </div>
          )}
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            disabled={busy !== null}
            data-testid="profil-reset"
            className="mt-1 flex min-h-[44px] items-center self-center px-3 text-xs text-anthracite-300 underline decoration-anthracite-500 underline-offset-4 transition hover:text-white disabled:opacity-50"
          >
            Réinitialiser l'app
          </button>
        </div>
      </Card>

      <EditProfileSheet
        open={profileOpen}
        profile={userState.profile}
        onClose={() => setProfileOpen(false)}
        onSave={onSaveProfile}
      />
      <AideSheet open={aideOpen} onClose={() => setAideOpen(false)} />

      <Dialog
        open={confirmReset}
        title={"Réinitialiser l'app ?"}
        description={
          <>
            Efface <strong>toutes tes données</strong> (séances, cycles,
            Plafonds, objectifs). C'est irréversible — pense à exporter avant.
          </>
        }
        confirmLabel="Tout effacer"
        cancelLabel="Annuler"
        destructive
        onConfirm={handleReset}
        onCancel={() => setConfirmReset(false)}
      />


      <footer
        className="mt-4 flex items-center justify-center gap-3 pt-6 text-anthracite-400"
        data-testid="profil-footer"
      >
        <KotshLogo className="text-2xl" />
        <span className="text-sm tabular-nums">v{__APP_VERSION__}</span>
      </footer>
    </section>
  );
}

