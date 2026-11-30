import { expect, test } from '@playwright/test';

/**
 * E2E onboarding (refonte Conv #28).
 *
 * Flow unifié 4 étapes pour les deux modes :
 *   Profil → Muscles (pinceau + popin équilibre) → Programme → Récap.
 *
 * L'ancienne étape Équilibre est remplacée par une popin au « Suivant »
 * de l'étape 2 (uniquement si R1-R4 détecte des trous). La popin est
 * pré-déclinée quand on applique le préset full-body → pas de popin sur ce chemin.
 */

test.beforeEach(async ({ context }) => {
  await context.clearCookies();
  await context.addInitScript(() => {
    try {
      indexedDB.deleteDatabase('coach-os-db');
    } catch {
      /* noop */
    }
  });
});

test('parcours custom : préset → récap auto-fillé → /programme', async ({ page }) => {
  await page.goto('onboarding');
  await expect(page.getByTestId('onboarding-page')).toHaveAttribute('data-step', '1');

  // Step 1 — défauts : le poids, plus ni sexe ni âge.
  await expect(page.getByText('Poids', { exact: true })).toBeVisible();
  await expect(page.getByText('Sexe', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Âge', { exact: true })).toHaveCount(0);
  await page.getByTestId('btn-next').click();
  await expect(page.getByTestId('onboarding-page')).toHaveAttribute('data-step', '2');

  // Step 2 — Préset par défaut : popin d'équilibre pré-déclinée.
  await page.getByTestId('preset-default').click();
  await page.getByTestId('btn-next').click();
  await expect(page.getByTestId('balance-dialog')).toHaveCount(0);
  await expect(page.getByTestId('onboarding-page')).toHaveAttribute('data-step', '3');

  // Step 3 — Custom (default), NO_PREFERENCE par défaut. (Sélecteur de durée
  // retiré — refonte 09b : l'algo dimensionne sur les priorités.)
  await expect(page.getByTestId('program-custom')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('equip-pref-no_preference')).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.getByTestId('btn-next').click();
  await expect(page.getByTestId('onboarding-page')).toHaveAttribute('data-step', '4');

  // Step 4 — Récap programme déjà construit.
  await expect(page.getByTestId('step5-preview')).toBeVisible();
  await page.getByTestId('btn-finish').click();
  await expect(page).toHaveURL(/\/programme$/);
});

test("garde-fou : impossible d'avancer étape 2 sans muscle", async ({ page }) => {
  await page.goto('onboarding');
  await page.getByTestId('btn-next').click();
  await expect(page.getByTestId('onboarding-page')).toHaveAttribute('data-step', '2');

  await page.getByTestId('btn-next').click();
  await expect(page.getByTestId('onboarding-page')).toHaveAttribute('data-step', '2');
  await expect(page.getByTestId('onboarding-error')).toBeVisible();
});

test('popin équilibre : accepter ajoute les muscles à entretenir', async ({ page }) => {
  await page.goto('onboarding');
  await page.getByTestId('btn-next').click();

  // Sélection déséquilibrée : pectoraux seuls (push sans pull, pas de core).
  await page.getByTestId('obj-pectoraux-developper').click();
  await page.getByTestId('btn-next').click();

  await expect(page.getByTestId('balance-dialog')).toBeVisible();
  // R1 suggère au moins un muscle de pull.
  await expect(page.getByTestId('balance-suggestion-dos_largeur')).toBeVisible();
  await page.getByTestId('balance-accept').click();

  await expect(page.getByTestId('onboarding-page')).toHaveAttribute('data-step', '3');

  // Retour : les muscles acceptés apparaissent « à entretenir » dans la liste.
  await page.getByTestId('btn-prev').click();
  await expect(page.getByTestId('obj-dos_largeur-entretenir')).toHaveAttribute(
    'aria-checked',
    'true',
  );

  // Re-suivant : la sélection est maintenant équilibrée → pas de popin.
  await page.getByTestId('btn-next').click();
  await expect(page.getByTestId('balance-dialog')).toHaveCount(0);
  await expect(page.getByTestId('onboarding-page')).toHaveAttribute('data-step', '3');
});

test('popin équilibre : refuser avance sans re-proposer', async ({ page }) => {
  await page.goto('onboarding');
  await page.getByTestId('btn-next').click();

  await page.getByTestId('obj-pectoraux-developper').click();
  await page.getByTestId('btn-next').click();
  await expect(page.getByTestId('balance-dialog')).toBeVisible();
  await page.getByTestId('balance-decline').click();
  await expect(page.getByTestId('onboarding-page')).toHaveAttribute('data-step', '3');

  // Aller-retour sans changer la sélection : pas de re-popin.
  await page.getByTestId('btn-prev').click();
  await page.getByTestId('btn-next').click();
  await expect(page.getByTestId('balance-dialog')).toHaveCount(0);
  await expect(page.getByTestId('onboarding-page')).toHaveAttribute('data-step', '3');
});

test('bouton retour fonctionnel à chaque étape', async ({ page }) => {
  await page.goto('onboarding');

  await page.getByTestId('btn-next').click();
  await page.getByTestId('preset-default').click();
  await page.getByTestId('btn-next').click();
  await expect(page.getByTestId('onboarding-page')).toHaveAttribute('data-step', '3');

  await page.getByTestId('btn-prev').click();
  await expect(page.getByTestId('onboarding-page')).toHaveAttribute('data-step', '2');
  await expect(page.getByTestId('muscle-row-pectoraux')).toBeVisible();

  await page.getByTestId('btn-prev').click();
  await expect(page.getByTestId('onboarding-page')).toHaveAttribute('data-step', '1');

  await expect(page.getByTestId('btn-prev')).toBeDisabled();
});

test('parcours à la main : grille vide + jauges → ajout exo → /programme', async ({
  page,
}) => {
  await page.goto('onboarding');

  await page.getByTestId('btn-next').click();

  await page.getByTestId('preset-default').click();
  await page.getByTestId('btn-next').click();
  await expect(page.getByTestId('balance-dialog')).toHaveCount(0);
  await expect(page.getByTestId('onboarding-page')).toHaveAttribute('data-step', '3');

  // Mode « à la main ».
  await page.getByTestId('program-manual').click();
  await expect(page.getByTestId('program-manual')).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.getByTestId('btn-next').click();
  await expect(page.getByTestId('onboarding-page')).toHaveAttribute('data-step', '4');

  // Récap : grille vide + jauges de volume.
  await expect(page.getByTestId('step5-preview')).toBeVisible();
  await expect(page.getByTestId('volume-gauges')).toBeVisible();
  await expect(page.getByTestId('day-card-0')).toBeVisible();

  // Ajout d'un exercice dans la 1re séance.
  await page.getByTestId('btn-add-0').click();
  await expect(page.getByTestId('step5-add-search')).toBeVisible();
  await page.locator('[data-testid^="step5-add-pick-"]').first().click();

  await page.getByTestId('btn-finish').click();
  await expect(page).toHaveURL(/\/programme$/);
});

test('préférence machines guidées change l\'orientation du tri', async ({ page }) => {
  await page.goto('onboarding');

  await page.getByTestId('btn-next').click();
  await page.getByTestId('preset-default').click();
  await page.getByTestId('btn-next').click();
  // Step 3 — préférence MACHINES.
  await page.getByTestId('equip-pref-machines').click();
  await expect(page.getByTestId('equip-pref-machines')).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.getByTestId('btn-next').click();
  await expect(page.getByTestId('step5-preview')).toBeVisible();
  await page.getByTestId('btn-finish').click();
  await expect(page).toHaveURL(/\/programme$/);
});
